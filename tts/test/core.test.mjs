import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BadRequest,
  Busy,
  Queue,
  TEXT_MAX,
  encodeMp3,
  parseRequest,
} from '../core.mjs';

test('parseRequest keeps a good request, trimmed and rounded', () => {
  assert.deepEqual(
    parseRequest({ text: '  Hi there.  ', voice: 'bf_emma', speed: 0.951 }),
    { text: 'Hi there.', voice: 'bf_emma', speed: 0.95 },
  );
});

test('parseRequest refuses empty or long text, unknown voice, bad speed', () => {
  const ok = { text: 'Hi', voice: 'af_heart', speed: 0.95 };
  for (const bad of [
    { ...ok, text: '   ' },
    { ...ok, text: 'a'.repeat(TEXT_MAX + 1) },
    { ...ok, voice: 'zz_nobody' },
    { ...ok, speed: 0.6 },
    { ...ok, speed: 'fast' },
    null,
  ])
    assert.throws(() => parseRequest(bad), BadRequest);
});

test('Queue runs one job at a time, in order', async () => {
  const q = new Queue(4);
  const log = [];
  const job = (n, ms) => () =>
    new Promise((r) => {
      log.push(`start ${n}`);
      setTimeout(() => {
        log.push(`end ${n}`);
        r(n);
      }, ms);
    });
  const got = await Promise.all([q.run(job(1, 20)), q.run(job(2, 5))]);
  assert.deepEqual(got, [1, 2]);
  assert.deepEqual(log, ['start 1', 'end 1', 'start 2', 'end 2']);
});

test('Queue refuses past its limit, and a failed job does not block it', async () => {
  const q = new Queue(2);
  let release;
  const first = q.run(() => new Promise((r) => (release = r)));
  const second = q.run(() => Promise.reject(new Error('boom')));
  await assert.rejects(q.run(() => 3), Busy);
  release(1);
  assert.equal(await first, 1);
  await assert.rejects(second, /boom/);
  assert.equal(await q.run(() => 4), 4);
});

test('encodeMp3 turns samples into an MP3', async () => {
  const rate = 24000;
  const tone = Float32Array.from({ length: rate }, (_, i) =>
    Math.sin((2 * Math.PI * 440 * i) / rate) * 0.3,
  );
  const mp3 = await encodeMp3(tone, rate);
  // MP3 frame sync (0xFFE…) or an ID3 tag at the start.
  assert.ok(
    mp3.subarray(0, 3).toString() === 'ID3' ||
      (mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0),
  );
  assert.ok(mp3.length > 1000);
});
