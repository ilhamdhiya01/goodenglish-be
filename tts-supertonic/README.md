# GoodEnglish TTS: Supertonic 3 (being tried)

A possible replacement for the Kokoro service in [tts/](../tts). Not used by
the backend and not in `docker-compose.yml` yet.

Same contract as Kokoro: `POST /speak {"text", "voice", "speed"}` → MP3 (mono,
24 kHz, 48 kbps), 422 `bad_text` / `bad_voice` / `bad_speed`, 503 `busy`,
`GET /health`. One difference: only the app's two voices, `af_heart` (speaker
1) and `am_michael` (speaker 6); the other six get 422 `bad_voice`.

What happens to a line, in order (`core.py`):

1. `spoken.py` writes numbers, prices, times and years as words; the model
   misreads digits.
2. The asked speed becomes the Supertonic speed that takes as long as Kokoro.
   Full sentences match within about 15%. Single words do not get longer at a
   lower speed.
3. Silence around the speech is cut, leaving 0.06 s before and 0.10 s after.
4. Every line gets Kokoro's average loudness, less if it would clip.
5. 44.1 kHz becomes 24 kHz MP3.

The same text never sounds exactly the same twice, so a line that was
approved by ear has to be kept as a file.

## Run

The model (128 MB) is downloaded while the image is built and checked against
its sha256; a running container downloads nothing.

```bash
docker build -t goodenglish-tts-supertonic:local .
docker run -d --name goodenglish-tts-supertonic -p 127.0.0.1:8201:8000 \
  --cpus 1 --memory 1g goodenglish-tts-supertonic:local
```

`TTS_QUEUE_MAX` (4): lines that may wait. `TTS_THREADS` (1): CPU threads.

## Test

```bash
docker run --rm -u 0 -v "$PWD":/a -w /a goodenglish-tts-supertonic:local \
  sh -c 'pip install -q -r requirements-dev.txt && python -m pytest -q -p no:cacheprovider tests'
```
