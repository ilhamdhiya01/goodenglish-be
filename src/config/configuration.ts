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
  // "Masuk dengan Google" (OAuth client of type Web). Off unless all three
  // are set. The redirect URI ends in /api/v1/auth/google/callback.
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? '',
  },
  // "Pengingat belajar" (web push). Off unless both keys are set.
  push: {
    publicKey: process.env.VAPID_PRIVATE_KEY
      ? (process.env.VAPID_PUBLIC_KEY ?? '')
      : '',
    privateKey: process.env.VAPID_PRIVATE_KEY ?? '',
  },
  // 64 hex chars; encrypts secrets stored in the DB (the Gemini API key).
  encryptionKey: process.env.ENCRYPTION_KEY ?? '',
  ai: {
    // The Gemini key and model are set from Admin › Tanya AI (ai_settings
    // table), not here.
    // Only the default for new tokens; each token keeps its own
    // AccessToken.aiDailyLimit (null = unlimited).
    dailyLimit: Number(process.env.AI_DAILY_LIMIT ?? 30),
    // Set = this Ollama server answers when Gemini fails (or alone, when no
    // Gemini key is saved in Admin › Tanya AI).
    ollamaUrl: (process.env.OLLAMA_URL ?? '').replace(/\/+$/, ''),
    ollamaModel: process.env.OLLAMA_MODEL ?? '',
    // Let the local model think first: better answers, several times slower.
    ollamaThink: process.env.OLLAMA_THINK === 'true',
    // Tanya AI: no text from a model by then → cancel and ask the other.
    ollamaFirstTextMs: Number(process.env.OLLAMA_FIRST_TEXT_MS ?? 25_000),
    // JSON features: share of the caller's time limit kept for the second
    // model, so the total never exceeds the limit.
    ollamaTimeShare: Number(process.env.OLLAMA_TIME_SHARE ?? 0.25),
  },
  stt: {
    // The faster-whisper container (stt/), reached over the Compose network.
    // Empty = the mic in Main peran answers 503 stt_unavailable.
    url: (process.env.STT_URL ?? '').replace(/\/+$/, ''),
    // A second one with a smaller model, for the learner's words in Ngobrol
    // Live while they still speak. Empty = the one above does both.
    fastUrl: (process.env.STT_FAST_URL ?? '').replace(/\/+$/, ''),
    // Recordings per token per minute, across all sessions.
    ratePerMin: Number(process.env.STT_RATE_PER_MIN ?? 12),
    // A 60 s answer on 2 vCPU can take a while; beyond this → 504.
    timeoutMs: Number(process.env.STT_TIMEOUT_MS ?? 45000),
  },
  tts: {
    // The voice container (tts/ or tts-supertonic/), reached over the Compose
    // network. Empty = /tts answers 503 and the app uses its fallback voice.
    url: (
      (process.env.TTS_ENGINE === 'supertonic'
        ? process.env.TTS_SUPERTONIC_URL
        : process.env.TTS_URL) ?? ''
    ).replace(/\/+$/, ''),
    // Part of an audio file's name, and sent to the app, which keeps audio
    // under it, so two voices never mix. Raise r2 when tts-supertonic/ starts
    // to sound different (speaker, speed, number rules, trimming, loudness or
    // MP3 settings).
    version:
      process.env.TTS_ENGINE === 'supertonic' ? 'supertonic3-r2' : 'kokoro',
    // Where made audio is kept (a volume in production).
    dir: process.env.TTS_DIR ?? '',
    // speakAll asks line after line, so the cap is generous.
    ratePerMin: Number(process.env.TTS_RATE_PER_MIN ?? 120),
    // Beyond this the app stops waiting and uses its own voice.
    timeoutMs: Number(process.env.TTS_TIMEOUT_MS ?? 30000),
  },
});
