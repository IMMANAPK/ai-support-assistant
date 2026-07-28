export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * Common contract every LLM backend (OpenAI, Claude, Gemini, Ollama) implements,
 * so the RAG service never has to know which vendor is behind it.
 */
export interface LlmProvider {
  readonly name: string;

  /** Streams the response token-by-token (or chunk-by-chunk) as it's generated. */
  generateStream(messages: ChatMessage[]): AsyncGenerator<string, void, unknown>;

  /** Non-streaming convenience wrapper, built on top of generateStream. */
  generate(messages: ChatMessage[]): Promise<string>;
}
