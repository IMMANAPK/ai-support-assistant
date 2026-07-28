import { Ollama } from 'ollama';
import { EmbeddingProvider } from 'src/common/interfaces/embedding-provider.interface';

/** Pairs with the Ollama LLM provider for a fully local/offline pipeline
 * (no API key). Requires `ollama pull <model>`, e.g. `nomic-embed-text`. */
export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'ollama';
  readonly dimensions: number | null = null;

  private readonly client: Ollama;

  constructor(
    baseUrl: string,
    private readonly model: string,
  ) {
    this.client = new Ollama({ host: baseUrl });
  }

  async embedTexts(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const response = await this.client.embed({ model: this.model, input: texts });
    return response.embeddings;
  }

  async embedQuery(text: string): Promise<number[]> {
    const [embedding] = await this.embedTexts([text]);
    return embedding;
  }
}
