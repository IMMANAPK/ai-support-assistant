import OpenAI from 'openai';
import { ChatMessage } from 'src/common/interfaces/llm-provider.interface';
import { BaseLlmProvider } from './base-llm.provider';

export class OpenAiLlmProvider extends BaseLlmProvider {
  readonly name = 'openai';
  private readonly client: OpenAI;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    super();
    this.client = new OpenAI({ apiKey });
  }

  async *generateStream(messages: ChatMessage[]): AsyncGenerator<string, void, unknown> {
    const stream = await this.client.chat.completions.create({
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      stream: true,
    });

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield delta;
    }
  }
}
