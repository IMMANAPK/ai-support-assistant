import * as fs from 'fs';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from 'src/app.module';
import { EMBEDDING_PROVIDER } from 'src/providers/embeddings/embeddings.module';
import { LLM_PROVIDER } from 'src/providers/llm/llm.module';
import { EmbeddingProvider } from 'src/common/interfaces/embedding-provider.interface';
import { LlmProvider } from 'src/common/interfaces/llm-provider.interface';

/**
 * Real HTTP requests through the real Nest app (routing, ValidationPipe,
 * multer, controllers, chunking, SQLite storage) — only the external LLM
 * and embedding SDK calls are swapped for fakes, so this runs with no API
 * keys and no network access, exercising everything else for real.
 */
describe('IngestionController (e2e)', () => {
  let app: INestApplication;
  const dbPath = './data/db/test-e2e-ingestion.sqlite';
  const uploadDir = './data/raw/test-e2e-ingestion';

  const fakeEmbeddingProvider: EmbeddingProvider = {
    name: 'fake',
    dimensions: 3,
    embedTexts: async (texts: string[]) => texts.map(() => [1, 0, 0]),
    embedQuery: async () => [1, 0, 0],
  };

  const fakeLlmProvider: LlmProvider = {
    name: 'fake',
    generate: async () => 'fake document summary',
    generateStream: async function* () {
      yield 'fake';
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

  it('rejects an unsupported file type with 400', async () => {
    const res = await request(app.getHttpServer())
      .post('/ingest/file')
      .attach('file', Buffer.from('hello'), 'notes.txt');

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('.txt');
  });

  it('rejects a request with no file with 400', async () => {
    const res = await request(app.getHttpServer()).post('/ingest/file');
    expect(res.status).toBe(400);
  });

  it('ingests a valid CSV end-to-end and persists it to disk under RAW_UPLOAD_DIR', async () => {
    const csv = 'question,answer\n"How do I reset my password?","Use the reset link."\n';
    const res = await request(app.getHttpServer()).post('/ingest/file').attach('file', Buffer.from(csv), 'faq.csv');

    expect(res.status).toBe(201);
    expect(res.body.rawUnits).toBe(1);
    // +1 chunk for the auto-generated document summary chunk.
    expect(res.body.chunksIndexed).toBe(2);
    expect(fs.readdirSync(uploadDir).some((f) => f.endsWith('faq.csv'))).toBe(true);
  });

  it('surfaces a malformed CSV as a 400 with the parse error, not a 500', async () => {
    const brokenCsv = 'a,b\n1,"hello, world",extra\n';
    const res = await request(app.getHttpServer())
      .post('/ingest/file')
      .attach('file', Buffer.from(brokenCsv), 'broken.csv');

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('broken.csv');
  });

  it('validates URL format on /ingest/url', async () => {
    const res = await request(app.getHttpServer()).post('/ingest/url').send({ url: 'not-a-url' });
    expect(res.status).toBe(400);
  });

  it('accepts a well-formed request body on /ingest/url and attempts the fetch (fails cleanly on an unreachable host)', async () => {
    const res = await request(app.getHttpServer())
      .post('/ingest/url')
      .send({ url: 'https://example.invalid/does-not-exist' });

    // Validation passes; the actual network fetch fails and is surfaced as a
    // 400 (not a 500) by the same error-wrapping used for file ingestion.
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('example.invalid');
  });

  it('lists ingested sources, most recently ingested first, and clearing empties it', async () => {
    await request(app.getHttpServer())
      .post('/ingest/file')
      .attach('file', Buffer.from('question,answer\n"Q1","A1"\n'), 'first.csv');
    await request(app.getHttpServer())
      .post('/ingest/file')
      .attach('file', Buffer.from('question,answer\n"Q2","A2"\n'), 'second.csv');

    const before = await request(app.getHttpServer()).get('/ingest/sources');
    expect(before.status).toBe(200);
    const names = before.body.sources.map((s: { source: string }) => s.source);
    expect(names.some((n: string) => n.endsWith('second.csv'))).toBe(true);
    expect(names.some((n: string) => n.endsWith('first.csv'))).toBe(true);
    // Most recently ingested first.
    expect(names.findIndex((n: string) => n.endsWith('second.csv'))).toBeLessThan(
      names.findIndex((n: string) => n.endsWith('first.csv')),
    );

    const cleared = await request(app.getHttpServer()).delete('/ingest');
    expect(cleared.status).toBe(200);
    expect(cleared.body).toEqual({ cleared: true });

    const after = await request(app.getHttpServer()).get('/ingest/sources');
    expect(after.body.sources).toEqual([]);
  });
});
