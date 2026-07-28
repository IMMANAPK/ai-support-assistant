# AI Support Assistant

A RAG-based support assistant built with **NestJS + TypeScript** for the AI/ML
Engineer L2 assessment. It ingests PDFs, Word documents, CSVs, and web pages,
answers questions with inline citations, detects when it doesn't have enough
context instead of guessing, and streams responses token-by-token.

## Architecture

```
Client
  │  POST /ingest/file (pdf|docx|csv) or /ingest/url
  ▼
IngestionService ── loaders (pdf/docx/csv/web) ── ChunkerService
  │
  ▼
EmbeddingProvider (OpenAI | Gemini | Ollama)
  │
  ▼
VectorStoreService (SQLite: cosine similarity + FTS5/BM25, fused)

Client
  │  POST /chat  { sessionId?, message }   (Server-Sent Events)
  ▼
RagService
  ├─ [t=0] if history exists, rewrite the question into a standalone query
  │        via the LLM (resolves pronouns/implicit refs) — skipped on turn 1
  ├─ hybrid-search a candidate pool (cosine + BM25 fusion), then greedily
  │  select chunks up to CONTEXT_CHAR_BUDGET or RETRIEVAL_TOP_K, whichever
  │  hits first
  ├─ if best fused score < SIMILARITY_THRESHOLD → return a canned
  │  "not enough information" answer WITHOUT calling the LLM
  ├─ else build a prompt (system rules + conversation history + numbered
  │  context excerpts + ORIGINAL question) and stream it through LlmProvider
  │  (OpenAI | Claude | Gemini | Ollama)
  └─ persist the turn to ConversationService (SQLite), stream tokens back,
     then emit a final `done` event with structured citations AND a
     `timings` object (rewrite/embed/retrieval/time-to-first-token/
     generation/total, all in ms)
```

Every provider (LLM and embeddings) sits behind a small interface
(`LlmProvider`, `EmbeddingProvider`) and is selected at startup via
`LLM_PROVIDER` / `EMBEDDING_PROVIDER` env vars — swapping OpenAI for Claude,
Gemini, or a fully local Ollama model is a config change, not a code change.

### Why these choices

- **No external services required to run locally**: the vector store and
  conversation history both live in a single SQLite file
  (`better-sqlite3`), with cosine similarity computed in application code.
  That's plenty fast for the corpus sizes this assessment targets, and
  avoids requiring Docker/a vector DB server. Swap in pgvector/Chroma/Pinecone
  in `VectorStoreService` if the corpus grows past a few 10k chunks.
