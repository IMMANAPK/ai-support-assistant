import * as path from 'path';
import { loadPdf } from './pdf.loader';

// Uses the real, committed sample PDF (samples/pos-onboarding-guide.pdf) as a
// fixture rather than hand-rolling raw PDF bytes, which is fragile and easy
// to get subtly wrong. This is the file whose page-splitting bug was found
// and fixed live this session, so it's also a regression test for that fix.
const FIXTURE = path.join(__dirname, '../../../samples/pos-onboarding-guide.pdf');

describe('pdf.loader', () => {
  it('splits a real multi-page PDF into one RawDocument per page, using pdf.js page boundaries (not text heuristics)', async () => {
    const docs = await loadPdf(FIXTURE);

    expect(docs).toHaveLength(2);
    expect(docs[0].source).toBe('pos-onboarding-guide.pdf');
    expect(docs[0].metadata).toEqual({ type: 'pdf', page: 1 });
    expect(docs[1].metadata).toEqual({ type: 'pdf', page: 2 });
  });

  it('keeps each page as one contiguous block of real extracted text', async () => {
    const docs = await loadPdf(FIXTURE);

    expect(docs[0].text).toContain('Merchant Onboarding & Plans Guide');
    expect(docs[0].text).toContain('1. Onboarding Steps');
    // Content that only appears after the page break must land on page 2,
    // not be merged into page 1 — the exact bug found and fixed this session.
    expect(docs[0].text).not.toContain('API Access for Enterprise Merchants');
    expect(docs[1].text).toContain('API Access for Enterprise Merchants');
  });
});
