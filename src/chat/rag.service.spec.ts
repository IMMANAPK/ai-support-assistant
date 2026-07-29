import { ConfigService } from '@nestjs/config';
import { RagService } from './rag.service';
import { AppConfig } from 'src/config/configuration.type';
import { EmbeddingProvider } from 'src/common/interfaces/embedding-provider.interface';
import { ChatMessage, LlmProvider } from 'src/common/interfaces/llm-provider.interface';
import { VectorStoreService } from 'src/vectorstore/vectorstore.service';
import { ConversationService } from 'src/conversation/conversation.service';
import { RetrievedChunk } from 'src/common/interfaces/document.interface';
import { ChatStreamEvent } from './chat.types';

function makeConfig(
  overrides: Partial<{ retrievalTopK: number; similarityThreshold: number; contextCharBudget: number }> = {},
): ConfigService<AppConfig, true> {
  const rag = { retrievalTopK: 4, similarityThreshold: 0.35, contextCharBudget: 6000, ...overrides };
  return { get: (key: string) => (key === 'rag' ? rag : undefined) } as unknown as ConfigService<AppConfig, true>;
}

function makeEmbeddingProvider(): EmbeddingProvider {
  return {
    name: 'fake',
    dimensions: 3,
    embedTexts: jest.fn(async (texts: string[]) => texts.map(() => [1, 0, 0])),
    embedQuery: jest.fn(async () => [1, 0, 0]),
  };
}

function makeLlmProvider(opts: { rewrite?: string; rewriteError?: Error; streamChunks?: string[] } = {}): LlmProvider {
  const streamChunks = opts.streamChunks ?? ['The', ' answer', ' [1].'];
  return {
    name: 'fake',
    generate: jest.fn(async () => {
      if (opts.rewriteError) throw opts.rewriteError;
      return opts.rewrite ?? 'rewritten question';
    }),
    generateStream: jest.fn(async function* () {
      for (const chunk of streamChunks) yield chunk;
    }),
  };
}

function makeVectorStore(chunks: RetrievedChunk[], count: number): VectorStoreService {
  return {
    count: jest.fn(() => count),
    querySimilar: jest.fn(() => chunks),
  } as unknown as VectorStoreService;
}

function makeConversation(history: ChatMessage[] = []): ConversationService {
  return {
    getRecentHistory: jest.fn(() => history),
    addMessage: jest.fn(),
  } as unknown as ConversationService;
}

function makeChunk(overrides: Partial<RetrievedChunk> = {}): RetrievedChunk {
  return {
    id: 'id1',
    text: 'chunk text',
    source: 'file.csv',
    chunkIndex: 0,
    metadata: { type: 'csv', row: 1 },
    score: 0.8,
    ...overrides,
  };
}

async function collect(gen: AsyncGenerator<ChatStreamEvent>): Promise<ChatStreamEvent[]> {
  const events: ChatStreamEvent[] = [];
  for await (const e of gen) events.push(e);
  return events;
}

