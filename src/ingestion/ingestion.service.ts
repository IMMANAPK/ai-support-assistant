import { Inject, Injectable, Logger } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { EmbeddingProvider } from 'src/common/interfaces/embedding-provider.interface';
import { LlmProvider } from 'src/common/interfaces/llm-provider.interface';
import { DocumentChunk, RawDocument } from 'src/common/interfaces/document.interface';
import { EMBEDDING_PROVIDER } from 'src/providers/embeddings/embeddings.module';
import { LLM_PROVIDER } from 'src/providers/llm/llm.module';
import { VectorStoreService } from 'src/vectorstore/vectorstore.service';
import { ChunkerService } from './chunking/chunker.service';
import { loadFile, loadWebPage } from './loaders';

export interface IngestResult {
  source: string;
  rawUnits: number;
  chunksIndexed: number;
}

const SUMMARY_SOURCE_CHAR_LIMIT = 6000;

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly chunker: ChunkerService,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddingProvider: EmbeddingProvider,
    @Inject(LLM_PROVIDER) private readonly llmProvider: LlmProvider,
    private readonly vectorStore: VectorStoreService,
  ) {}

  /** displayName overrides what loaders derive from filePath's basename —
   * filePath is a UUID-prefixed path on disk (to avoid collisions between
   * uploads), but that UUID has no business leaking into citations or the
   * LLM's own context, so callers pass the user's original filename here. */
  async ingestFile(filePath: string, displayName?: string): Promise<IngestResult> {
    const docs = await loadFile(filePath);
    return this.ingestRawDocuments(displayName ? docs.map((d) => ({ ...d, source: displayName })) : docs);
  }

  async ingestUrl(url: string): Promise<IngestResult> {
    const docs = await loadWebPage(url);
    return this.ingestRawDocuments(docs);
  }

  listSources(): { source: string; chunks: number; lastIngestedAt: string }[] {
    return this.vectorStore.listSources();
  }

  clearAll(): void {
    this.vectorStore.clear();
  }

  private async ingestRawDocuments(docs: RawDocument[]): Promise<IngestResult> {
    if (docs.length === 0) {
      return { source: 'unknown', rawUnits: 0, chunksIndexed: 0 };
    }

    const chunks = this.chunker.chunkDocuments(docs);
    this.logger.log(`Chunked ${docs.length} unit(s) from "${docs[0].source}" into ${chunks.length} chunk(s)`);

    const summaryChunk = await this.buildSummaryChunk(docs);
    const allChunks = summaryChunk ? [summaryChunk, ...chunks] : chunks;

    const embeddings = await this.embeddingProvider.embedTexts(allChunks.map((c) => c.text));
    this.vectorStore.upsertChunks(allChunks, embeddings);

    return { source: docs[0].source, rawUnits: docs.length, chunksIndexed: allChunks.length };
  }

  /** A whole-document summary, stored as its own retrievable chunk, so
   * "what is this document about" style questions have something to match
   * against — plain chunk-level retrieval has nothing to retrieve for those
   * otherwise, since no single fact chunk describes the document as a whole. */
  private async buildSummaryChunk(docs: RawDocument[]): Promise<DocumentChunk | null> {
    const source = docs[0].source;
    const combinedText = docs
      .map((d) => d.text)
      .join('\n')
      .slice(0, SUMMARY_SOURCE_CHAR_LIMIT);

    try {
      const summary = await this.llmProvider.generate([
        {
          role: 'system',
          content:
            'Summarize what this document/knowledge-base source covers in 2-3 sentences, ' +
            'so it can help answer "what is this document about" style questions. Be factual, no preamble.',
        },
        { role: 'user', content: combinedText },
      ]);

      return {
        id: uuidv4(),
        // Deliberately packed with the synonyms people actually use for this
        // kind of meta-question ("file" as well as "document", "purpose",
        // "main topic", "useful for") — the BM25 side of hybrid search can
        // only match a query's exact words, and cosine alone (~0.2 for these
        // short, low-content questions) isn't enough to clear the threshold
        // on its own. Verified live: "document" alone matched but "file" and
        // "useful for" didn't, until this wording covered them too.
        text: `Overview of this document (this file) "${source}" — what it is about, its purpose, main topic, and what it's useful for: ${summary.trim()}`,
        source,
        chunkIndex: -1,
        metadata: { type: 'summary' },
      };
    } catch (err) {
      this.logger.warn(`Skipped summary chunk for "${source}": ${err instanceof Error ? err.message : err}`);
      return null;
    }
  }
}
