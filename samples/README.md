# Sample content

Realistic sample content for a retail/restaurant **POS + billing platform**
(the kind of company this assessment is being evaluated for) — covering
billing, payments, POS hardware, QR ordering, loyalty/marketing, and
inventory. **Not scraped from any real company's documentation** — it's
written to be a realistic stand-in so the assistant can be demoed on-domain
with varied document structures instead of generic/unrelated files.

## Files

| File | Format | What it covers | What it exercises |
|---|---|---|---|
| `pos-billing-support-faq.csv` | CSV | Subscription billing, payments, refunds, POS hardware, QR ordering, onboarding, integrations, AI/marketing (24 Q&A rows) | Row-level citations, FAQ-style retrieval |
| `pos-onboarding-guide.docx` / `.pdf` | DOCX + PDF | Onboarding steps, plan pricing, hardware specs, data retention, refund escalation, API access (10 sections) | Section-level (DOCX) and page-level (PDF) citations; facts unique to this doc, not the CSV |
| `digital-marketing-playbook.docx` / `.pdf` | DOCX + PDF | Campaign types, loyalty program, AI-generated offers, analytics (nested h1 → h2 → h3 headings) | Nested heading structure, multi-page PDF splitting |
| `outlet-inventory.csv` | CSV | Per-outlet stock levels across 3 outlets, 5 items each | Non-FAQ structured data; cross-row comparison reasoning (e.g. "which outlet is lowest on X") |

## Try it

```bash
npm run start:dev
# then in the UI at http://localhost:3000, upload any file above
# or ingest everything at once:
npm run ingest -- ./samples
```

A web page can also be ingested via the UI's "Ingest a web page" field or
`POST /ingest/url` — any public page works, e.g. a Wikipedia article.

## Good demo questions once ingested

**Simple fact lookup:**
- "How long does it take for card settlements to reach my bank account?"
- "What does the Enterprise plan cost and what does it include?"
- "How many loyalty points does a customer earn per rupee spent?"

**Cross-row / cross-document reasoning:**
- "Which outlet has the lowest stock of Mozzarella Cheese, and is it below the reorder threshold?"
- "What are the API rate limits for Enterprise merchants?" (only in the onboarding guide, not the CSV)

**Guardrail (should refuse, not fabricate):**
- "hi" / "what is this file about?" — see the main README's known-limitations note on why vague/meta queries can under-score even when relevant content exists.
