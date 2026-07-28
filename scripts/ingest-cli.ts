import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { IngestionService } from '../src/ingestion/ingestion.service';

const SUPPORTED_EXTENSIONS = new Set(['.pdf', '.docx', '.csv']);

async function main() {
  const folder = process.argv[2];
  if (!folder) {
    console.error('Usage: npm run ingest -- <folder-of-pdf-docx-csv-files>');
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn', 'log'] });
  const ingestionService = app.get(IngestionService);

  const files = fs.readdirSync(folder).filter((f) => SUPPORTED_EXTENSIONS.has(path.extname(f).toLowerCase()));
  console.log(`Found ${files.length} ingestible file(s) in ${folder}`);

  for (const file of files) {
    const fullPath = path.join(folder, file);
    try {
      const result = await ingestionService.ingestFile(fullPath);
      console.log(`  ✓ ${result.source}: ${result.chunksIndexed} chunk(s) indexed (from ${result.rawUnits} unit(s))`);
    } catch (err) {
      console.error(`  ✗ ${file}: ${err instanceof Error ? err.message : err}`);
    }
  }

  await app.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
