// GoodEnglish TTS: Kokoro (the same model and library as the app's
// on-device voice) behind a tiny HTTP server. Internal only: just the
// backend calls it. POST /speak {text, voice, speed} → audio/mpeg.
import { createServer } from 'node:http';
import { env } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';
import { BadRequest, Busy, Queue, encodeMp3, parseRequest } from './core.mjs';

// Default is inside node_modules: not writable here, and lost on rebuild.
if (process.env.TTS_MODELS_DIR) env.cacheDir = process.env.TTS_MODELS_DIR;

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
// fp32: on the VPS Xeon it is ~1.5× faster than the 8-bit model (measured
// with bench.mjs) and is the model the app runs on WebGPU; needs ~1 GB RAM.
const DTYPE = process.env.TTS_DTYPE || 'fp32';
const PORT = Number(process.env.PORT || 8000);
const QUEUE_MAX = Number(process.env.TTS_QUEUE_MAX || 4);
const BODY_MAX = 4096;

const queue = new Queue(QUEUE_MAX);
let tts = null;
const t0 = Date.now();
KokoroTTS.from_pretrained(MODEL, { dtype: DTYPE, device: 'cpu' }).then(
  (t) => {
    tts = t;
    console.log(
      `model (${DTYPE}) ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`,
    );
  },
  (err) => {
    console.error('model failed to load:', err);
    process.exit(1);
  },
);

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (d) => {
      size += d.length;
      if (size > BODY_MAX) reject(new BadRequest('too_large'));
      else parts.push(d);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(parts).toString() || '{}'));
      } catch {
        reject(new BadRequest('bad_json'));
      }
    });
    req.on('error', reject);
  });

createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health')
    return send(res, tts ? 200 : 503, { ok: !!tts });
  if (req.method !== 'POST' || req.url !== '/speak')
    return send(res, 404, { detail: { code: 'not_found' } });
  try {
    const { text, voice, speed } = parseRequest(await readBody(req));
    if (!tts) throw new Busy('not_ready');
    const mp3 = await queue.run(async () => {
      const audio = await tts.generate(text, { voice, speed });
      return encodeMp3(audio.audio, audio.sampling_rate);
    });
    send(res, 200, mp3, 'audio/mpeg');
  } catch (err) {
    if (err instanceof BadRequest)
      return send(res, 422, { detail: { code: err.message } });
    if (err instanceof Busy)
      return send(res, 503, { detail: { code: err.message } });
    console.error('speak failed:', err);
    send(res, 500, { detail: { code: 'failed' } });
  }
}).listen(PORT, () => console.log(`listening on ${PORT}`));
