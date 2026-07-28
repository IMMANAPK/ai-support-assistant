import * as path from 'path';
import { loadDocx } from './docx.loader';

// Uses the real, committed sample DOCX (samples/pos-onboarding-guide.docx),
// which has one h1 title followed by 10 numbered h2 sections.
const FIXTURE = path.join(__dirname, '../../../samples/pos-onboarding-guide.docx');

describe('docx.loader', () => {
  it('splits a real DOCX into one RawDocument per heading (h1 + 10 h2 sections)', async () => {
    const docs = await loadDocx(FIXTURE);

    expect(docs).toHaveLength(11);
    expect(docs.every((d) => d.source === 'pos-onboarding-guide.docx')).toBe(true);
    expect(docs.every((d) => d.metadata.type === 'docx')).toBe(true);
  });

  it('uses the heading text as the citable section name, in document order', async () => {
    const docs = await loadDocx(FIXTURE);

    expect(docs[0].metadata.section).toBe('Merchant Onboarding & Plans Guide');
    expect(docs[1].metadata.section).toBe('1. Onboarding Steps');
    expect(docs[docs.length - 1].metadata.section).toBe('10. Account Closure & Data Export');

    // sectionIndex increases monotonically with document order.
    const indices = docs.map((d) => d.metadata.sectionIndex);
    expect(indices).toEqual([...indices].sort((a, b) => Number(a) - Number(b)));
  });

  it('puts each section’s own paragraph content under its own heading, not mixed with neighbors', async () => {
    const docs = await loadDocx(FIXTURE);

    const pricing = docs.find((d) => d.metadata.section === '2. Plan Pricing')!;
    expect(pricing.text).toContain('Enterprise plan');
    expect(pricing.text).not.toContain('PCI-DSS'); // that's section 4's content

    const retention = docs.find((d) => d.metadata.section === '4. Data Retention & Security')!;
    expect(retention.text).toContain('PCI-DSS');
    expect(retention.text).not.toContain('Enterprise plan');
  });
});
