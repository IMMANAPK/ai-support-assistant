import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmbeddingProvider } from 'src/common/interfaces/embedding-provider.interface';
import { ChatMessage, LlmProvider } from 'src/common/interfaces/llm-provider.interface';
import { RetrievedChunk } from 'src/common/interfaces/document.interface';
import { EMBEDDING_PROVIDER } from 'src/providers/embeddings/embeddings.module';
import { LLM_PROVIDER } from 'src/providers/llm/llm.module';
import { VectorStoreService } from 'src/vectorstore/vectorstore.service';
import { ConversationService } from 'src/conversation/conversation.service';
import { AppConfig } from 'src/config/configuration.type';
import { buildMessages, describeSource } from './prompt.util';
import { ChatStreamEvent, ChatTimings, Citation } from './chat.types';

const INSUFFICIENT_CONTEXT_MESSAGE =
  "I don't have enough information in the knowledge base to answer that confidently. " +
  'Could you rephrase, or ingest a document that covers this topic?';

/** How much bigger a candidate pool to pull from hybrid search than the
 * final chunk count, so budget-based trimming has real choices to rank over. */
const CANDIDATE_POOL_MULTIPLIER = 3;

const REWRITE_SYSTEM_PROMPT =
  "Rewrite the user's latest message into a standalone question that can be understood without the " +
  'conversation history — resolve pronouns and implicit references (e.g. "his", "that", "it") explicitly ' +
  'using the history. If the message is already standalone, return it unchanged. ' +
  'Greetings, thanks, acknowledgements, or anything else with no specific informational request ' +
  '(e.g. "hi", "thanks", "ok", "cool") must ALSO be returned completely unchanged — never substitute in ' +
  'a topic or question from the conversation history for these; that would misrepresent what the user ' +
  'actually asked. ' +
  'Respond with ONLY the rewritten question — no explanation, no quotes, no preamble.';

/** The system prompt's own example refusal phrasing (see prompt.util.ts) — used
 * to detect when the model refuses on its own (a second line of defense beyond
 * the pre-generation threshold gate, e.g. when a rewritten query scores above
 * threshold but the actual retrieved content still doesn't answer the question). */
