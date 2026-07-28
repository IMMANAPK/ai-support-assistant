import { splitSystemPrompt } from './message.util';
import { ChatMessage } from 'src/common/interfaces/llm-provider.interface';

describe('splitSystemPrompt', () => {
  it('separates the system message from the user/assistant turns', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'You are a support assistant.' },
      { role: 'user', content: 'earlier question' },
      { role: 'assistant', content: 'earlier answer' },
      { role: 'user', content: 'real question' },
    ];

    const { system, turns } = splitSystemPrompt(messages);

    expect(system).toBe('You are a support assistant.');
    expect(turns).toEqual([
      { role: 'user', content: 'earlier question' },
      { role: 'assistant', content: 'earlier answer' },
      { role: 'user', content: 'real question' },
    ]);
  });

  it('joins multiple system messages with a blank line', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'Rule one.' },
      { role: 'system', content: 'Rule two.' },
      { role: 'user', content: 'question' },
    ];

    const { system, turns } = splitSystemPrompt(messages);

    expect(system).toBe('Rule one.\n\nRule two.');
    expect(turns).toEqual([{ role: 'user', content: 'question' }]);
  });

  it('returns an empty system string and all turns unchanged when there is no system message', () => {
    const messages: ChatMessage[] = [{ role: 'user', content: 'question' }];
    const { system, turns } = splitSystemPrompt(messages);

    expect(system).toBe('');
    expect(turns).toEqual(messages);
  });
});
