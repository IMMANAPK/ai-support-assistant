export interface Citation {
  index: number;
  source: string;
  snippet: string;
  score: number;
  metadata: Record<string, string | number>;
}

export interface ChatTimings {
  /** Time spent resolving pronouns/context via the LLM before retrieval; 0 if skipped (no history yet). */
  rewriteMs: number;
  /** Time to embed the (possibly rewritten) query. */
  embedMs: number;
  /** Time to run hybrid (cosine + BM25) search and select chunks within the context budget. */
  retrievalMs: number;
  /** Time from starting generation to the first streamed token; 0 when the insufficient-context guardrail short-circuits before calling the LLM. */
  ttfbMs: number;
  /** Total LLM generation time (first to last token); 0 when short-circuited. */
  generationMs: number;
  /** Wall-clock time for the whole request. */
  totalMs: number;
}

export type ChatStreamEvent =
  | { type: 'token'; content: string }
  | { type: 'done'; sessionId: string; citations: Citation[]; insufficientContext: boolean; timings: ChatTimings };
