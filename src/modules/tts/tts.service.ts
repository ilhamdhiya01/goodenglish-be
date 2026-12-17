import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import {
  mkdir,
  readdir,
  rename,
  stat,
  unlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { startHourly } from '../../common/daily-content';
import { SttRateLimiter } from '../stt/stt.service';

// Same voices the app offers (goodenglish-fe lib/tts/kokoro.types.ts) and
// the tts service accepts (tts/core.mjs).
export const TTS_VOICES = [
  'af_heart',
  'af_bella',
  'af_nicole',
  'am_michael',
  'am_fenrir',
  'am_puck',
  'bf_emma',
  'bm_george',
] as const;
export const TTS_TEXT_MAX = 500;
export const TTS_SPEED_MIN = 0.8;
export const TTS_SPEED_MAX = 1.3;
/** Audio nobody asked for in this long is deleted (made again if needed). */
const KEEP_MS = 30 * 24 * 60 * 60_000;

const unavailable = () =>
  new HttpException(
    { field: '', message: 'tts_unavailable' },
    HttpStatus.SERVICE_UNAVAILABLE,
  );

// Kokoro audio made by the tts container (tts/) once per text, voice and
// speed, kept as an MP3 file and shared by every learner. When the
// container is missing, busy or failing the app falls back to its
// on-device voice, so every failure here is a plain 503.
@Injectable()
export class TtsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TtsService.name);
  private readonly url: string;
  private readonly dir: string;
  private readonly timeoutMs: number;
  readonly limiter: SttRateLimiter;
  // Requests for audio being made right now: a second one waits for it.
  private readonly making = new Map<string, Promise<string>>();
  private timer?: NodeJS.Timeout;

  constructor(config: ConfigService) {
    this.url = config.get<string>('tts.url') ?? '';
    this.dir = config.get<string>('tts.dir') ?? '';
    this.timeoutMs = config.get<number>('tts.timeoutMs') ?? 30000;
    this.limiter = new SttRateLimiter(
      config.get<number>('tts.ratePerMin') ?? 120,
    );
  }

  onApplicationBootstrap(): void {
    if (this.url && this.dir)
      this.timer = startHourly(() => this.deleteOld(), this.logger);
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** 429 when this token asked for too much audio in the last minute. */
  assertRate(tokenId: string): void {
    if (!this.limiter.take(tokenId)) {
      throw new HttpException(
        { field: '', message: 'tts_rate_limited' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** Path of the MP3 for this text, made first when it isn't there yet. */
  async audio(text: string, voice: string, speed: number): Promise<string> {
    if (!this.url || !this.dir) throw unavailable();
    const s = Math.round(speed * 100) / 100;
    const key = createHash('sha256')
      .update(`${voice}|${s}|${text}`)
      .digest('hex');
    const file = join(this.dir, `${key}.mp3`);
    try {
      // Used now: kept another KEEP_MS.
      const now = new Date();
      await utimes(file, now, now);
      return file;
    } catch {
      /* not made yet */
    }
    const busy = this.making.get(key);
    if (busy) return busy;
    const p = this.make(text, voice, s, file).finally(() =>
      this.making.delete(key),
    );
    this.making.set(key, p);
    return p;
  }

  private async make(
    text: string,
    voice: string,
    speed: number,
    file: string,
  ): Promise<string> {
    let res: Response;
    try {
      res = await fetch(`${this.url}/speak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice, speed }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      this.logger.warn(
        `tts request failed: ${err instanceof Error ? err.name : String(err)}`,
      );
      throw unavailable();
    }
    if (!res.ok) {
      this.logger.warn(`tts answered ${res.status}`);
      throw unavailable();
    }
    const mp3 = Buffer.from(await res.arrayBuffer());
    // Written whole, then renamed: a reader never gets half a file.
    await mkdir(this.dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, mp3);
    await rename(tmp, file);
    return file;
  }

  /** Deletes audio nobody asked for in KEEP_MS. */
  async deleteOld(now = Date.now()): Promise<void> {
    const names = await readdir(this.dir).catch(() => [] as string[]);
    let n = 0;
    for (const name of names) {
      const f = join(this.dir, name);
      const { mtimeMs } = await stat(f).catch(() => ({ mtimeMs: now }));
      if (now - mtimeMs > KEEP_MS) {
        await unlink(f).catch(() => {});
        n++;
      }
    }
    if (n) this.logger.log(`Audio lama dihapus: ${n}`);
  }
}
