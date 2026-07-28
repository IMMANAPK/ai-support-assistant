import axios from 'axios';
import * as cheerio from 'cheerio';
import { RawDocument } from 'src/common/interfaces/document.interface';

const HEADERS = { 'User-Agent': 'ai-support-assistant/1.0 (+RAG ingestion bot)' };

/** One RawDocument for the whole page, with the page title kept for citation. */
export async function loadWebPage(url: string, timeoutMs = 15000): Promise<RawDocument[]> {
  const response = await axios.get<string>(url, { headers: HEADERS, timeout: timeoutMs });
  const $ = cheerio.load(response.data);

  $('script, style, nav, footer, header, noscript').remove();

  const title = $('title').first().text().trim() || url;
  const text = $('body')
    .text()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

  if (!text) return [];

  return [
    {
      text,
      source: url,
      metadata: { type: 'web', title, url },
    },
  ];
}
