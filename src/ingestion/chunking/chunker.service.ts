import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v4 as uuidv4 } from 'uuid';
import { DocumentChunk, RawDocument } from 'src/common/interfaces/document.interface';
import { AppConfig } from 'src/config/configuration.type';

const SEPARATORS = ['\n\n', '\n', '. ', ' ', ''];

@Injectable()
export class ChunkerService {
  private readonly chunkSize: number;
  private readonly chunkOverlap: number;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    this.chunkSize = this.configService.get('rag', { infer: true }).chunkSize;
    this.chunkOverlap = this.configService.get('rag', { infer: true }).chunkOverlap;
  }

  chunkDocuments(docs: RawDocument[]): DocumentChunk[] {
    const chunks: DocumentChunk[] = [];
    for (const doc of docs) {
      const pieces = this.splitText(doc.text);
      pieces.forEach((text, chunkIndex) => {
        chunks.push({
          id: uuidv4(),
          text,
          source: doc.source,
          chunkIndex,
          metadata: doc.metadata,
        });
      });
    }
    return chunks;
  }

  /** Recursively splits on progressively finer separators, keeping pieces under
   * chunkSize, then applies overlap once across the final flat list of pieces. */
  splitText(text: string): string[] {
    return this.applyOverlap(this.splitRecursive(text.trim(), SEPARATORS));
  }

  private splitRecursive(trimmed: string, separators: string[]): string[] {
    if (trimmed.length <= this.chunkSize) {
      return trimmed ? [trimmed] : [];
    }

    const [separator, ...rest] = separators;
    // Re-attach the separator to the end of each part (except the last) so that
    // concatenating pieces back together reproduces the original text exactly —
    // String.split() would otherwise silently drop it and lose content.
    const rawParts = separator ? trimmed.split(separator) : trimmed.split('');
    const parts = rawParts.map((part, i) => (separator && i < rawParts.length - 1 ? part + separator : part));

    const merged: string[] = [];
    let current = '';
    for (const part of parts) {
      const candidate = current + part;
      if (candidate.length > this.chunkSize && current) {
        merged.push(current);
        current = part;
      } else {
        current = candidate;
      }
    }
    if (current) merged.push(current);

    const finalPieces: string[] = [];
    for (const piece of merged) {
      if (piece.length > this.chunkSize && rest.length > 0) {
        finalPieces.push(...this.splitRecursive(piece, rest));
      } else {
        finalPieces.push(piece.trim());
      }
    }

    return finalPieces.filter(Boolean);
  }

  private applyOverlap(pieces: string[]): string[] {
    if (pieces.length <= 1 || this.chunkOverlap <= 0) return pieces;

    const withOverlap: string[] = [];
    for (let i = 0; i < pieces.length; i++) {
      if (i === 0) {
        withOverlap.push(pieces[i]);
        continue;
      }
      const prevTail = pieces[i - 1].slice(-this.chunkOverlap);
      withOverlap.push(`${prevTail} ${pieces[i]}`.trim());
    }
    return withOverlap;
  }
}
