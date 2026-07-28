import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Database from 'better-sqlite3';
import { DocumentChunk, RetrievedChunk } from 'src/common/interfaces/document.interface';
import { SQLITE_CONNECTION } from 'src/database/database.module';
import { AppConfig } from 'src/config/configuration.type';

interface ChunkRow {
  id: string;
  source: string;
  chunk_index: number;
  text: string;
  metadata: string;
  embedding: string;
}

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'am',
  'what',
  'which',
  'who',
  'whom',
  'this',
  'that',
  'of',
  'to',
  'in',
  'on',
  'at',
  'for',
  'and',
  'or',
  'how',
  'do',
  'does',
  'did',
  'it',
  'its',
  'i',
  'you',
  'your',
  'my',
  'me',
  'we',
  'our',
  'with',
  'as',
  'by',
]);

/** Lowercases, strips punctuation, and drops stopwords/empties — used both to
 * build a safe FTS5 MATCH query and to bound the candidate pool sensibly. */
function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Chunks + embeddings live in SQLite; a parallel FTS5 virtual table
 * (`chunks_fts`) provides real BM25 lexical search. Retrieval fuses cosine
 * similarity (semantic) with normalized BM25 (lexical) so proper nouns and
 * other low-semantic-content queries — which score poorly on embeddings
 * alone — still surface via exact term overlap. This keeps the scaffold
 * dependency-free (no vector DB server/Docker required) and is plenty fast
 * for the corpus sizes this assessment targets — swap in pgvector/Chroma/
 * Pinecone here if the corpus grows past a few 10k chunks.
 */
@Injectable()
export class VectorStoreService {
  private readonly hybridAlpha: number;

  constructor(
    @Inject(SQLITE_CONNECTION) private readonly db: Database.Database,
    configService: ConfigService<AppConfig, true>,
  ) {
    this.hybridAlpha = configService.get('rag', { infer: true }).hybridAlpha;
  }

  upsertChunks(chunks: DocumentChunk[], embeddings: number[][]): void {
    const insertChunk = this.db.prepare(
      `INSERT OR REPLACE INTO chunks (id, source, chunk_index, text, metadata, embedding)
       VALUES (@id, @source, @chunk_index, @text, @metadata, @embedding)`,
    );
    const insertFts = this.db.prepare(`INSERT INTO chunks_fts (id, text) VALUES (?, ?)`);

    const insertMany = this.db.transaction((rows: ChunkRow[]) => {
      for (const row of rows) {
        insertChunk.run(row);
        insertFts.run(row.id, row.text);
      }
    });

    const rows: ChunkRow[] = chunks.map((chunk, i) => ({
      id: chunk.id,
      source: chunk.source,
      chunk_index: chunk.chunkIndex,
      text: chunk.text,
      metadata: JSON.stringify(chunk.metadata),
      embedding: JSON.stringify(embeddings[i]),
    }));
    insertMany(rows);
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) as count FROM chunks').get() as { count: number };
    return row.count;
  }

  /** Fuses cosine similarity (all chunks) with BM25 lexical search (chunks
   * sharing at least one query term) into a single ranked list. */
  querySimilar(queryEmbedding: number[], queryText: string, topK: number): RetrievedChunk[] {
    const rows = this.db.prepare('SELECT * FROM chunks').all() as ChunkRow[];
    const lexicalScores = this.keywordScores(queryText);

    const scored = rows.map((row) => {
      const embedding: number[] = JSON.parse(row.embedding);
      const semanticScore = cosineSimilarity(queryEmbedding, embedding);
      const lexicalScore = lexicalScores.get(row.id) ?? 0;
      return {
        id: row.id,
        source: row.source,
        chunkIndex: row.chunk_index,
        text: row.text,
        metadata: JSON.parse(row.metadata),
        score: this.hybridAlpha * semanticScore + (1 - this.hybridAlpha) * lexicalScore,
      } as RetrievedChunk;
    });

    return scored.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  /** Real BM25 via SQLite FTS5, normalized (bm25() is negative-is-better and
   * unbounded) into [0,1] over the returned candidate set so it's safe to
   * fuse with cosine similarity's roughly-[0,1] range. */
  private keywordScores(queryText: string): Map<string, number> {
    const terms = [...new Set(tokenize(queryText))];
    if (terms.length === 0) return new Map();

    const matchQuery = terms.map((t) => `"${t}"`).join(' OR ');
    const rows = this.db
      .prepare(`SELECT id, bm25(chunks_fts) as score FROM chunks_fts WHERE chunks_fts MATCH ? ORDER BY score LIMIT 50`)
      .all(matchQuery) as { id: string; score: number }[];

    if (rows.length === 0) return new Map();

    const bestScore = Math.min(...rows.map((r) => r.score));
    const worstScore = Math.max(...rows.map((r) => r.score));
    const range = worstScore - bestScore;

    // A single match (or several tied matches) has no spread to normalize
    // against — treat it as a full-confidence lexical match rather than 0.
    if (range === 0) return new Map(rows.map((r) => [r.id, 1]));

    return new Map(rows.map((r) => [r.id, (worstScore - r.score) / range]));
  }

  clear(): void {
    this.db.prepare('DELETE FROM chunks').run();
    this.db.prepare('DELETE FROM chunks_fts').run();
  }

  /** One row per ingested source, most recently ingested first — lets
   * callers see what's actually in the knowledge base right now, rather
   * than guessing from what a broad question happens to retrieve.
   * Ordered by SQLite's implicit rowid (guaranteed insertion order), not
   * created_at — that column only has 1-second resolution, so two ingests
   * within the same second would otherwise tie and sort unpredictably. */
  listSources(): { source: string; chunks: number; lastIngestedAt: string }[] {
    return this.db
      .prepare(
        `SELECT source, COUNT(*) as chunks, MAX(created_at) as lastIngestedAt
         FROM chunks GROUP BY source ORDER BY MAX(rowid) DESC`,
      )
      .all() as { source: string; chunks: number; lastIngestedAt: string }[];
  }
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
