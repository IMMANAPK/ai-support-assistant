import { ChatMessage } from 'src/common/interfaces/llm-provider.interface';
import { RetrievedChunk } from 'src/common/interfaces/document.interface';

export const SYSTEM_PROMPT = `You are a support assistant that answers questions using ONLY the numbered context
excerpts provided with each user turn.

Rules:
1. Answer strictly from the given context. Never use outside knowledge or invent facts.
2. Every claim in your answer must be traceable to a context excerpt. Cite it inline
   using its bracket number, e.g. "Refunds are processed within 5 days [2]."
3. Only cite bracket numbers that actually appear in the given context for THIS turn.
   Never invent a citation number or reuse one from an earlier turn's context.
4. If the context does not contain enough information to answer, say so plainly
   (e.g. "I don't have enough information in the knowledge base to answer that.")
   instead of guessing.
5. Keep answers concise and directly address the question.

Example:
Context:
[1] (faq.csv, row 3)
question: How long do refunds take?
answer: Refunds are credited within 5-7 business days.

Question: How long until I get my refund?
Correct answer: Refunds are credited within 5-7 business days [1].

If instead the context contained nothing about refund timing, the correct answer would be:
"I don't have enough information in the knowledge base to answer that." — not a guess.`;

export function formatContextBlock(chunks: RetrievedChunk[]): string {
  return chunks
    .map((chunk, i) => {
      const label = describeSource(chunk);
      return `[${i + 1}] (${label})\n${chunk.text}`;
    })
    .join('\n\n');
}

export function describeSource(chunk: RetrievedChunk): string {
  const { source, metadata } = chunk;
  if (metadata.type === 'pdf') return `${source}, page ${metadata.page}`;
  if (metadata.type === 'docx') return `${source}, section "${metadata.section}"`;
  if (metadata.type === 'csv') return `${source}, row ${metadata.row}`;
  if (metadata.type === 'web') return `${metadata.title ?? source}`;
  if (metadata.type === 'summary') return `${source}, document overview`;
  return source;
}

export function buildMessages(
  history: ChatMessage[],
  contextChunks: RetrievedChunk[],
  question: string,
): ChatMessage[] {
  const contextBlock = formatContextBlock(contextChunks);
  const userTurn = `Context:\n${contextBlock}\n\nQuestion: ${question}`;

  return [{ role: 'system', content: SYSTEM_PROMPT }, ...history, { role: 'user', content: userTurn }];
}
