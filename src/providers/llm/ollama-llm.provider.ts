import { Ollama } from 'ollama';
import { ChatMessage } from 'src/common/interfaces/llm-provider.interface';
import { BaseLlmProvider } from './base-llm.provider';

/** Fully local/offline LLM (no API key). Requires `ollama pull <model>`. */
export class OllamaLlmProvider extends BaseLlmProvider {
  readonly name = 'ollama';
  private readonly client: Ollama;

  constructor(
    baseUrl: string,
    private readonly model: string,
  ) {
    super();
    this.client = new Ollama({ host: baseUrl });
  }

  async *generateStream(messages: ChatMessage[]): AsyncGenerator<string, void, unknown> {
    const stream = await this.client.chat({
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      stream: true,
    });

    for await (const part of stream) {
      if (part.message?.content) yield part.message.content;
    }
  }
}
