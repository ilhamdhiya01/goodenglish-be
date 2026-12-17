// Pure parts of the TTS service (app.mjs): checking a request, the queue
// and the MP3 encoder. Kept apart so the tests need no model.
import { spawn } from 'node:child_process';

// Same voices the app offers (goodenglish-fe lib/tts/kokoro.types.ts).
export const VOICES = [
  'af_heart',
  'af_bella',
  'af_nicole',
  'am_michael',
  'am_fenrir',
  'am_puck',
  'bf_emma',
  'bm_george',
];
export const TEXT_MAX = 500;
// Below 0.8 Kokoro mumbles before the first word; slower lines are made at
// 0.8 and stretched by the app.
export const SPEED_MIN = 0.8;
export const SPEED_MAX = 1.3;

export class BadRequest extends Error {}
export class Busy extends Error {}

/** { text, voice, speed } from a request body, or throws BadRequest. */
export const parseRequest = (body) => {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > TEXT_MAX) throw new BadRequest('bad_text');
  if (!VOICES.includes(body.voice)) throw new BadRequest('bad_voice');
  const speed = Number(body.speed);
  if (!(speed >= SPEED_MIN && speed <= SPEED_MAX))
    throw new BadRequest('bad_speed');
  return { text, voice: body.voice, speed: Math.round(speed * 100) / 100 };
};

/** Runs jobs one at a time; more than `max` waiting → Busy (the model is
 * CPU-bound, a longer queue only makes everyone wait). */
export class Queue {
  constructor(max) {
    this.max = max;
    this.tail = Promise.resolve();
    this.waiting = 0;
  }

  run(job) {
    if (this.waiting >= this.max) return Promise.reject(new Busy('busy'));
    this.waiting++;
    const p = this.tail.then(() => {
      this.waiting--;
      return job();
    });
    this.tail = p.catch(() => {});
    return p;
  }
}

/** Mono float samples → MP3 bytes, through ffmpeg. */
export const encodeMp3 = (samples, rate, bitrate = '48k') =>
  new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', [
      '-loglevel', 'error',
      '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', 'pipe:0',
      '-b:a', bitrate, '-f', 'mp3', 'pipe:1',
    ]);
    const out = [];
    let err = '';
    ff.stdout.on('data', (d) => out.push(d));
    ff.stderr.on('data', (d) => (err += d));
    ff.on('error', reject);
    ff.on('close', (code) =>
      code === 0
        ? resolve(Buffer.concat(out))
        : reject(new Error(`ffmpeg ${code}: ${err.trim()}`)),
    );
    ff.stdin.end(
      Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength),
    );
  });
