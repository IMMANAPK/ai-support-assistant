import * as path from 'path';
import { RawDocument } from 'src/common/interfaces/document.interface';
import { loadPdf } from './pdf.loader';
import { loadDocx } from './docx.loader';
import { loadCsv } from './csv.loader';
import { loadWebPage } from './web.loader';

export { loadPdf, loadDocx, loadCsv, loadWebPage };

export async function loadFile(filePath: string): Promise<RawDocument[]> {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.pdf':
      return loadPdf(filePath);
    case '.docx':
      return loadDocx(filePath);
    case '.csv':
      return loadCsv(filePath);
    default:
      throw new Error(`Unsupported file type "${ext}". Supported: .pdf, .docx, .csv`);
  }
}