describe('RagService', () => {
  it('short-circuits to a refusal without calling the LLM when nothing clears the similarity threshold', async () => {
    const llm = makeLlmProvider();
    const vectorStore = makeVectorStore([makeChunk({ score: 0.1 })], 1);
    const conversation = makeConversation([]);
    const rag = new RagService(makeEmbeddingProvider(), llm, vectorStore, conversation, makeConfig());

    const events = await collect(rag.answerStream('session-1', 'irrelevant question'));

    expect(llm.generateStream).not.toHaveBeenCalled();
    expect(llm.generate).not.toHaveBeenCalled(); // no history -> no rewrite call either

    const done = events.find((e) => e.type === 'done') as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(done.insufficientContext).toBe(true);
    expect(done.citations).toHaveLength(0);
    expect(done.timings.ttfbMs).toBe(0);
    expect(done.timings.generationMs).toBe(0);

    expect(conversation.addMessage).toHaveBeenCalledWith('session-1', 'user', 'irrelevant question');
    expect(conversation.addMessage).toHaveBeenCalledWith(
      'session-1',
      'assistant',
      expect.stringContaining("don't have enough information"),
    );
  });

  it('answers from context and builds citations when the top score clears the threshold (first turn, no rewrite)', async () => {
    const llm = makeLlmProvider({ streamChunks: ['The', ' answer', ' [1].'] });
    const chunk = makeChunk({ score: 0.8, source: 'faq.csv', metadata: { type: 'csv', row: 3 } });
    const vectorStore = makeVectorStore([chunk], 1);
    const conversation = makeConversation([]);
    const rag = new RagService(makeEmbeddingProvider(), llm, vectorStore, conversation, makeConfig());

    const events = await collect(rag.answerStream('session-1', 'what is the refund policy?'));

    expect(llm.generate).not.toHaveBeenCalled(); // no history -> query rewriting skipped
    expect(llm.generateStream).toHaveBeenCalledTimes(1);

    const tokens = events.filter((e) => e.type === 'token').map((e) => (e as { content: string }).content);
    expect(tokens.join('')).toBe('The answer [1].');

    const done = events.find((e) => e.type === 'done') as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(done.insufficientContext).toBe(false);
    expect(done.citations).toEqual([
      { index: 1, source: 'faq.csv, row 3', snippet: 'chunk text', score: 0.8, metadata: { type: 'csv', row: 3 } },
    ]);

    expect(conversation.addMessage).toHaveBeenCalledWith('session-1', 'assistant', 'The answer [1].', done.citations);
  });

  it('rewrites the query using history for retrieval, but keeps the original question in the final prompt', async () => {
    const history: ChatMessage[] = [
      { role: 'user', content: "Here's a resume for a candidate." },
      { role: 'assistant', content: 'Got it, what would you like to know?' },
    ];
    const llm = makeLlmProvider({ rewrite: "What is the candidate's name?" });
    const chunk = makeChunk({ score: 0.8 });
    const vectorStore = makeVectorStore([chunk], 1);
    const conversation = makeConversation(history);
    const rag = new RagService(makeEmbeddingProvider(), llm, vectorStore, conversation, makeConfig());

    await collect(rag.answerStream('session-1', 'his name?'));

    expect(llm.generate).toHaveBeenCalledTimes(1);

    // Retrieval (embedding + keyword search) used the rewritten, resolved query.
    const embeddingProviderCalls = (rag as unknown as { embeddingProvider: EmbeddingProvider }).embeddingProvider
      .embedQuery as jest.Mock;
    expect(embeddingProviderCalls).toHaveBeenCalledWith("What is the candidate's name?");
    expect(vectorStore.querySimilar).toHaveBeenCalledWith(expect.anything(), "What is the candidate's name?", 12);

    // The final answer prompt still shows the model the user's actual original wording.
    const messagesSentToLlm = (llm.generateStream as jest.Mock).mock.calls[0][0] as ChatMessage[];
    const lastUserTurn = messagesSentToLlm[messagesSentToLlm.length - 1];
    expect(lastUserTurn.content).toContain('his name?');
    expect(lastUserTurn.content).not.toContain("What is the candidate's name?");
  });

  it('falls back to the original question when query rewriting fails', async () => {
    const history: ChatMessage[] = [{ role: 'user', content: 'earlier turn' }];
    const llm = makeLlmProvider({ rewriteError: new Error('provider down') });
    const chunk = makeChunk({ score: 0.8 });
    const vectorStore = makeVectorStore([chunk], 1);
    const conversation = makeConversation(history);
    const rag = new RagService(makeEmbeddingProvider(), llm, vectorStore, conversation, makeConfig());

    const events = await collect(rag.answerStream('session-1', 'his name?'));

    expect(vectorStore.querySimilar).toHaveBeenCalledWith(expect.anything(), 'his name?', 12);
    const done = events.find((e) => e.type === 'done') as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(done.insufficientContext).toBe(false);
  });

  it('overrides insufficientContext and drops citations when the model refuses on its own despite passing the pre-generation gate', async () => {
    // e.g. a rewritten query happens to score above threshold (reusing an
    // unrelated prior question's context), but the model still recognizes
    // the retrieved content doesn't actually answer the current question.
    const llm = makeLlmProvider({
      streamChunks: ["I don't have enough information in the knowledge base to answer that."],
    });
    const chunk = makeChunk({ score: 0.8 });
    const vectorStore = makeVectorStore([chunk], 1);
    const conversation = makeConversation([]);
    const rag = new RagService(makeEmbeddingProvider(), llm, vectorStore, conversation, makeConfig());

    const events = await collect(rag.answerStream('session-1', 'hi'));

    const done = events.find((e) => e.type === 'done') as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(done.insufficientContext).toBe(true);
    expect(done.citations).toHaveLength(0);
  });

  it('does not false-positive on a real answer that merely mentions missing information partway through', async () => {
    const llm = makeLlmProvider({
      streamChunks: [
        'Pricing starts at $10/month; the document does not have enough information about enterprise tiers [1].',
      ],
    });
    const chunk = makeChunk({ score: 0.8 });
    const vectorStore = makeVectorStore([chunk], 1);
    const conversation = makeConversation([]);
    const rag = new RagService(makeEmbeddingProvider(), llm, vectorStore, conversation, makeConfig());

    const events = await collect(rag.answerStream('session-1', 'what is the pricing?'));

    const done = events.find((e) => e.type === 'done') as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(done.insufficientContext).toBe(false);
    expect(done.citations).toHaveLength(1);
  });

  it('treats an empty vector store as insufficient context without querying it', async () => {
    const llm = makeLlmProvider();
    const vectorStore = makeVectorStore([], 0);
    const conversation = makeConversation([]);
    const rag = new RagService(makeEmbeddingProvider(), llm, vectorStore, conversation, makeConfig());

    const events = await collect(rag.answerStream('session-1', 'anything'));

    expect(vectorStore.querySimilar).not.toHaveBeenCalled();
    const done = events.find((e) => e.type === 'done') as Extract<ChatStreamEvent, { type: 'done' }>;
    expect(done.insufficientContext).toBe(true);
  });
});
