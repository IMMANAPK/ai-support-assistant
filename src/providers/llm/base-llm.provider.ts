import { ChatMessage, LlmProvider } from 'src/common/interfaces/llm-provider.interface';

/** Implements `generate` once on top of `generateStream` so each concrete
 * provider only has to implement the streaming path. */
export abstract class BaseLlmProvider implements LlmProvider {
  abstract readonly name: string;
  abstract generateStream(messages: ChatMessage[]): AsyncGenerator<string, void, unknown>;

  async generate(messages: ChatMessage[]): Promise<string> {
    let full = '';
    for await (const piece of this.generateStream(messages)) {
      full += piece;
    }
    return full;
  }
}
