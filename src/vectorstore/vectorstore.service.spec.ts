import Database from 'better-sqlite3';
import { ConfigService } from '@nestjs/config';
import { VectorStoreService } from './vectorstore.service';
import { SCHEMA } from 'src/database/database.module';
import { DocumentChunk } from 'src/common/interfaces/document.interface';
import { AppConfig } from 'src/config/configuration.type';

function makeChunk(id: string, text: string): DocumentChunk {
  return { id, text, source: 'test.csv', chunkIndex: 0, metadata: { type: 'csv', row: 1 } };
}

function makeConfig(hybridAlpha: number): ConfigService<AppConfig, true> {
  return { get: (key: string) => (key === 'rag' ? { hybridAlpha } : undefined) } as unknown as ConfigService<
    AppConfig,
    true
  >;
}

describe('VectorStoreService', () => {
  let db: Database.Database;
  let store: VectorStoreService;

  beforeEach(() => {
    db = new Database(':memory:');
    db.exec(SCHEMA);
    store = new VectorStoreService(db, makeConfig(0.65));
  });

  afterEach(() => db.close());

  it('starts empty', () => {
    expect(store.count()).toBe(0);
  });

  it('ranks by cosine similarity when the query shares no keywords with any chunk', () => {
    const chunks = [
      makeChunk('a', 'about refunds'),
      makeChunk('b', 'about shipping'),
      makeChunk('c', 'about refunds too'),
    ];
    const embeddings = [
      [1, 0, 0],
      [0, 1, 0],
      [0.9, 0.1, 0],
    ];
    store.upsertChunks(chunks, embeddings);

    expect(store.count()).toBe(3);

    // "zzz" shares no terms with any stored chunk, so lexical score is 0 for
    // all of them and ranking is driven purely by cosine similarity.
    const results = store.querySimilar([1, 0, 0], 'zzz', 2);
    expect(results).toHaveLength(2);
    expect(results[0].id).toBe('a');
    expect(results[1].id).toBe('c');
    expect(results[0].score).toBeGreaterThan(results[1].score);
  });

  it('hybrid fusion: a keyword-matching chunk outranks an equally-similar chunk with no keyword match', () => {
    // Both chunks have identical embeddings (cosine score ties at 0 against
    // the query embedding) — the only thing that can break the tie is the
    // BM25 lexical score, which is exactly what this proves is working.
    const chunks = [
      makeChunk('keyword-match', 'The candidate name is Immanuvel and he is a backend developer'),
      makeChunk('no-keyword-match', 'Totally unrelated content about weather patterns in coastal regions'),
    ];
    const embeddings = [
      [0, 0, 1],
      [0, 0, 1],
    ];
    store.upsertChunks(chunks, embeddings);

    const results = store.querySimilar([1, 0, 0], 'candidate name', 2);
    expect(results[0].id).toBe('keyword-match');
    expect(results[0].score).toBeGreaterThan(results[1].score);
  });

  it('alpha=1 ignores lexical score entirely (pure cosine, for comparison)', () => {
    const pureCosineStore = new VectorStoreService(db, makeConfig(1));
    const chunks = [makeChunk('keyword-match', 'candidate name Immanuvel'), makeChunk('better-cosine', 'x')];
    pureCosineStore.upsertChunks(chunks, [
      [0, 0, 1],
      [1, 0, 0],
    ]);

    const results = pureCosineStore.querySimilar([1, 0, 0], 'candidate name', 2);
    // Even though "keyword-match" matches the query text exactly, alpha=1
    // means only cosine counts, so the chunk with the closer embedding wins.
    expect(results[0].id).toBe('better-cosine');
  });

  it('clear() empties both the chunk table and the FTS index', () => {
    store.upsertChunks([makeChunk('a', 'x')], [[1, 0, 0]]);
    expect(store.count()).toBe(1);
    store.clear();
    expect(store.count()).toBe(0);
    // A subsequent match against the now-empty FTS index should not error
    // and should return no lexical boost.
    const results = store.querySimilar([1, 0, 0], 'x', 5);
    expect(results).toHaveLength(0);
  });
});
