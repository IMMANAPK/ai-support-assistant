export interface AppConfig {
  port: number;
  llmProvider: 'openai' | 'claude' | 'gemini' | 'ollama';
  embeddingProvider: 'openai' | 'gemini' | 'ollama';
  openai: { apiKey: string; chatModel: string; embeddingModel: string };
  anthropic: { apiKey: string; chatModel: string };
  gemini: { apiKey: string; chatModel: string; embeddingModel: string };
  ollama: { baseUrl: string; chatModel: string; embeddingModel: string };
  rag: {
    chunkSize: number;
    chunkOverlap: number;
    retrievalTopK: number;
    similarityThreshold: number;
    conversationHistoryTurns: number;
    hybridAlpha: number;
    contextCharBudget: number;
  };
  storage: { sqliteDbPath: string; rawUploadDir: string };
}
