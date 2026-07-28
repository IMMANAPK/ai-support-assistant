import { ConfigService } from '@nestjs/config';
import { ChunkerService } from './chunker.service';
import { AppConfig } from 'src/config/configuration.type';

function makeChunker(chunkSize: number, chunkOverlap: number): ChunkerService {
  const configService = {
    get: (key: string) => (key === 'rag' ? { chunkSize, chunkOverlap } : undefined),
  } as unknown as ConfigService<AppConfig, true>;
  return new ChunkerService(configService);
}

describe('ChunkerService', () => {
  it('returns the whole text as a single chunk when under the size limit', () => {
    const chunker = makeChunker(100, 10);
    const chunks = chunker.splitText('a short piece of text');
    expect(chunks).toEqual(['a short piece of text']);
  });

  it('splits long text into multiple pieces that respect the size limit', () => {
    const chunker = makeChunker(50, 0);
    const text = Array.from({ length: 10 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
    const chunks = chunker.splitText(text);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(50);
    }
    // no content lost
    expect(chunks.join(' ')).toContain('Sentence number 0 is here.');
    expect(chunks.join(' ')).toContain('Sentence number 9 is here.');
  });

  it('carries the overlap tail from the previous chunk into the next one', () => {
    const chunker = makeChunker(30, 10);
    const text = 'A'.repeat(20) + ' ' + 'B'.repeat(20) + ' ' + 'C'.repeat(20);
    const chunks = chunker.splitText(text);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[1].startsWith(chunks[0].slice(-10))).toBe(true);
  });

  it('chunkDocuments preserves source and metadata and increments chunkIndex', () => {
    const chunker = makeChunker(1000, 0);
    const chunks = chunker.chunkDocuments([
      { text: 'first doc text', source: 'a.pdf', metadata: { type: 'pdf', page: 1 } },
      { text: 'second doc text', source: 'b.csv', metadata: { type: 'csv', row: 3 } },
    ]);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({ source: 'a.pdf', chunkIndex: 0, metadata: { type: 'pdf', page: 1 } });
    expect(chunks[1]).toMatchObject({ source: 'b.csv', chunkIndex: 0, metadata: { type: 'csv', row: 3 } });
  });
});
