import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { ChatMessage } from 'src/common/interfaces/llm-provider.interface';
import { SQLITE_CONNECTION } from 'src/database/database.module';
import { AppConfig } from 'src/config/configuration.type';
import { Citation } from 'src/chat/chat.types';

export interface MessageRow {
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[] | null;
}

interface MessageRowRaw {
  role: 'user' | 'assistant';
  content: string;
  citations: string | null;
}

/** Multi-turn conversation history, keyed by session_id, persisted to SQLite so
 * it survives server restarts. */
@Injectable()
export class ConversationService {
  private readonly historyTurns: number;

  constructor(
    @Inject(SQLITE_CONNECTION) private readonly db: Database.Database,
    configService: ConfigService<AppConfig, true>,
  ) {
    this.historyTurns = configService.get('rag', { infer: true }).conversationHistoryTurns;
  }

  createSession(): string {
    return uuidv4();
  }

  addMessage(sessionId: string, role: 'user' | 'assistant', content: string, citations?: Citation[]): void {
    this.db
      .prepare('INSERT INTO conversation_messages (id, session_id, role, content, citations) VALUES (?, ?, ?, ?, ?)')
      .run(uuidv4(), sessionId, role, content, citations ? JSON.stringify(citations) : null);
  }

  /** Most recent N turns, oldest first, ready to splice into an LLM prompt. */
  getRecentHistory(sessionId: string): ChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT role, content FROM conversation_messages
         WHERE session_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(sessionId, this.historyTurns * 2) as Pick<MessageRow, 'role' | 'content'>[];

    return rows.reverse().map((row) => ({ role: row.role, content: row.content }));
  }

  getFullHistory(sessionId: string): MessageRow[] {
    const rows = this.db
      .prepare(
        'SELECT role, content, citations FROM conversation_messages WHERE session_id = ? ORDER BY created_at ASC',
      )
      .all(sessionId) as MessageRowRaw[];

    return rows.map((row) => ({
      role: row.role,
      content: row.content,
      citations: row.citations ? (JSON.parse(row.citations) as Citation[]) : null,
    }));
  }

  clearSession(sessionId: string): void {
    this.db.prepare('DELETE FROM conversation_messages WHERE session_id = ?').run(sessionId);
  }
}
