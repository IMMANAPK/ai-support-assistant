/** A logical unit of source text before chunking: a PDF page, a CSV row,
 * a DOCX section, or a whole web page — whatever is small enough to cite meaningfully. */
export interface RawDocument {
  text: string;
  source: string;
  metadata: Record<string, string | number>;
}

/** A chunk ready to be embedded and stored, carrying enough metadata to cite back to. */
export interface DocumentChunk {
  id: string;
  text: string;
  source: string;
  chunkIndex: number;
  metadata: Record<string, string | number>;
}

export interface RetrievedChunk extends DocumentChunk {
  score: number;
}
