import * as fs from 'fs/promises';
import * as path from 'path';
// pdf-parse has no default-export-friendly types; require keeps it simple and avoids esModuleInterop edge cases.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const pdfParse = require('pdf-parse');
import { RawDocument } from 'src/common/interfaces/document.interface';

interface PdfJsTextItem {
  str: string;
  transform: number[];
}
interface PdfJsPage {
  getTextContent(options?: {
    normalizeWhitespace?: boolean;
    disableCombineTextItems?: boolean;
  }): Promise<{ items: PdfJsTextItem[] }>;
}

/**
 * pdf-parse always joins pages with "\n\n" internally (there is no reliable
 * form-feed marker across PDF generators) — so page boundaries would otherwise
 * be lost. We hook pdf-parse's per-page `pagerender` callback to capture each
 * page's text into its own array entry as a side effect, before it gets joined.
 */
function extractPageText(page: PdfJsPage): Promise<string> {
  return page.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false }).then((content) => {
    let lastY: number | undefined;
    let text = '';
    for (const item of content.items) {
      text += lastY === undefined || lastY === item.transform[5] ? item.str : `\n${item.str}`;
      lastY = item.transform[5];
    }
    return text;
  });
}

export async function loadPdf(filePath: string): Promise<RawDocument[]> {
  const source = path.basename(filePath);
  const buffer = await fs.readFile(filePath);

  const pages: string[] = [];
  await pdfParse(buffer, {
    pagerender: (page: PdfJsPage) =>
      extractPageText(page).then((text) => {
        pages.push(text);
        return text;
      }),
  });

  const docs: RawDocument[] = [];
  pages.forEach((pageText, index) => {
    const trimmed = pageText.trim();
    if (!trimmed) return;
    docs.push({
      text: trimmed,
      source,
      metadata: { type: 'pdf', page: index + 1 },
    });
  });

  return docs;
}
