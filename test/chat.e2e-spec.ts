import * as fs from 'fs';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { EMBEDDING_PROVIDER } from 'src/providers/embeddings/embeddings.module';
import { LLM_PROVIDER } from 'src/providers/llm/llm.module';
import { EmbeddingProvider } from 'src/common/interfaces/embedding-provider.interface';
import { LlmProvider } from 'src/common/interfaces/llm-provider.interface';

describe('ChatController (e2e)', () => {
  let app: INestApplication;
  const dbPath = './data/db/test-e2e-chat.sqlite';
  const uploadDir = './data/raw/test-e2e-chat';

  // A constant embedding means cosine similarity is always 1.0 against any
  // stored chunk's (also-constant) embedding — a deterministic way to make
  // the "sufficient context" path fire without needing a real embedding model.
  const fakeEmbeddingProvider: EmbeddingProvider = {
    name: 'fake',
    dimensions: 3,
    embedTexts: async (texts: string[]) => texts.map(() => [1, 0, 0]),
    embedQuery: async () => [1, 0, 0],
  };

  const fakeLlmProvider: LlmProvider = {
    name: 'fake',
    generate: async () => 'fake',
    generateStream: async function* () {
      yield 'fake';
      yield ' answer';
    },
  };

  beforeAll(async () => {
    process.env.SQLITE_DB_PATH = dbPath;
    process.env.RAW_UPLOAD_DIR = uploadDir;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EMBEDDING_PROVIDER)
      .useValue(fakeEmbeddingProvider)
      .overrideProvider(LLM_PROVIDER)
      .useValue(fakeLlmProvider)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    for (const p of [dbPath, `${dbPath}-shm`, `${dbPath}-wal`]) fs.rmSync(p, { force: true });
    fs.rmSync(uploadDir, { recursive: true, force: true });
  });

  it('creates a new session', async () => {
    const res = await request(app.getHttpServer()).post('/chat/session');
    expect(res.status).toBe(201);
    expect(typeof res.body.sessionId).toBe('string');
    expect(res.body.sessionId.length).toBeGreaterThan(0);
  });

  it('streams an SSE insufficient-context refusal when the knowledge base is empty, without ever calling the LLM', async () => {
    const session = await request(app.getHttpServer()).post('/chat/session');

    const res = await request(app.getHttpServer())
      .post('/chat')
      .send({ sessionId: session.body.sessionId, message: 'anything at all' });

    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: token');
    expect(res.text).toContain("don't have enough information");
    expect(res.text).toContain('event: done');
    expect(res.text).toContain('"insufficientContext":true');
    // The fake LLM's generateStream would yield a "fake" token if called -
    // it must not appear, since the guardrail should short-circuit first.
    expect(res.text).not.toContain('"content":"fake"');
  });

  it('streams a real cited answer once context is sufficient, and persists both turns to history', async () => {
    await request(app.getHttpServer())
      .post('/ingest/file')
      .attach('file', Buffer.from('question,answer\n"Q","A"\n'), 'faq.csv');

    const session = await request(app.getHttpServer()).post('/chat/session');
    const sessionId = session.body.sessionId;

    const res = await request(app.getHttpServer()).post('/chat').send({ sessionId, message: 'what is Q?' });

    // Tokens stream as separate SSE events, not pre-concatenated.
    expect(res.text).toContain('"content":"fake"');
    expect(res.text).toContain('"content":" answer"');
    expect(res.text).toContain('"insufficientContext":false');
    expect(res.text).toMatch(/"citations":\[\{.*"source"/);
    expect(res.text).toContain('"timings":{');

    const history = await request(app.getHttpServer()).get(`/chat/${sessionId}/history`);
    expect(history.status).toBe(200);
    const [userTurn, assistantTurn] = history.body.messages;
    expect(userTurn).toEqual({ role: 'user', content: 'what is Q?', citations: null });
    expect(assistantTurn.role).toBe('assistant');
    expect(assistantTurn.content).toBe('fake answer');
    // Also matches the summary chunk auto-generated at ingest time, alongside the row chunk.
    expect(assistantTurn.citations.length).toBeGreaterThan(0);
    expect(assistantTurn.citations[0]).toEqual(expect.objectContaining({ source: expect.any(String) }));
  });

  it('returns an empty history for a session that never sent a message', async () => {
    const session = await request(app.getHttpServer()).post('/chat/session');
    const res = await request(app.getHttpServer()).get(`/chat/${session.body.sessionId}/history`);
    expect(res.status).toBe(200);
    expect(res.body.messages).toEqual([]);
  });
});
