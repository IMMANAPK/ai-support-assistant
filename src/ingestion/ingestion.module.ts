import { Module } from '@nestjs/common';
import { EmbeddingsModule } from 'src/providers/embeddings/embeddings.module';
import { LlmModule } from 'src/providers/llm/llm.module';
import { VectorStoreModule } from 'src/vectorstore/vectorstore.module';
import { ChunkerService } from './chunking/chunker.service';
import { IngestionService } from './ingestion.service';
import { IngestionController } from './ingestion.controller';

@Module({
  imports: [EmbeddingsModule, LlmModule, VectorStoreModule],
  controllers: [IngestionController],
  providers: [ChunkerService, IngestionService],
  exports: [IngestionService, ChunkerService],
})
export class IngestionModule {}
