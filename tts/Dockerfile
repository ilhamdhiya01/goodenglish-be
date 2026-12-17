# GoodEnglish TTS: Kokoro (kokoro-js, same as the app's on-device voice) on
# CPU behind a small HTTP server. The model is downloaded on first start
# into the /models volume and loaded once per container start.
FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    TTS_MODELS_DIR=/models

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

RUN mkdir -p /models && chown node:node /models
COPY core.mjs app.mjs bench.mjs ./

USER node
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=180s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:8000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "app.mjs"]
