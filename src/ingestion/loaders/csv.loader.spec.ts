import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { loadCsv } from './csv.loader';

describe('csv.loader', () => {
  it('produces one RawDocument per row, formatted as column: value pairs', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-loader-'));
    const filePath = path.join(dir, 'faq.csv');
    await fs.writeFile(
      filePath,
      'question,answer\n"How do I reset my password?","Use the reset link on the login page."\n"What are support hours?","9am-6pm IST, Mon-Fri."\n',
    );

    const docs = await loadCsv(filePath);

    expect(docs).toHaveLength(2);
    expect(docs[0].source).toBe('faq.csv');
    expect(docs[0].metadata).toEqual({ type: 'csv', row: 1 });
    expect(docs[0].text).toContain('question: How do I reset my password?');
    expect(docs[0].text).toContain('answer: Use the reset link on the login page.');
    expect(docs[1].metadata).toEqual({ type: 'csv', row: 2 });

    await fs.rm(dir, { recursive: true, force: true });
  });

  it('skips rows that are entirely empty', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'csv-loader-'));
    const filePath = path.join(dir, 'empty-row.csv');
    await fs.writeFile(filePath, 'a,b\n1,2\n,\n');

    const docs = await loadCsv(filePath);

    expect(docs).toHaveLength(1);

    await fs.rm(dir, { recursive: true, force: true });
  });
});
