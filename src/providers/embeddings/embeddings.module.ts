import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EmbeddingProvider } from 'src/common/interfaces/embedding-provider.interface';
import { AppConfig } from 'src/config/configuration.type';
import { OpenAiEmbeddingProvider } from './openai-embedding.provider';
import { GeminiEmbeddingProvider } from './gemini-embedding.provider';
import { OllamaEmbeddingProvider } from './ollama-embedding.provider';

export const EMBEDDING_PROVIDER = 'EMBEDDING_PROVIDER';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: EMBEDDING_PROVIDER,
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>): EmbeddingProvider => {
        const provider = configService.get('embeddingProvider', { infer: true });
        switch (provider) {
          case 'openai': {
            const cfg = configService.get('openai', { infer: true });
            return new OpenAiEmbeddingProvider(cfg.apiKey, cfg.embeddingModel);
          }
          case 'gemini': {
            const cfg = configService.get('gemini', { infer: true });
            return new GeminiEmbeddingProvider(cfg.apiKey, cfg.embeddingModel);
          }
          case 'ollama': {
            const cfg = configService.get('ollama', { infer: true });
            return new OllamaEmbeddingProvider(cfg.baseUrl, cfg.embeddingModel);
          }
          default:
            throw new Error(`Unknown EMBEDDING_PROVIDER "${provider}". Use openai | gemini | ollama.`);
        }
      },
    },
  ],
  exports: [EMBEDDING_PROVIDER],
})
export class EmbeddingsModule {}
