import { ChatMessage } from 'src/common/interfaces/llm-provider.interface';

/** Anthropic and Gemini take the system prompt out-of-band from the turn history;
 * this splits a flat ChatMessage[] into (systemPrompt, remaining turns). */
export function splitSystemPrompt(messages: ChatMessage[]): { system: string; turns: ChatMessage[] } {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const turns = messages.filter((m) => m.role !== 'system');
  return { system, turns };
}