const REFUSAL_PATTERN = /^i don'?t have (enough|sufficient) information/i;

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);
  private readonly topK: number;
  private readonly similarityThreshold: number;
  private readonly contextCharBudget: number;

  constructor(
    @Inject(EMBEDDING_PROVIDER) private readonly embeddingProvider: EmbeddingProvider,
    @Inject(LLM_PROVIDER) private readonly llmProvider: LlmProvider,
    private readonly vectorStore: VectorStoreService,
    private readonly conversation: ConversationService,
    configService: ConfigService<AppConfig, true>,
  ) {
    const rag = configService.get('rag', { infer: true });
    this.topK = rag.retrievalTopK;
    this.similarityThreshold = rag.similarityThreshold;
    this.contextCharBudget = rag.contextCharBudget;
  }

  async *answerStream(sessionId: string, question: string): AsyncGenerator<ChatStreamEvent, void, unknown> {
    const totalStart = Date.now();
    const history = this.conversation.getRecentHistory(sessionId);

    const { query: retrievalQuery, rewriteMs } = await this.rewriteQueryForRetrieval(history, question);
    const { chunks, embedMs, retrievalMs } = await this.retrieve(retrievalQuery);
    const sufficient = this.isContextSufficient(chunks);

    this.conversation.addMessage(sessionId, 'user', question);

    if (!sufficient) {
      this.logger.log(`Insufficient context for session ${sessionId} (best score below threshold)`);
      this.conversation.addMessage(sessionId, 'assistant', INSUFFICIENT_CONTEXT_MESSAGE);
      yield { type: 'token', content: INSUFFICIENT_CONTEXT_MESSAGE };
      yield {
        type: 'done',
        sessionId,
        citations: [],
        insufficientContext: true,
        timings: this.finalizeTimings({ rewriteMs, embedMs, retrievalMs, ttfbMs: 0, generationMs: 0 }, totalStart),
      };
      return;
    }

    const messages = buildMessages(history, chunks, question);

    let fullAnswer = '';
    let ttfbMs = 0;
    const generationStart = Date.now();
    for await (const piece of this.llmProvider.generateStream(messages)) {
      if (ttfbMs === 0) ttfbMs = Date.now() - generationStart;
      fullAnswer += piece;
      yield { type: 'token', content: piece };
    }
    const generationMs = Date.now() - generationStart;

    const timings = this.finalizeTimings({ rewriteMs, embedMs, retrievalMs, ttfbMs, generationMs }, totalStart);
    this.logger.log(
      `session=${sessionId} rewrite=${timings.rewriteMs}ms embed=${timings.embedMs}ms ` +
        `retrieval=${timings.retrievalMs}ms ttfb=${timings.ttfbMs}ms generation=${timings.generationMs}ms total=${timings.totalMs}ms`,
    );

    // The pre-generation threshold gate passed, but the model can still
    // decide on its own (per the system prompt) that the retrieved content
    // doesn't actually answer the question. When that happens, don't report
    // it as a confident, cited answer — that's a contradiction a viewer
    // would rightly find confusing.
    const modelRefused = REFUSAL_PATTERN.test(fullAnswer.trim());
    if (modelRefused) {
      this.logger.log(`Model self-refused for session ${sessionId} despite passing the pre-generation gate`);
    }

    const citations = modelRefused ? [] : this.buildCitations(chunks);
    this.conversation.addMessage(sessionId, 'assistant', fullAnswer, citations);

    yield {
      type: 'done',
      sessionId,
      citations,
      insufficientContext: modelRefused,
      timings,
    };
  }

  /** Resolves pronouns/implicit references against prior turns before retrieval
   * (e.g. "his name?" -> "What is the candidate's name?"), so conversation
   * history actually improves what gets retrieved, not just what the model
   * sees. Skipped entirely on the first turn — no history means nothing to
   * resolve, and it keeps first-turn latency unaffected by an extra LLM call. */
  private async rewriteQueryForRetrieval(
    history: ChatMessage[],
    question: string,
  ): Promise<{ query: string; rewriteMs: number }> {
    if (history.length === 0) return { query: question, rewriteMs: 0 };

    const start = Date.now();
    try {
      const historyText = history.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n');
      const rewritten = await this.llmProvider.generate([
        { role: 'system', content: REWRITE_SYSTEM_PROMPT },
        { role: 'user', content: `Conversation so far:\n${historyText}\n\nLatest message: ${question}` },
      ]);
      return { query: rewritten.trim() || question, rewriteMs: Date.now() - start };
    } catch (err) {
      this.logger.warn(`Query rewrite failed, using original question: ${err instanceof Error ? err.message : err}`);
      return { query: question, rewriteMs: Date.now() - start };
    }
  }

  private async retrieve(
    retrievalQuery: string,
  ): Promise<{ chunks: RetrievedChunk[]; embedMs: number; retrievalMs: number }> {
    if (this.vectorStore.count() === 0) return { chunks: [], embedMs: 0, retrievalMs: 0 };

    const embedStart = Date.now();
    const queryEmbedding = await this.embeddingProvider.embedQuery(retrievalQuery);
    const embedMs = Date.now() - embedStart;

    const retrievalStart = Date.now();
    const candidates = this.vectorStore.querySimilar(
      queryEmbedding,
      retrievalQuery,
      this.topK * CANDIDATE_POOL_MULTIPLIER,
    );
    const chunks = this.selectWithinBudget(candidates);
    const retrievalMs = Date.now() - retrievalStart;

    return { chunks, embedMs, retrievalMs };
  }

  /** Greedily takes ranked candidates up to whichever limit hits first —
   * RETRIEVAL_TOP_K chunks or CONTEXT_CHAR_BUDGET characters — so prompt
   * size/cost stays bounded regardless of how large individual chunks are.
   * Always keeps at least one candidate even if it alone exceeds the budget. */
  private selectWithinBudget(candidates: RetrievedChunk[]): RetrievedChunk[] {
    const selected: RetrievedChunk[] = [];
    let totalChars = 0;
    for (const candidate of candidates) {
      if (selected.length >= this.topK) break;
      if (selected.length > 0 && totalChars + candidate.text.length > this.contextCharBudget) break;
      selected.push(candidate);
      totalChars += candidate.text.length;
    }
    return selected;
  }

  private isContextSufficient(chunks: RetrievedChunk[]): boolean {
    if (chunks.length === 0) return false;
    return chunks[0].score >= this.similarityThreshold;
  }

  private buildCitations(chunks: RetrievedChunk[]): Citation[] {
    return chunks.map((chunk, i) => ({
      index: i + 1,
      source: describeSource(chunk),
      snippet: chunk.text.length > 240 ? `${chunk.text.slice(0, 240)}...` : chunk.text,
      score: Number(chunk.score.toFixed(4)),
      metadata: chunk.metadata,
    }));
  }

  private finalizeTimings(partial: Omit<ChatTimings, 'totalMs'>, totalStart: number): ChatTimings {
    return { ...partial, totalMs: Date.now() - totalStart };
  }
}
