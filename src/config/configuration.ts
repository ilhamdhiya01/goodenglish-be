export default () => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  database: {
    url: process.env.DATABASE_URL,
  },
  jwt: {
    secret: process.env.JWT_SECRET,
  },
  session: {
    // How long one device stays signed in after redeeming a token. The JWT,
    // the cookie and the TokenSession row all share this lifetime.
    days: Number(process.env.SESSION_DAYS ?? 30),
    // false only for plain-http local development; the VPS sits behind
    // Cloudflare/nginx on https.
    secureCookie: (process.env.COOKIE_SECURE ?? 'true') === 'true',
  },
  feUrl: process.env.FE_URL,
  // 64 hex chars; encrypts secrets stored in the DB (the Gemini API key).
  encryptionKey: process.env.ENCRYPTION_KEY ?? '',
  ai: {
    // The Gemini key and model are set from Admin › Tanya AI (ai_settings
    // table), not here.
    // Only the default for new tokens; each token keeps its own
    // AccessToken.aiDailyLimit (null = unlimited).
    dailyLimit: Number(process.env.AI_DAILY_LIMIT ?? 30),
    // Local development only: set = every AI feature asks this Ollama
    // server instead of Gemini, and Admin › Tanya AI's key isn't needed.
    ollamaUrl: (process.env.OLLAMA_URL ?? '').replace(/\/+$/, ''),
    ollamaModel: process.env.OLLAMA_MODEL ?? '',
    // Let the local model think first: better answers, several times slower.
    ollamaThink: process.env.OLLAMA_THINK === 'true',
    // Tanya AI: no text from Ollama by then → cancel and ask Gemini.
    ollamaFirstTextMs: Number(process.env.OLLAMA_FIRST_TEXT_MS ?? 25_000),
    // JSON features: Ollama's share of the caller's time limit; Gemini gets
    // what is left, so the total never exceeds the limit.
    ollamaTimeShare: Number(process.env.OLLAMA_TIME_SHARE ?? 0.5),
  },
  stt: {
    // The faster-whisper container (stt/), reached over the Compose network.
    // Empty = the mic in Main peran answers 503 stt_unavailable.
    url: (process.env.STT_URL ?? '').replace(/\/+$/, ''),
    // Recordings per token per minute, across all sessions.
    ratePerMin: Number(process.env.STT_RATE_PER_MIN ?? 12),
    // A 60 s answer on 2 vCPU can take a while; beyond this → 504.
    timeoutMs: Number(process.env.STT_TIMEOUT_MS ?? 45000),
  },
});
