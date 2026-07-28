import Anthropic from '@anthropic-ai/sdk';
import { ChatMessage } from 'src/common/interfaces/llm-provider.interface';
import { BaseLlmProvider } from './base-llm.provider';
import { splitSystemPrompt } from './message.util';

export class ClaudeLlmProvider extends BaseLlmProvider {
  readonly name = 'claude';
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string,
    private readonly maxTokens = 1024,
  ) {
    super();
    this.client = new Anthropic({ apiKey });
  }

  async *generateStream(messages: ChatMessage[]): AsyncGenerator<string, void, unknown> {
    const { system, turns } = splitSystemPrompt(messages);

    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: this.maxTokens,
      system: system || undefined,
      messages: turns.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield event.delta.text;
      }
    }
  }
}
