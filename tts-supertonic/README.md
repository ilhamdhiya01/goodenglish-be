# GoodEnglish TTS: Supertonic 3 (being tried)

A possible replacement for the Kokoro service in [tts/](../tts). Not used by
the backend, and only in the local `docker-compose.override.yml`.

Same contract as Kokoro: `POST /speak {"text", "voice", "speed"}` → mono
MP3, 422 `bad_text` / `bad_voice` / `bad_speed`, 503 `busy`,
`GET /health`. Two differences: only the app's two voices, `af_heart` (speaker
1) and `am_michael` (speaker 6), plus `am_fenrir` (speaker 8) for the landing
page, the other five get 422 `bad_voice`; and the
MP3 is 44.1 kHz at 160 kbps instead of 24 kHz at 48 (about 3.3× the size).

What happens to a line, in order (`core.py`):

1. `spoken.py` writes numbers, prices, times and years as words; the model
   misreads digits.
2. The asked speed becomes the Supertonic speed that takes as long as Kokoro.
   Full sentences match within about 15%. Single words do not get longer at a
   lower speed.
3. Silence around the speech is cut, leaving 0.06 s before and 0.10 s after.
4. Every line gets the same loudness, chosen by ear and 6 dB above Kokoro's; a
   limiter holds the peaks down.

The same text never sounds exactly the same twice, so a line that was
approved by ear has to be kept as a file.

## Run

The model (128 MB) is downloaded while the image is built and checked against
its sha256; a running container downloads nothing.

```bash
docker compose up -d --build tts-supertonic   # http://127.0.0.1:8201
```

If sherpa-onnx's download is gone, build from another copy of the same file:
`--build-arg MODEL_URL=https://…`.

The backend uses it with `TTS_ENGINE=supertonic` and `TTS_SUPERTONIC_URL`.

`TTS_QUEUE_MAX` (4): lines that may wait. `TTS_THREADS` (1): CPU threads.

## Test

```bash
docker run --rm -u 0 -v "$PWD":/a -w /a goodenglish-tts-supertonic:local \
  sh -c 'pip install -q -r requirements-dev.txt && python -m pytest -q -p no:cacheprovider tests'
```

`tests/test_contract.py` runs against a live service, this one or Kokoro; see
the top of that file.

## Model license

The model is under the BigScience Open RAIL-M License ([LICENSE-MODEL](LICENSE-MODEL)),
not MIT. Our image is public, so the license and [NOTICE-MODEL](NOTICE-MODEL) are inside
it. The app has to say clearly that the voice is machine generated.
