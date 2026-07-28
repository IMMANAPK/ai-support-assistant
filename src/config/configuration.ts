export default () => ({
  port: parseInt(process.env.PORT ?? '3000', 10),

  llmProvider: process.env.LLM_PROVIDER ?? 'openai',
  embeddingProvider: process.env.EMBEDDING_PROVIDER ?? 'openai',

  openai: {
    apiKey: process.env.OPENAI_API_KEY ?? '',
    chatModel: process.env.OPENAI_CHAT_MODEL ?? 'gpt-4o-mini',
    embeddingModel: process.env.OPENAI_EMBEDDING_MODEL ?? 'text-embedding-3-small',
  },
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY ?? '',
    chatModel: process.env.ANTHROPIC_CHAT_MODEL ?? 'claude-sonnet-5',
  },
  gemini: {
    apiKey: process.env.GOOGLE_API_KEY ?? '',
    chatModel: process.env.GEMINI_CHAT_MODEL ?? 'gemini-2.0-flash',
    embeddingModel: process.env.GEMINI_EMBEDDING_MODEL ?? 'text-embedding-004',
  },
  ollama: {
    baseUrl: process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434',
    chatModel: process.env.OLLAMA_CHAT_MODEL ?? 'llama3.1',
    embeddingModel: process.env.OLLAMA_EMBEDDING_MODEL ?? 'nomic-embed-text',
  },

  rag: {
    chunkSize: parseInt(process.env.CHUNK_SIZE ?? '800', 10),
    chunkOverlap: parseInt(process.env.CHUNK_OVERLAP ?? '120', 10),
    retrievalTopK: parseInt(process.env.RETRIEVAL_TOP_K ?? '4', 10),
    similarityThreshold: parseFloat(process.env.SIMILARITY_THRESHOLD ?? '0.35'),
    conversationHistoryTurns: parseInt(process.env.CONVERSATION_HISTORY_TURNS ?? '6', 10),
    hybridAlpha: parseFloat(process.env.RAG_HYBRID_ALPHA ?? '0.65'),
    contextCharBudget: parseInt(process.env.CONTEXT_CHAR_BUDGET ?? '6000', 10),
  },

  storage: {
    sqliteDbPath: process.env.SQLITE_DB_PATH ?? './data/db/store.sqlite',
    rawUploadDir: process.env.RAW_UPLOAD_DIR ?? './data/raw',
  },
});
