import { Module } from '@nestjs/common';
import { EmbeddingsModule } from 'src/providers/embeddings/embeddings.module';
import { LlmModule } from 'src/providers/llm/llm.module';
import { VectorStoreModule } from 'src/vectorstore/vectorstore.module';
import { ConversationModule } from 'src/conversation/conversation.module';
import { RagService } from './rag.service';
import { ChatController } from './chat.controller';

@Module({
  imports: [EmbeddingsModule, LlmModule, VectorStoreModule, ConversationModule],
  controllers: [ChatController],
  providers: [RagService],
  exports: [RagService],
})
export class ChatModule {}
