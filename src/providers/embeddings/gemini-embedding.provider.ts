import { GoogleGenerativeAI } from '@google/generative-ai';
import { EmbeddingProvider } from 'src/common/interfaces/embedding-provider.interface';

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'gemini';
  readonly dimensions: number | null = null;

  private readonly client: GoogleGenerativeAI;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.client = new GoogleGenerativeAI(apiKey);
  }

  async embedTexts(texts: string[]): Promise<number[][]> {
    const model = this.client.getGenerativeModel({ model: this.model });
    // The Gemini SDK embeds one string at a time; run sequentially to stay within
    // conservative per-minute rate limits (fine for the small batches ingestion produces).
    const embeddings: number[][] = [];
    for (const text of texts) {
      const result = await model.embedContent(text);
      embeddings.push(result.embedding.values);
    }
    return embeddings;
  }

  async embedQuery(text: string): Promise<number[]> {
    const [embedding] = await this.embedTexts([text]);
    return embedding;
  }
}
