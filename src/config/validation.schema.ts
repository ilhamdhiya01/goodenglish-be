import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  // Console transport threshold (CommonModule). 'info' emits PrismaService's
  // per-query log; 'warn' silences it — what the one-shot CLI script uses so
  // its output stays readable.
  LOG_LEVEL: Joi.string()
    .valid('error', 'warn', 'info', 'debug', 'verbose')
    .default('info'),
  PORT: Joi.number().default(3001),
  DATABASE_URL: Joi.string().required(),
  JWT_SECRET: Joi.string().min(32).required(),
  SESSION_DAYS: Joi.number().integer().min(1).max(365).default(30),
  COOKIE_SECURE: Joi.string().valid('true', 'false').default('true'),
  // Only used for CORS in local development, where the FE dev server runs on
  // a different port. In production FE and BE share one origin behind nginx.
  FE_URL: Joi.string().uri().required(),
  // `openssl rand -hex 32`. Encrypts the Gemini API key saved from Admin ›
  // Tanya AI. Optional: without it the app runs, but no key can be saved.
  ENCRYPTION_KEY: Joi.string().hex().length(64).allow('').default(''),
  // Default questions/day for new tokens; set per token in the admin form.
  AI_DAILY_LIMIT: Joi.number().integer().min(0).default(30),
  // Speech-to-text service for the Main peran mic (stt/ container), e.g.
  // http://stt:8000. Optional: without it only typing works.
  STT_URL: Joi.string().uri().allow('').default(''),
  // A second one with STT_MODEL=base: the first text in Ngobrol Live.
  STT_FAST_URL: Joi.string().uri().allow('').default(''),
  // An Ollama model that answers when Gemini fails, or alone without a
  // Gemini key, e.g. http://127.0.0.1:11434.
  OLLAMA_URL: Joi.string().uri().allow('').default(''),
  OLLAMA_MODEL: Joi.string().allow('').default(''),
  OLLAMA_THINK: Joi.string().valid('true', 'false').default('false'),
  OLLAMA_FIRST_TEXT_MS: Joi.number().integer().min(1000).default(25000),
  OLLAMA_TIME_SHARE: Joi.number().min(0.1).max(0.9).default(0.25),
  STT_RATE_PER_MIN: Joi.number().integer().min(1).default(12),
  STT_TIMEOUT_MS: Joi.number().integer().min(1000).default(45000),
  // Kokoro voice service (tts/ container), e.g. http://tts:8000, and the
  // folder its audio is kept in. Optional: without them the app speaks with
  // its fallback voice only.
  TTS_URL: Joi.string().uri().allow('').default(''),
  // Which voice speaks: Kokoro (TTS_URL) or Supertonic (TTS_SUPERTONIC_URL).
  TTS_ENGINE: Joi.string().valid('kokoro', 'supertonic').default('kokoro'),
  TTS_SUPERTONIC_URL: Joi.string().uri().allow('').default(''),
  GOOGLE_CLIENT_ID: Joi.string().allow('').default(''),
  GOOGLE_CLIENT_SECRET: Joi.string().allow('').default(''),
  GOOGLE_REDIRECT_URI: Joi.string().uri().allow('').default(''),
  // "Pengingat belajar": `npx web-push generate-vapid-keys`. Optional:
  // without both, the app doesn't offer it.
  VAPID_PUBLIC_KEY: Joi.string().allow('').default(''),
  VAPID_PRIVATE_KEY: Joi.string().allow('').default(''),
  TTS_DIR: Joi.string().allow('').default(''),
  TTS_RATE_PER_MIN: Joi.number().integer().min(1).default(120),
  TTS_TIMEOUT_MS: Joi.number().integer().min(1000).default(30000),
});
