import { GoogleGenerativeAI } from '@google/generative-ai';
import { ChatMessage } from 'src/common/interfaces/llm-provider.interface';
import { BaseLlmProvider } from './base-llm.provider';
import { splitSystemPrompt } from './message.util';

export class GeminiLlmProvider extends BaseLlmProvider {
  readonly name = 'gemini';
  private readonly client: GoogleGenerativeAI;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    super();
    this.client = new GoogleGenerativeAI(apiKey);
  }

  async *generateStream(messages: ChatMessage[]): AsyncGenerator<string, void, unknown> {
    const { system, turns } = splitSystemPrompt(messages);
    const model = this.client.getGenerativeModel({
      model: this.model,
      systemInstruction: system || undefined,
    });

    const contents = turns.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const result = await model.generateContentStream({ contents });
    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) yield text;
    }
  }
}