- **Hybrid retrieval (real BM25 + cosine, fused)**: pure embedding similarity
  measurably under-ranks short/vague/proper-noun queries (verified live: a
  resume's own name scored 0.28, below the 0.35 threshold, despite being the
  #1 retrieved match). `VectorStoreService` runs the query through both a
  cosine scan over the stored embeddings and a real BM25 search via a SQLite
  FTS5 virtual table, then fuses them (`RAG_HYBRID_ALPHA`, default 0.65
  toward semantic). Proper nouns and exact terms now match reliably via the
  lexical side even when they carry little embedding-similarity signal.
- **Conversation-aware query rewriting**: history is not just echoed into the
  prompt — when it exists, the current question is first rewritten by the LLM
  into a standalone, reference-resolved query *before* retrieval (e.g. "his
  name?" → "What is the candidate's name?"), so multi-turn context actually
  improves what gets retrieved, not just what the model reads. Skipped
  entirely on the first turn, so it never costs latency when there's no
  history to resolve against.
- **Token-budget-aware context selection**: retrieval pulls a larger
  candidate pool (3x `RETRIEVAL_TOP_K`) from hybrid search, then greedily
  keeps chunks until either `CONTEXT_CHAR_BUDGET` or `RETRIEVAL_TOP_K` is hit
  — real prompt-cost/latency bounding, not just "always take exactly K
  chunks" regardless of size.
- **Citations by construction**: retrieved chunks are numbered `[1]`, `[2]`, ...
  in the prompt, the system prompt requires the model to cite that number
  inline (and forbids citing a number not present in the current turn's
  context), and the same chunks are returned as structured `citations` in the
  `done` SSE event — so citations are traceable, not just a wish the model
  might grant.
- **Hallucination guardrail before the LLM is even called**: if the top
  fused retrieval score is below `SIMILARITY_THRESHOLD`, the pipeline returns
  a fixed "I don't have enough information" response without spending an LLM
  call — cheaper, faster, and impossible for the model to fabricate around.
- **Auto-generated document summary per ingested source**: alongside normal
  chunks, `IngestionService` asks the LLM for a 2-3 sentence overview of each
  ingested document and stores it as its own retrievable chunk
  (`metadata.type === 'summary'`). Without this, whole-document questions like
  "what is this file about?" have nothing to match against, since no single
  fact-chunk describes the document as a whole.
- **Latency is measured, not asserted**: every `done` SSE event carries a
  `timings` object (rewrite/embed/retrieval/time-to-first-token/generation/
  total, all in ms), logged server-side and rendered under each answer in the
  UI — so "low latency" is something you can actually point at per request.

## Known limitations

- **Embedding similarity under-scoring is mitigated, not eliminated.**
  Hybrid search (cosine + BM25) fixes the case that was actually
  reproduced and verified this session — proper nouns / exact terms that
  share vocabulary with the corpus. It does *not* fix a pure paraphrase with
  zero shared vocabulary and low embedding similarity (e.g. a query that
  means the same thing but uses entirely different words) — that's an
  inherent limit of not having a reranker or corrective-retrieval step in
  front of generation. A natural next step: a lightweight LLM-based
  relevance grading pass for scores that land in an ambiguous middle band
  (a "corrective RAG" pattern), only invoked when the fast threshold check
  is inconclusive, to keep the latency cost conditional the same way query
  rewriting is.
- **Flat DOCX heading sections.** `docx.loader.ts` starts a new citable
  section at every heading (`h1`–`h6`) without preserving parent/child
  nesting — an `h3` subsection's citation is just its own heading text, not
  "Section 1 > 1.1 SMS Campaigns". Fine for citation purposes, but the
  hierarchy itself isn't preserved in metadata.
- **Linear-scan cosine search** (see "Why these choices" above) doesn't
  scale past roughly tens of thousands of chunks without a real vector DB —
  the BM25 side already uses a real SQLite index (FTS5), but the semantic
  side is still a full-table scan per query.
- **Query rewriting adds one LLM call per multi-turn message.** It's skipped
  on the first turn and is fast (a short non-streaming completion), but it's
  a real, measurable cost — visible directly in the new `timings.rewriteMs`
  field rather than hidden.

## Project layout

```
src/
  config/                 env config (typed, pluggable provider selection)
  common/                 shared interfaces + DTOs
  providers/
    llm/                  OpenAI / Claude / Gemini / Ollama, one interface
    embeddings/           OpenAI / Gemini / Ollama, one interface
  ingestion/
    loaders/              pdf / docx / csv / web -> RawDocument[]
    chunking/              recursive character splitter with overlap
    ingestion.service.ts   loaders -> chunker -> embeddings -> vector store
    ingestion.controller.ts  POST /ingest/file, POST /ingest/url
  vectorstore/            SQLite chunk store + hybrid search (cosine + FTS5/BM25, fused)
  conversation/           multi-turn history per session_id (SQLite)
  chat/
    rag.service.ts        query rewriting, budget-aware retrieval, insufficient-context check, timing, streaming
    rag.service.spec.ts    core RAG orchestration tests (mocked providers)
    prompt.util.ts         system prompt + citation formatting
    chat.controller.ts     POST /chat (SSE), GET /chat/:sessionId/history
scripts/
  ingest-cli.ts           batch-ingest a folder without running the server
public/
  index.html, style.css, app.js   static chat + ingestion UI (no build step)
samples/
  pos-billing-support-faq.csv             sample POS/billing FAQ (CSV)
  pos-onboarding-guide.docx / .pdf         onboarding, pricing, hardware, data policy (DOCX + PDF)
  digital-marketing-playbook.docx / .pdf   campaigns, loyalty, AI offers (nested headings, multi-page)
  outlet-inventory.csv                     per-outlet stock data (non-FAQ CSV, cross-row reasoning)
  README.md                                what each sample exercises + demo questions
test/
  ingestion.e2e-spec.ts   real HTTP requests through the full app (routing, validation, multer, chunking, SQLite) — only the LLM/embedding SDK calls are mocked, so no API keys or network needed
  chat.e2e-spec.ts        same, for session creation, SSE streaming, insufficient-context guardrail, and history
  jest-e2e.json           e2e Jest config (npm run test:e2e)
```

## Setup

```bash
npm install
cp .env.example .env      # fill in the API key(s) for the provider(s) you pick
npm run start:dev         # UI at http://localhost:3000, Swagger docs at /docs
```

A minimal web UI (`public/`, plain HTML/CSS/JS, no build step, served directly by
Nest via `@nestjs/serve-static`) lets you upload files/URLs and chat with
streaming answers + citations without leaving the browser.

Pick your providers in `.env`:

```
LLM_PROVIDER=openai        # openai | claude | gemini | ollama
EMBEDDING_PROVIDER=openai  # openai | gemini | ollama
```

Only fill in the API key block for the provider(s) you select. `ollama`
requires a local [Ollama](https://ollama.com) install with the model pulled
(`ollama pull llama3.1`, `ollama pull nomic-embed-text`) — no API key needed.

## API

| Method | Path                       | Description                                             |
|--------|----------------------------|-----------------------------------------------------------|
| POST   | `/ingest/file`             | multipart upload, field `file` — `.pdf`, `.docx`, or `.csv` |
| POST   | `/ingest/url`               | `{ "url": "https://..." }` — fetches and indexes a web page |
| POST   | `/chat/session`             | starts a new conversation, returns `{ sessionId }`        |
| POST   | `/chat`                     | `{ sessionId?, message }` — streams SSE (`token` events, then one `done` event with citations) |
| GET    | `/chat/:sessionId/history`  | full turn-by-turn history for a session                   |
| GET    | `/health`                   | liveness check                                             |

Batch-ingest a folder without starting the server:

```bash
npm run ingest -- ./path/to/docs
```

## Requirement → implementation checklist

| Requirement                              | Where                                                          |
|-------------------------------------------|------------------------------------------------------------------|
| Ingest PDFs, Word docs, CSVs               | `src/ingestion/loaders/{pdf,docx,csv}.loader.ts`                 |
| Ingest web pages                           | `src/ingestion/loaders/web.loader.ts`                             |
| Chunk and embed documents                  | `ChunkerService` + `EmbeddingProvider` (pluggable)                |
| RAG pipeline                               | `IngestionService` (index) + `RagService` (retrieve+generate), retrieval is **hybrid** (cosine + BM25 via SQLite FTS5, fused) |
| Use an LLM (OpenAI/Gemini/Claude/Llama)    | `src/providers/llm/*`, selected via `LLM_PROVIDER`                |
| Multi-turn conversation history            | `ConversationService` (SQLite, per `sessionId`) **+ query rewriting**: history is used to resolve pronouns/references before retrieval, not just replayed into the prompt |
| Answers with citations                     | `prompt.util.ts` numbering + `Citation[]` in the `done` SSE event, with an explicit anti-phantom-citation rule |
| Detect insufficient context, avoid fabrication | `RagService.isContextSufficient` against the fused hybrid score — short-circuits before calling the LLM |
| Streaming responses                        | `POST /chat` is Server-Sent Events; every `LlmProvider` streams natively |
| Prompt optimization                        | `prompt.util.ts` (few-shot citation/refusal example, anti-phantom-citation rule) + `RagService.selectWithinBudget` (token/char-budget-capped context, not blind top-K) |
| Low latency (measured)                     | `ChatTimings` on every `done` event (rewrite/embed/retrieval/TTFB/generation/total), logged server-side and shown in the UI |

## Testing

```bash
npm test          # unit tests (31) — chunking, all 4 loaders, hybrid retrieval, RagService orchestration, prompt formatting
npm run test:e2e  # e2e tests (10) — real HTTP requests through the full app
```

None of these need API keys or network access. The loader tests use real
fixtures — the committed sample PDF/DOCX files, and a local `http.createServer`
for the web loader — rather than mocks, so they exercise the actual parsing
libraries (`pdf-parse`/pdf.js, `mammoth`, `cheerio`), not just our glue code.

The e2e tests (`test/*.e2e-spec.ts`) boot the real Nest app — real routing,
`ValidationPipe`, multer, controllers, `ChunkerService`, and a real (temporary)
SQLite database — with only `EMBEDDING_PROVIDER`/`LLM_PROVIDER` swapped for
in-memory fakes via `overrideProvider`. That's what proves the guardrail
short-circuits before an LLM call, SSE framing is correct, and history
persists correctly, all without needing real credentials.

**What still needs a real key to verify**: actual answer quality/behavior
from Claude, Gemini, or Ollama — only OpenAI has been exercised against a
live API in this project so far. Each provider's request-formatting logic
*has* been verified against the real (unauthenticated) Anthropic/Google
endpoints — clean `401`/`API_KEY_INVALID` responses, not client-side crashes
— which confirms the SDK wiring and model names are correct, but not output
quality. `/docs` (Swagger UI) is the fastest way to try a provider manually
once you have a key.
