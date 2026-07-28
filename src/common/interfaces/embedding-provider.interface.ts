/**
 * Common contract every embedding backend (OpenAI, Gemini, Ollama) implements.
 */
export interface EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number | null;

  embedTexts(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}
