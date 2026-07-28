import * as fs from 'fs/promises';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import { RawDocument } from 'src/common/interfaces/document.interface';

/**
 * One RawDocument per row, rendered as 'column: value' pairs so each row stays
 * a self-contained, citable fact (good for FAQ / ticket-style CSVs).
 */
export async function loadCsv(filePath: string): Promise<RawDocument[]> {
  const source = path.basename(filePath);
  const content = await fs.readFile(filePath, 'utf-8');
  const rows: Record<string, string>[] = parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  const docs: RawDocument[] = [];
  rows.forEach((row, index) => {
    const text = Object.entries(row)
      .filter(([, value]) => String(value ?? '').trim().length > 0)
      .map(([col, value]) => `${col}: ${value}`)
      .join('\n');
    if (!text) return;
    docs.push({
      text,
      source,
      metadata: { type: 'csv', row: index + 1 },
    });
  });

  return docs;
}
