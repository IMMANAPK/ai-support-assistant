import { describeSource, formatContextBlock, buildMessages } from './prompt.util';
import { RetrievedChunk } from 'src/common/interfaces/document.interface';

function makeChunk(overrides: Partial<RetrievedChunk>): RetrievedChunk {
  return {
    id: 'id',
    text: 'chunk text',
    source: 'file.pdf',
    chunkIndex: 0,
    metadata: { type: 'pdf', page: 1 },
    score: 0.9,
    ...overrides,
  };
}

describe('prompt.util', () => {
  it('describeSource formats each source type for citation', () => {
    expect(describeSource(makeChunk({ metadata: { type: 'pdf', page: 3 } }))).toBe('file.pdf, page 3');
    expect(describeSource(makeChunk({ metadata: { type: 'docx', section: 'Refunds' } }))).toBe(
      'file.pdf, section "Refunds"',
    );
    expect(describeSource(makeChunk({ metadata: { type: 'csv', row: 7 } }))).toBe('file.pdf, row 7');
    expect(
      describeSource(makeChunk({ source: 'https://x.com', metadata: { type: 'web', title: 'Help Center' } })),
    ).toBe('Help Center');
    expect(describeSource(makeChunk({ metadata: { type: 'summary' } }))).toBe('file.pdf, document overview');
  });

  it('formatContextBlock numbers chunks starting at 1', () => {
    const block = formatContextBlock([makeChunk({ text: 'first' }), makeChunk({ text: 'second' })]);
    expect(block).toContain('[1]');
    expect(block).toContain('first');
    expect(block).toContain('[2]');
    expect(block).toContain('second');
  });

  it('buildMessages puts the system prompt first, then history, then the context+question turn', () => {
    const messages = buildMessages([{ role: 'user', content: 'earlier question' }], [makeChunk({})], 'new question');

    expect(messages[0].role).toBe('system');
    expect(messages[1]).toEqual({ role: 'user', content: 'earlier question' });
    expect(messages[2].role).toBe('user');
    expect(messages[2].content).toContain('new question');
    expect(messages[2].content).toContain('[1]');
  });
});
