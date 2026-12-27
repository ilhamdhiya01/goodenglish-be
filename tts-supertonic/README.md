# GoodEnglish TTS: Supertonic 3

Replaces the Kokoro service in [tts/](../tts). The backend uses it when
`TTS_ENGINE=supertonic`; the default is still `kokoro`.

Same contract as Kokoro: `POST /speak {"text", "voice", "speed"}` → mono
MP3, 422 `bad_text` / `bad_voice` / `bad_speed`, 503 `busy`,
`GET /health`. Two differences: only the app's two voices, `af_heart` (speaker
1) and `am_michael` (speaker 6), plus `am_fenrir` (speaker 8) for the landing
page, the other five get 422 `bad_voice`; and the
MP3 is 44.1 kHz at 160 kbps instead of 24 kHz at 48 (about 3.3× the size).

What happens to a line, in order (`core.py`):

1. `spoken.py` writes numbers, prices, times and years as words; the model
   misreads digits.
2. The line is cut at full stops and at commas between longer parts, because
   the model often runs through them. Each part is made on its own.
3. The asked speed becomes the Supertonic speed that takes as long as Kokoro.
   Short phrases are slowed down more, since the model rushes them. Single
   words do not get longer at a lower speed.
4. Silence around the speech is cut, leaving 0.06 s before and 0.10 s after
   the line, and the parts are joined with a pause.
5. Every part gets the same loudness, chosen by ear and 6 dB above Kokoro's; a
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

## Switching the voice on the VPS

Done on 2026-12-27: `TTS_ENGINE=supertonic` in `~/goodenglish/goodenglish-be`,
which has only `.env` and a hand-copied `docker-compose.yml` (the ones before the
switch end in `.bak-20261227`). Kokoro (`tts`) still runs there as the way back.

Measured there, 1 CPU: one sentence 1-4 s, two 3-5 s, three about 6.5 s, up to
410 MB. More CPUs did not help (2 threads: 3-9 s; other projects share the VPS).
The app waits 6 s, so the frontend that asks for an AI reply sentence by sentence
has to be live before this voice is.

To go back: set `TTS_ENGINE=kokoro` and run `docker compose up -d --no-deps app`.
Kokoro's audio is kept apart, so nothing has to be made twice.

The app makes the day's Bacaan and Menyimak audio by itself, at start and every
hour (about 670 lines, 35-40 minutes); a new line asked for meanwhile takes about
3 s longer. `prepare-tts.js` does the whole week (about 4,700 lines, 4 hours) and is
only worth it early in the week.

After a few good days Kokoro leaves the VPS: take the `tts` service and the
`tts_models` volume out of the VPS's `docker-compose.yml` (a stopped service comes
back with the next deploy), run `docker compose up -d --remove-orphans`, then
remove the image and the volume. From then on going back needs them again.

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
