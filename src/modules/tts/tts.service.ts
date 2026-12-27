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
import { startHourly, thisWeek } from '../../common/daily-content';
import { PrismaService } from '../../common/prisma/prisma.service';
import { jakartaDay } from '../ai/ai-quota.service';
import { SttRateLimiter } from '../stt/stt.service';

// Same voices the app offers (goodenglish-fe lib/tts/voices.ts) and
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

// The app's only two voices (goodenglish-fe lib/tts/voices.ts
// VOICE_F / VOICE_M): made ahead for today's Bacaan and Menyimak.
const DEFAULT_VOICE = 'af_heart';
// Men in dialogs.
const CONTRAST_VOICE = 'am_michael';
const DEFAULT_SPEED = 0.95;

/** Sentences of a paragraph, as the app splits them for reading aloud
 * (goodenglish-fe lib/helpers/reading.helper.ts splitSentences). */
export const splitSentences = (p: string): string[] =>
  (p.match(/[^.!?]+(?:[.!?]+["”’)]*|$)/g) ?? ([] as string[]))
    .map((s) => s.trim())
    .filter(Boolean);

type Line = { speaker?: string; text?: string };
type Speakers = Record<string, { gender?: string } | undefined> | null;

/** The voice the app gives a Menyimak line for the default voice
 * (goodenglish-fe speakerOf): a speaker of the default voice's gender
 * keeps it, the other gender gets the contrast voice; items without
 * speakers read A in the default voice and B in the other one. */
export const lineVoice = (speaker: string, speakers: Speakers): string => {
  const s = speakers?.[speaker];
  if (s) return s.gender === 'f' ? DEFAULT_VOICE : CONTRAST_VOICE;
  return speaker === 'B' ? CONTRAST_VOICE : DEFAULT_VOICE;
};

const unavailable = () =>
  new HttpException(
    { field: '', message: 'tts_unavailable' },
    HttpStatus.SERVICE_UNAVAILABLE,
  );

// Audio made by the voice container (tts/ or tts-supertonic/, see TTS_ENGINE)
// once per text, voice and speed, kept as an MP3 file and shared by every
// learner. When the container is missing, busy or failing the app reads with
// the browser's voice, so every failure here is a plain 503.
@Injectable()
export class TtsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TtsService.name);
  /** The voice speaking now (SessionDto.ttsVersion). */
  readonly version: string;
  private readonly url: string;
  private readonly dir: string;
  private readonly timeoutMs: number;
  readonly limiter: SttRateLimiter;
  // Requests for audio being made right now: a second one waits for it.
  private readonly making = new Map<string, Promise<string>>();
  private timer?: NodeJS.Timeout;

  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.version = config.get<string>('tts.version') ?? 'kokoro';
    this.url = config.get<string>('tts.url') ?? '';
    this.dir = config.get<string>('tts.dir') ?? '';
    this.timeoutMs = config.get<number>('tts.timeoutMs') ?? 30000;
    this.limiter = new SttRateLimiter(
      config.get<number>('tts.ratePerMin') ?? 120,
    );
  }

  onApplicationBootstrap(): void {
    if (this.url && this.dir)
      this.timer = startHourly(async () => {
        await this.deleteOld();
        await this.prepareToday();
      }, this.logger);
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
    const file = this.fileOf(text, voice, s);
    try {
      // Used now: kept another KEEP_MS.
      const now = new Date();
      await utimes(file, now, now);
      return file;
    } catch {
      /* not made yet */
    }
    const busy = this.making.get(file);
    if (busy) return busy;
    const p = this.make(text, voice, s, file).finally(() =>
      this.making.delete(file),
    );
    this.making.set(file, p);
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

  /** What the published Bacaan and Menyimak of today (or of the days asked
   * for) play at Normal and Pelan: [text, voice, speed], each once, the
   * newest day first. */
  async todaysLines(
    day: Date | { gte: Date } = jakartaDay(),
  ): Promise<[string, string, number][]> {
    const [items, texts] = await Promise.all([
      this.prisma.listeningItem.findMany({
        where: { day, status: 'PUBLISHED' },
        select: { lines: true, speakers: true },
        orderBy: { day: 'desc' },
      }),
      this.prisma.readingText.findMany({
        where: { day, status: 'PUBLISHED' },
        select: { paragraphs: true },
        orderBy: { day: 'desc' },
      }),
    ]);
    const out = new Map<string, [string, string, number]>();
    const add = (text: string, voice: string, speed: number) => {
      const t = text.trim();
      if (t && t.length <= TTS_TEXT_MAX)
        out.set(`${voice}|${speed}|${t}`, [t, voice, speed]);
    };
    for (const item of items)
      for (const l of (item.lines ?? []) as Line[]) {
        if (!l.text) continue;
        const voice = lineVoice(l.speaker ?? 'A', item.speakers as Speakers);
        add(l.text, voice, DEFAULT_SPEED);
        // "Lebih pelan": made at the slowest clean pace, stretched by the app.
        add(l.text, voice, TTS_SPEED_MIN);
      }
    for (const t of texts)
      for (const p of (t.paragraphs ?? []) as { en?: string }[])
        for (const s of splitSentences(p.en ?? '')) {
          add(s, DEFAULT_VOICE, DEFAULT_SPEED);
          // Kecepatan "Pelan" (0.6) is asked at the slowest clean pace.
          add(s, DEFAULT_VOICE, TTS_SPEED_MIN);
        }
    return [...out.values()];
  }

  /** Makes today's default audio that isn't there yet, one line at a
   * time. Stops at the first failure (the service is down or busy) and
   * tries again next hour; already made lines are skipped, so content
   * edited by an admin is picked up too. */
  async prepareToday(): Promise<void> {
    let made = 0;
    for (const [text, voice, speed] of await this.todaysLines()) {
      try {
        if (await this.has(text, voice, speed)) continue;
        await this.audio(text, voice, speed);
        made++;
      } catch {
        this.logger.warn(
          `Audio hari ini berhenti setelah ${made} baris; dicoba lagi jam berikutnya`,
        );
        return;
      }
    }
    if (made) this.logger.log(`Audio hari ini dibuat: ${made} baris`);
  }

  /** Makes the audio of everything learners can open this week, for before a
   * change of voice (scripts/prepare-tts.ts). One line at a time, so a
   * learner's line waits for at most one of these; lines already made are
   * skipped, so it can be stopped and run again. Throws when the voice
   * service fails. */
  async prepareWeek(
    report: (done: number, total: number, made: number) => void,
  ): Promise<void> {
    const lines = await this.todaysLines(thisWeek().day);
    let made = 0;
    for (const [i, [text, voice, speed]] of lines.entries()) {
      if (!(await this.has(text, voice, speed))) {
        await this.audio(text, voice, speed);
        made++;
      }
      report(i + 1, lines.length, made);
    }
  }

  private fileOf(text: string, voice: string, speed: number): string {
    const s = Math.round(speed * 100) / 100;
    const line = `${voice}|${s}|${text}`;
    // Kokoro's names stay as they were: its files are there for going back.
    const key = createHash('sha256')
      .update(this.version === 'kokoro' ? line : `${this.version}|${line}`)
      .digest('hex');
    return join(this.dir, `${key}.mp3`);
  }

  private has(text: string, voice: string, speed: number): Promise<boolean> {
    return stat(this.fileOf(text, voice, speed)).then(
      () => true,
      () => false,
    );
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
