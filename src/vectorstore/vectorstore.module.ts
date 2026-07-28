import { Module } from '@nestjs/common';
import { DatabaseModule } from 'src/database/database.module';
import { VectorStoreService } from './vectorstore.service';

@Module({
  imports: [DatabaseModule],
  providers: [VectorStoreService],
  exports: [VectorStoreService],
})
export class VectorStoreModule {}
