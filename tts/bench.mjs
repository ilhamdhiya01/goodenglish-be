// Seconds to make a second of speech, on this machine's CPU:
//   node bench.mjs            (inside the container: docker compose exec tts node bench.mjs)
import { env } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';
import { encodeMp3 } from './core.mjs';

const SENTENCES = [
  'Hello! I usually take the bus to the office.',
  'Could you tell me where the nearest pharmacy is?',
  'She has been working here for almost three years.',
  'We want to see the new film this weekend.',
  'If it rains tomorrow, we will stay at home and watch a movie.',
  'apple',
  'The meeting was moved to Thursday because the manager was sick.',
  'How much does a ticket to Bandung cost?',
  'I would rather walk than wait for the next train.',
  'Please turn off the lights before you leave the room.',
];

if (process.env.TTS_MODELS_DIR) env.cacheDir = process.env.TTS_MODELS_DIR;

let t = Date.now();
const tts = await KokoroTTS.from_pretrained(
  'onnx-community/Kokoro-82M-v1.0-ONNX',
  { dtype: process.env.TTS_DTYPE || 'fp32', device: 'cpu' },
);
console.log(`load ${((Date.now() - t) / 1000).toFixed(1)}s`);
let made = 0;
let heard = 0;
for (const s of SENTENCES) {
  t = Date.now();
  const a = await tts.generate(s, { voice: 'af_heart', speed: 0.95 });
  const mp3 = await encodeMp3(a.audio, a.sampling_rate);
  const took = (Date.now() - t) / 1000;
  const len = a.audio.length / a.sampling_rate;
  made += took;
  heard += len;
  console.log(
    `${took.toFixed(2)}s for ${len.toFixed(2)}s (${(mp3.length / 1024).toFixed(1)} KB)  ${s}`,
  );
}
console.log(
  `total: ${made.toFixed(1)}s to make ${heard.toFixed(1)}s of speech = ${(made / heard).toFixed(2)}× real time`,
);
console.log(`rss ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`);
