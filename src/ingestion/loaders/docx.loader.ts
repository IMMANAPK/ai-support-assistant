import * as path from 'path';
import * as mammoth from 'mammoth';
import * as cheerio from 'cheerio';
import { RawDocument } from 'src/common/interfaces/document.interface';

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/**
 * Converts to HTML (not raw text) so heading tags survive and we can split the
 * document into citable sections, the same way the PDF loader splits by page.
 */
export async function loadDocx(filePath: string): Promise<RawDocument[]> {
  const source = path.basename(filePath);
  const { value: html } = await mammoth.convertToHtml({ path: filePath });
  const $ = cheerio.load(html);

  const sections: { heading: string; paragraphs: string[] }[] = [{ heading: 'Document', paragraphs: [] }];

  $('body')
    .children()
    .each((_, el) => {
      const tag = (el as { tagName?: string }).tagName?.toLowerCase();
      const text = $(el).text().trim();
      if (!text) return;

      if (tag && HEADING_TAGS.has(tag)) {
        sections.push({ heading: text, paragraphs: [] });
      } else {
        sections[sections.length - 1].paragraphs.push(text);
      }
    });

  const docs: RawDocument[] = [];
  sections.forEach((section, index) => {
    const body = section.paragraphs.join('\n').trim();
    if (!body) return;
    docs.push({
      text: body,
      source,
      metadata: { type: 'docx', section: section.heading, sectionIndex: index },
    });
  });

  return docs;
}
