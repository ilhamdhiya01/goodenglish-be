# GoodEnglish TTS

Kokoro voice for every speaker button, made on the server once per text,
voice and speed and shared by all learners. Same library (`kokoro-js` 1.2.1)
and model (`Kokoro-82M-v1.0-ONNX`) as the app once ran on the device.
Speaks unless `TTS_ENGINE=supertonic` (see `tts-supertonic/`); kept for going
back and for making the practice tests' MP3s. Full precision
(`TTS_DTYPE=fp32`): on the VPS it is faster than the 8-bit one.

```
App speaker button
  → GET /api/v1/tts?text=&voice=&speed=       (NestJS: login, rate limit,
                                                file kept in TTS_DIR)
  → POST http://tts:8000/speak                 (this service, internal only,
     {"text", "voice", "speed"}                  only when the file isn't there)
  ← audio/mpeg (MP3, mono, 48 kbps)
```

If this service is missing, busy or failing, the backend answers 503 and the
app speaks with its on-device voice as before.

## Run

Production runs it from `docker-compose.yml` as the `tts` service: no public
port, two CPUs, 1.5 GB. On first start the model (~325 MB) is downloaded into the
`tts_models` volume and loaded once.

```bash
docker compose up -d tts
docker compose logs -f tts             # "model ready in …s"
docker compose exec tts node bench.mjs # seconds to make a second of speech
```

Local development (`pnpm start:dev` on the host):
`docker compose up -d --build tts` publishes it on `127.0.0.1:8200`; put
`TTS_URL=http://127.0.0.1:8200` and `TTS_DIR=./.tts-audio` in the backend
`.env`. Without Docker: `cd tts && npm ci && PORT=8200 node app.mjs`
(needs `ffmpeg`).

## Deploying to the VPS (first time)

The VPS has no git checkout, only the copied `docker-compose.yml`:

1. Merge; CI builds `ghcr.io/<owner>/goodenglish-tts` and the new app image.
2. Copy the new `docker-compose.yml` to `~/goodenglish/goodenglish-be/`
   (it adds the `tts` service, the `tts_models` and `tts_audio` volumes, and
   `TTS_URL`/`TTS_DIR` plus the `tts_audio` mount for `app`).
3. `docker compose pull && docker compose up -d`. Until the model has loaded,
   `/tts` answers 503 and the app uses its own voice.
4. Measure: `docker compose exec tts node bench.mjs`. Measured on the VPS
   (seconds to make a second of speech): fp32 1.19× on 1 CPU, 1.02× on 2;
   q8 1.74× and 1.18×.

## API

`POST /speak` (JSON) `{ "text": "…", "voice": "af_heart", "speed": 0.95 }`

- `text`: 1–500 characters; `voice`: one of the 8 voices the app offers;
  `speed`: 0.8–1.3 (slower paces are made at 0.8 and stretched by the app).
- 200 `audio/mpeg`; 422 `{"detail":{"code":"bad_text"|"bad_voice"|"bad_speed"}}`;
  503 `busy` (more than `TTS_QUEUE_MAX` waiting) or `not_ready` (model loading).

`GET /health` → `{"ok": true}` once the model is loaded.

## Test

```bash
npm ci && npm test   # no model needed, only ffmpeg
```
