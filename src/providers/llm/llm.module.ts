import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LlmProvider } from 'src/common/interfaces/llm-provider.interface';
import { AppConfig } from 'src/config/configuration.type';
import { OpenAiLlmProvider } from './openai-llm.provider';
import { ClaudeLlmProvider } from './claude-llm.provider';
import { GeminiLlmProvider } from './gemini-llm.provider';
import { OllamaLlmProvider } from './ollama-llm.provider';

export const LLM_PROVIDER = 'LLM_PROVIDER';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: LLM_PROVIDER,
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>): LlmProvider => {
        const provider = configService.get('llmProvider', { infer: true });
        switch (provider) {
          case 'openai': {
            const cfg = configService.get('openai', { infer: true });
            return new OpenAiLlmProvider(cfg.apiKey, cfg.chatModel);
          }
          case 'claude': {
            const cfg = configService.get('anthropic', { infer: true });
            return new ClaudeLlmProvider(cfg.apiKey, cfg.chatModel);
          }
          case 'gemini': {
            const cfg = configService.get('gemini', { infer: true });
            return new GeminiLlmProvider(cfg.apiKey, cfg.chatModel);
          }
          case 'ollama': {
            const cfg = configService.get('ollama', { infer: true });
            return new OllamaLlmProvider(cfg.baseUrl, cfg.chatModel);
          }
          default:
            throw new Error(`Unknown LLM_PROVIDER "${provider}". Use openai | claude | gemini | ollama.`);
        }
      },
    },
  ],
  exports: [LLM_PROVIDER],
})
export class LlmModule {}
