import * as fs from 'fs';
import * as path from 'path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Database from 'better-sqlite3';
import { AppConfig } from 'src/config/configuration.type';

export const SQLITE_CONNECTION = 'SQLITE_CONNECTION';

/** Adds the "citations" column to conversation_messages for databases created
 * before it existed — CREATE TABLE IF NOT EXISTS alone won't alter an
 * already-existing table, so a real (if minimal) migration step is needed. */
function migrateAddCitationsColumn(db: Database.Database): void {
  const columns = db.prepare('PRAGMA table_info(conversation_messages)').all() as { name: string }[];
  if (!columns.some((col) => col.name === 'citations')) {
    db.exec('ALTER TABLE conversation_messages ADD COLUMN citations TEXT');
  }
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS chunks (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  metadata TEXT NOT NULL,
  embedding TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  citations TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_conversation_session ON conversation_messages (session_id, created_at);

-- Lexical (BM25) side of hybrid search, fused with cosine similarity over
-- the embeddings in "chunks". Kept as a plain (non-external-content) FTS5
-- table so it's a simple insert-alongside, no content_rowid sync triggers.
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(id UNINDEXED, text);
`;

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: SQLITE_CONNECTION,
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>): Database.Database => {
        const dbPath = configService.get('storage', { infer: true }).sqliteDbPath;
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        const db = new Database(dbPath);
        db.pragma('journal_mode = WAL');
        db.exec(SCHEMA);
        migrateAddCitationsColumn(db);
        return db;
      },
    },
  ],
  exports: [SQLITE_CONNECTION],
})
export class DatabaseModule {}
