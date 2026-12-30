import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { type LiveConnectConfig, Modality, ThinkingLevel } from '@google/genai';
import { thisWeekStart } from '../../common/daily-content';
import { assertLevelOpen } from '../../common/levels/effective-levels';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { LevelWire } from '../../common/token/access-enums';
import type { AccessContext } from '../../common/types/access-context';
import { type NgobrolSession, Prisma } from '../../generated/prisma/client';
import { Menu } from '../../generated/prisma/enums';
import { jakartaDay } from '../ai/ai-quota.service';
import { AiSettingsService } from '../ai/ai-settings.service';
import { createGemini } from '../ai/gemini.client';
import { transcriptText } from '../roleplay/roleplay.prompts';
import {
  SttRateLimiter,
  SttService,
  type UploadedAudio,
} from '../stt/stt.service';
import {
  HelpNgobrolDto,
  type NgobrolCorrection,
  NgobrolHelpDto,
  type NgobrolLineDto,
  type NgobrolNotes,
  NgobrolNotesDto,
  NgobrolPassDto,
  NgobrolPauseDto,
  NgobrolTalkDto,
  NgobrolTextDto,
  type NgobrolTopic,
  NgobrolTimeDto,
  NgobrolUsageDto,
  RemovedNgobrolDto,
  ResumeNgobrolDto,
  StartNgobrolDto,
  TalkNgobrolDto,
  type WaitSeconds,
} from './dto/ngobrol.dto';
import {
  HELP_SCHEMA,
  helpInstruction,
  ngobrolInstruction,
  parseHelp,
} from './ngobrol.prompt';
import {
  NOTES_SCHEMA,
  notesInstruction,
  parseNotes,
  withoutStumbles,
} from './ngobrol.notes';

export const NGOBROL_MODEL = 'gemini-4-live';
/** Writes the learner's words while they speak, on a connection of its own. */
export const WORDS_MODEL = 'gemini-transcribe-live-1';
/** Without these it takes unclear words for Vietnamese or Korean. */
const LANGUAGES = ['en-US', 'id-ID'];
const VOICE = 'Aoede';
/** Longest talk, pauses not included. */
export const MAX_SEC = 5 * 60;
/** A talk uses the weekly quota once it lasted this long. */
export const QUOTA_SEC = 30;
/** Starts per week allowed, as a multiple of the weekly quota. */
export const STARTS_FACTOR = 3;
/** A paused talk can be picked up again this long. */
export const PAUSE_MAX_MS = 10 * 60_000;
// shortcut: a pass can't be taken back, so a tampered client that pauses at
// once can keep talking on the old pass; this cap and STARTS_FACTOR bound it.
// Route the voice through our server if that is ever abused.
export const MAX_CONNECTS = 6;
// One more for every this many seconds talked: "Bantu aku" pauses too, and a
// learner who needs it at every question must not run out.
export const SEC_PER_CONNECT = 15;
/** Time given back per talk when the connection dropped. The browser says how
 * long it was, so it is capped. */
export const LOST_MAX_SEC = 60;
// The pass must be used within this time, and outlives the talk by GRACE_MS
// so the learner can finish and the AI can say goodbye.
const CONNECT_MS = 60_000;
const GRACE_MS = 30_000;
const PASS_TIMEOUT_MS = 10_000;
/** Every turn gets a connection of its own: on a shared one, words from earlier
 * turns were written again. */
const WORDS_CONNECTS = 60;
/** The talk can do without this one, so it must not hold up the start. */
const WORDS_PASS_TIMEOUT_MS = 4_000;
/** Recordings per token per minute: one per short pause and one per turn. */
export const TEXTS_PER_MIN = 40;
// Not the model from Admin: these are many small questions, and they must not
// use up what Tanya AI may ask in a day. Writes the notes too.
export const HELP_MODEL = 'gemini-3.5-flash-lite';
/** Writes the notes when the first one is busy or silent, with a quota of its
 * own. It found as many mistakes on the same talks (Dec 2026). */
export const SPARE_MODEL = 'gemini-3.1-flash-lite';
/** Writes a whole recording: turns with pauses in them, or the ones that gave
 * no live words. */
export const HEAR_MODEL = 'gemini-transcribe-1';
/** "Arti" and "Bantu aku" per token per minute. */
export const HELPS_PER_MIN = 20;
const HELP_TIMEOUT_MS = 6_000;
/** An answer takes about a second. After this long the same is asked once more,
 * and the first answer counts. */
export const HEAR_AGAIN_MS = 2_500;
const HEAR_TIMEOUT_MS = 7_000;
/** Retries included. */
const NOTES_TIMEOUT_MS = 40_000;
/** Usually done within this time; both models sometimes hang. */
export const NOTES_SLOW_MS = 20_000;
// Thinking counts too, and a list cut off halfway is no notes at all.
const NOTES_MAX_TOKENS = 16_384;
/** Talks shown in "Riwayat ngobrol". */
export const HISTORY_MAX = 50;
/** The last words may still come in this long after the end. */
const LAST_TEXT_MS = 60_000;

const assertNgobrol = (access: AccessContext): void => {
  if (!access.menus.includes(Menu.NGOBROL)) {
    throw new ForbiddenException({ field: '', message: 'ngobrol_not_allowed' });
  }
};

const fail = (message: string) =>
  new UnprocessableEntityException({ field: '', message });

type Clock = Pick<NgobrolSession, 'usedSec' | 'connectedAt'>;

/** Seconds talked so far, by the server's clock. */
const elapsed = (s: Clock, now: Date): number =>
  Math.min(
    MAX_SEC,
    s.usedSec +
      (s.connectedAt
        ? Math.round((now.getTime() - s.connectedAt.getTime()) / 1000)
        : 0),
  );

const resumesLeft = (connects: number, usedSec: number) =>
  Math.max(0, MAX_CONNECTS + Math.floor(usedSec / SEC_PER_CONNECT) - connects);

/** What was said, to store with the talk; nothing when it wasn't sent. */
const said = ({ transcript }: TalkNgobrolDto) =>
  transcript && {
    transcript: transcript.map(({ role, text }) => ({ role, text })),
    turns: transcript.filter((l) => l.role === 'user').length,
  };

const pauseLimit = () => new Date(Date.now() - PAUSE_MAX_MS);

/** Long enough for notes, and it can't go on any more. */
const FINISHED = () => ({
  usedSec: { gte: QUOTA_SEC },
  turns: { gt: 0 },
  // A phone may close the page during a pause, so the end never comes.
  OR: [{ endedAt: { not: null } }, { pausedAt: { lt: pauseLimit() } }],
});

/** First day of the talks that count: this week, or the whole trial. */
const quotaFrom = (access: AccessContext, now: Date): Date =>
  access.trial ? jakartaDay(access.trial.startedAt) : thisWeekStart(now);

const kept = (s: Pick<NgobrolSession, 'notes' | 'removed'>) =>
  s.notes
    ? (s.notes as unknown as NgobrolNotes).corrections.filter(
        (c) => !s.removed.includes(c.id),
      )
    : null;

const time = (usedSec: number) =>
  new NgobrolTimeDto({ usedSec, remainingSec: MAX_SEC - usedSec });

// "Ngobrol Live": a voice talk with Gemini Live. The browser connects to
// Google itself with a one-use pass made here, so the API key stays on the
// server. The text of the talk is kept for the notes and the history; the
// sound never is.
@Injectable()
export class NgobrolService {
  private readonly logger = new Logger(NgobrolService.name);
  private readonly texts = new SttRateLimiter(TEXTS_PER_MIN);
  private readonly helps = new SttRateLimiter(HELPS_PER_MIN);
  /** Notes being written, by talk: the end starts it, the page waits for it. */
  private readonly writing = new Map<string, Promise<NgobrolNotes | null>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AiSettingsService,
    private readonly stt: SttService,
  ) {}

  private async apiKey(): Promise<string> {
    const active = await this.settings.active();
    if (!active) {
      throw new ServiceUnavailableException({
        field: '',
        message: 'ai_unavailable',
      });
    }
    return active.apiKey;
  }

  private async pass(
    apiKey: string,
    remainingSec: number,
    model: string,
    config: LiveConnectConfig,
    uses = 1,
  ): Promise<string> {
    const now = Date.now();
    const talk = uses === 1;
    const end = new Date(now + remainingSec * 1000 + GRACE_MS).toISOString();
    const { name } = await createGemini(apiKey, talk).authTokens.create({
      config: {
        uses,
        newSessionExpireTime: talk
          ? new Date(now + CONNECT_MS).toISOString()
          : end,
        expireTime: end,
        httpOptions: {
          apiVersion: 'v1alpha',
          timeout: talk ? PASS_TIMEOUT_MS : WORDS_PASS_TIMEOUT_MS,
        },
        liveConnectConstraints: { model, config },
      },
    });
    if (!name) throw new Error('Gemini returned no pass');
    return name;
  }

  /** A one-use pass for the talk, and one for the learner's words. Without the
   * second the browser sends recordings instead (`transcribe`). */
  private async passes(
    apiKey: string,
    opts: {
      level: LevelWire;
      topic: NgobrolTopic;
      wait: WaitSeconds;
      remainingSec: number;
      resumed?: boolean;
    },
  ): Promise<Pick<NgobrolPassDto, 'token' | 'words'>> {
    const words = this.pass(
      apiKey,
      opts.remainingSec,
      WORDS_MODEL,
      {
        responseModalities: [Modality.TEXT],
        inputAudioTranscription: { languageCodes: LANGUAGES },
      },
      WORDS_CONNECTS,
    ).then(
      (token) => ({ token, model: WORDS_MODEL }),
      (err: unknown) => {
        this.logger.warn(
          `words: ${err instanceof Error ? err.message : String(err)}`,
        );
        return null;
      },
    );
    try {
      const token = await this.pass(apiKey, opts.remainingSec, NGOBROL_MODEL, {
        responseModalities: [Modality.AUDIO],
        systemInstruction: ngobrolInstruction(
          opts.level,
          opts.topic,
          opts.resumed,
        ),
        speechConfig: {
          languageCode: 'en-US',
          voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } },
        },
        outputAudioTranscription: {},
        realtimeInputConfig: {
          automaticActivityDetection: {
            silenceDurationMs: opts.wait * 1000,
          },
        },
        contextWindowCompression: {
          triggerTokens: '6000',
          slidingWindow: { targetTokens: '3000' },
        },
      });
      return { token, words: await words };
    } catch (err) {
      this.logger.error(err instanceof Error ? err.message : err);
      throw new BadGatewayException({ field: '', message: 'ai_failed' });
    }
  }

  async usage(access: AccessContext): Promise<NgobrolUsageDto> {
    assertNgobrol(access);
    const now = new Date();
    const week = await this.prisma.ngobrolSession.findMany({
      where: {
        accessTokenId: access.tokenId,
        day: { gte: quotaFrom(access, now) },
      },
    });
    return new NgobrolUsageDto({
      used: week.filter((s) => elapsed(s, now) >= QUOTA_SEC).length,
      limit: access.ngobrolWeeklyLimit,
      maxSec: MAX_SEC,
    });
  }

  // Opens a talk; one still open is ended first (another tab, a closed
  // browser). If Google gives no pass the row goes.
  async start(
    access: AccessContext,
    dto: StartNgobrolDto,
  ): Promise<NgobrolPassDto> {
    assertNgobrol(access);
    await assertLevelOpen(this.prisma, access, dto.level);
    const apiKey = await this.apiKey(); // 503 before touching the quota
    const limit = access.ngobrolWeeklyLimit;

    const id = await this.prisma.$transaction(async (tx) => {
      // Two starts at once wait for each other, so both can't pass the check.
      await tx.$queryRaw`SELECT 1 FROM access_tokens WHERE id = ${access.tokenId} FOR UPDATE`;
      const now = new Date();
      const week = await tx.ngobrolSession.findMany({
        where: {
          accessTokenId: access.tokenId,
          day: { gte: quotaFrom(access, now) },
        },
      });
      if (
        limit !== null &&
        (week.filter((s) => elapsed(s, now) >= QUOTA_SEC).length >= limit ||
          week.length >= limit * STARTS_FACTOR)
      ) {
        throw new HttpException(
          { field: '', message: 'ngobrol_quota_exceeded' },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const open = await tx.ngobrolSession.findMany({
        where: { accessTokenId: access.tokenId, endedAt: null },
      });
      for (const s of open) {
        await tx.ngobrolSession.update({
          where: { id: s.id },
          data: { usedSec: elapsed(s, now), connectedAt: null, endedAt: now },
        });
      }
      const created = await tx.ngobrolSession.create({
        data: {
          accessTokenId: access.tokenId,
          day: jakartaDay(now),
          topic: dto.topic,
          level: dto.level,
          connectedAt: now,
        },
      });
      return created.id;
    });

    try {
      const passes = await this.passes(apiKey, {
        ...dto,
        remainingSec: MAX_SEC,
      });
      return new NgobrolPassDto({
        id,
        ...passes,
        model: NGOBROL_MODEL,
        remainingSec: MAX_SEC,
      });
    } catch (err) {
      await this.prisma.ngobrolSession
        .delete({ where: { id } })
        .catch(() => undefined);
      throw err;
    }
  }

  private async owned(
    access: AccessContext,
    id: string,
  ): Promise<NgobrolSession> {
    assertNgobrol(access);
    const s = await this.prisma.ngobrolSession.findUnique({ where: { id } });
    if (!s || s.accessTokenId !== access.tokenId) {
      throw new NotFoundException({
        field: 'id',
        message: 'ngobrol_session_not_found',
      });
    }
    return s;
  }

  // Saves only if nothing else (another tab, a second click) changed the talk
  // since it was read, so no seconds are counted twice or lost.
  private async save(
    s: NgobrolSession,
    data: Prisma.NgobrolSessionUpdateManyMutationInput,
  ): Promise<void> {
    const { count } = await this.prisma.ngobrolSession.updateMany({
      where: {
        id: s.id,
        connects: s.connects,
        connectedAt: s.connectedAt,
        endedAt: s.endedAt,
      },
      data,
    });
    if (!count) {
      throw new ConflictException({ field: '', message: 'ngobrol_changed' });
    }
  }

  async pause(
    access: AccessContext,
    id: string,
    dto: TalkNgobrolDto = {},
  ): Promise<NgobrolPauseDto> {
    const s = await this.owned(access, id);
    const paused = (usedSec: number) =>
      new NgobrolPauseDto({
        ...time(usedSec),
        resumesLeft: resumesLeft(s.connects, usedSec),
      });
    if (!s.connectedAt) return paused(s.usedSec); // already paused or ended
    const now = new Date();
    const usedSec = elapsed(s, now);
    await this.save(s, {
      usedSec,
      connectedAt: null,
      pausedAt: now,
      ...said(dto),
    });
    return paused(usedSec);
  }

  // Also used when the connection dropped, without a pause before it. The new
  // pass knows nothing of the talk: the browser tells the AI what was said.
  // (Google's own resumption refuses while it still thinks the old connection
  // is alive, which is what a lost network looks like.)
  async resume(
    access: AccessContext,
    id: string,
    dto: ResumeNgobrolDto,
  ): Promise<NgobrolPassDto> {
    const s = await this.owned(access, id);
    if (s.endedAt) {
      throw new ConflictException({ field: '', message: 'ngobrol_ended' });
    }
    const now = new Date();
    const lost = s.connectedAt
      ? Math.min(
          dto.lostSec ?? 0,
          LOST_MAX_SEC - s.lostSec,
          Math.round((now.getTime() - s.connectedAt.getTime()) / 1000),
        )
      : 0;
    const usedSec = elapsed(s, now) - lost;
    if (usedSec >= MAX_SEC) throw fail('ngobrol_time_up');
    if (
      !s.connectedAt &&
      s.pausedAt &&
      Date.now() - s.pausedAt.getTime() > PAUSE_MAX_MS
    ) {
      throw fail('ngobrol_pause_expired');
    }
    if (!resumesLeft(s.connects, usedSec)) throw fail('ngobrol_resume_limit');
    const remainingSec = MAX_SEC - usedSec;
    // The pass first: when Google fails, the talk is still as it was.
    const passes = await this.passes(await this.apiKey(), {
      level: s.level as LevelWire,
      topic: s.topic as NgobrolTopic,
      wait: dto.wait,
      remainingSec,
      resumed: true,
    });
    await this.save(s, {
      usedSec,
      lostSec: s.lostSec + lost,
      connectedAt: new Date(),
      pausedAt: null,
      connects: s.connects + 1,
    });
    return new NgobrolPassDto({
      id,
      ...passes,
      model: NGOBROL_MODEL,
      remainingSec,
    });
  }

  async end(
    access: AccessContext,
    id: string,
    dto: TalkNgobrolDto = {},
  ): Promise<NgobrolTimeDto> {
    const s = await this.owned(access, id);
    // Sent again after a lost network, or ended by another tab: its text is
    // still welcome.
    if (s.endedAt && (s.transcript || !dto.transcript)) return time(s.usedSec);
    const now = new Date();
    const usedSec = elapsed(s, now);
    const talk = said(dto) ?? { transcript: s.transcript, turns: s.turns };
    await this.save(s, {
      usedSec,
      connectedAt: null,
      endedAt: s.endedAt ?? now,
      ...said(dto),
    });
    // Not waited for: the notes are made even when the page is closed.
    if (usedSec >= QUOTA_SEC && talk.turns) {
      void this.writeNotes({ ...s, ...talk });
    }
    return time(usedSec);
  }

  async history(access: AccessContext): Promise<NgobrolTalkDto[]> {
    assertNgobrol(access);
    const talks = await this.prisma.ngobrolSession.findMany({
      where: { accessTokenId: access.tokenId, ...FINISHED() },
      omit: { transcript: true },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_MAX,
    });
    return talks.map((s) => {
      const corrections = kept(s)?.length ?? null;
      return new NgobrolTalkDto({
        id: s.id,
        topic: s.topic,
        level: s.level,
        startedAt: s.createdAt,
        usedSec: s.usedSec,
        turns: s.turns,
        corrections,
        fresh: !!corrections && !s.mistakesTaken,
      });
    });
  }

  // The row stays, without what was said: its seconds still count for the
  // quota.
  async forget(access: AccessContext, id: string): Promise<void> {
    const s = await this.owned(access, id);
    const now = new Date();
    await this.prisma.ngobrolSession.update({
      where: { id },
      data: {
        usedSec: elapsed(s, now),
        endedAt: s.endedAt ?? now,
        connectedAt: null,
        turns: 0,
        transcript: Prisma.DbNull,
        notes: Prisma.DbNull,
        removed: [],
      },
    });
  }

  async notes(access: AccessContext, id: string): Promise<NgobrolNotesDto> {
    const s = await this.owned(access, id);
    const over = s.endedAt || (s.pausedAt && s.pausedAt < pauseLimit());
    if (!over || s.usedSec < QUOTA_SEC || !s.turns) {
      throw fail('ngobrol_no_notes');
    }
    let notes = s.notes as unknown as NgobrolNotes | null;
    if (!notes) {
      if (!this.writing.has(id) && !this.helps.take(access.tokenId)) {
        throw new HttpException(
          { field: '', message: 'ngobrol_help_rate_limited' },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      notes = await this.writeNotes(s);
    }
    return new NgobrolNotesDto({
      notes,
      transcript: s.transcript as unknown as NgobrolLineDto[],
      removed: s.removed,
    });
  }

  /** One at a time per talk; null when it failed. */
  private writeNotes(
    s: Pick<NgobrolSession, 'id' | 'level' | 'transcript'>,
  ): Promise<NgobrolNotes | null> {
    const going = this.writing.get(s.id);
    if (going) return going;
    const made = this.makeNotes(s)
      .catch((err: unknown) => {
        this.logger.error(err instanceof Error ? err.message : err);
        return null;
      })
      .finally(() => this.writing.delete(s.id));
    this.writing.set(s.id, made);
    return made;
  }

  private async makeNotes(
    s: Pick<NgobrolSession, 'id' | 'level' | 'transcript'>,
  ): Promise<NgobrolNotes | null> {
    const lines = (s.transcript as unknown as NgobrolLineDto[]).map((l) =>
      l.role === 'user' ? { ...l, text: withoutStumbles(l.text) } : l,
    );
    const { models } = createGemini(await this.apiKey());
    const abortSignal = AbortSignal.timeout(NOTES_TIMEOUT_MS);
    const ask = async (model: string) => {
      try {
        const { text } = await models.generateContent({
          model,
          contents: [
            { role: 'user', parts: [{ text: transcriptText(lines) }] },
          ],
          config: {
            systemInstruction: notesInstruction(s.level as LevelWire),
            responseMimeType: 'application/json',
            responseJsonSchema: NOTES_SCHEMA,
            // On LOW the same talk gave anything from 0 to 11 corrections.
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            temperature: 0.2,
            maxOutputTokens: NOTES_MAX_TOKENS,
            abortSignal,
          },
        });
        return parseNotes(text, lines);
      } catch (err) {
        this.logger.warn(
          `notes ${model}: ${err instanceof Error ? err.message : String(err)}`,
        );
        throw err;
      }
    };
    let timer: NodeJS.Timeout | undefined;
    const slow = new Promise<void>((done) => {
      timer = setTimeout(done, NOTES_SLOW_MS);
    });
    const first = ask(HELP_MODEL);
    // Asked once: when the first one fails, or takes too long.
    const spare = Promise.race([
      slow,
      first.then(
        () => slow,
        () => undefined,
      ),
    ]).then(() => ask(SPARE_MODEL));
    const notes = await Promise.any([first, spare]).finally(() =>
      clearTimeout(timer),
    );
    // Notes that are there already stay: their corrections may be in "Buku
    // kesalahanku", and `removed` counts on their ids. A talk deleted
    // meanwhile (`forget`) gets none.
    const { count } = await this.prisma.ngobrolSession.updateMany({
      where: { id: s.id, turns: { gt: 0 }, notes: { equals: Prisma.DbNull } },
      data: { notes: notes as unknown as Prisma.InputJsonObject },
    });
    if (count) return notes;
    const now = await this.prisma.ngobrolSession.findUnique({
      where: { id: s.id },
    });
    return (now?.notes ?? null) as unknown as NgobrolNotes | null;
  }

  async remove(
    access: AccessContext,
    id: string,
    dto: RemovedNgobrolDto,
  ): Promise<void> {
    await this.owned(access, id);
    await this.prisma.ngobrolSession.update({
      where: { id },
      data: { removed: dto.removed },
    });
  }

  async mistakes(
    access: AccessContext,
    id: string,
  ): Promise<NgobrolCorrection[]> {
    const s = await this.owned(access, id);
    if (!s.notes) return [];
    const { count } = await this.prisma.ngobrolSession.updateMany({
      where: { id, mistakesTaken: false },
      data: { mistakesTaken: true },
    });
    return count ? (kept(s) ?? []) : [];
  }

  /** "Arti" and "Bantu aku": what the AI said, and how to begin an answer. */
  async help(
    access: AccessContext,
    id: string,
    dto: HelpNgobrolDto,
  ): Promise<NgobrolHelpDto> {
    const s = await this.owned(access, id);
    if (s.endedAt) {
      throw new ConflictException({ field: '', message: 'ngobrol_ended' });
    }
    if (!this.helps.take(access.tokenId)) {
      throw new HttpException(
        { field: '', message: 'ngobrol_help_rate_limited' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const apiKey = await this.apiKey();
    try {
      const { text } = await createGemini(apiKey).models.generateContent({
        model: HELP_MODEL,
        contents: [{ role: 'user', parts: [{ text: dto.text }] }],
        config: {
          systemInstruction: helpInstruction(s.level as LevelWire),
          responseMimeType: 'application/json',
          responseJsonSchema: HELP_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          temperature: 0.3,
          maxOutputTokens: 1024,
          abortSignal: AbortSignal.timeout(HELP_TIMEOUT_MS),
        },
      });
      const help = parseHelp(text);
      if (!help) throw new Error('unusable help answer');
      return help;
    } catch (err) {
      this.logger.error(err instanceof Error ? err.message : err);
      throw new BadGatewayException({ field: '', message: 'ai_failed' });
    }
  }

  /** The learner's words, written by Gemini; null when it can't right now. It
   * understands Indonesian accents and poor microphones far better than our
   * own Whisper, which made up whole sentences from them. */
  private async hear(file: UploadedAudio): Promise<string | null> {
    const stop = new AbortController();
    const timeout = setTimeout(() => stop.abort(), HEAR_TIMEOUT_MS);
    const ask = () => this.askWords(file, stop.signal);
    let wait: NodeJS.Timeout | undefined;
    try {
      const first = ask();
      const second = new Promise<string>((ok, no) => {
        const again = () => void ask().then(ok, no);
        wait = setTimeout(again, HEAR_AGAIN_MS);
        first.catch(() => {
          clearTimeout(wait);
          again();
        });
      });
      return await Promise.any([first, second]);
    } catch (err) {
      const e: unknown = err instanceof AggregateError ? err.errors[0] : err;
      this.logger.warn(`hear: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    } finally {
      clearTimeout(timeout);
      clearTimeout(wait);
      stop.abort();
    }
  }

  private async askWords(
    file: UploadedAudio,
    abortSignal: AbortSignal,
  ): Promise<string> {
    const { candidates } = await createGemini(
      await this.apiKey(),
      false,
    ).models.generateContent({
      model: HEAR_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: 'audio/wav',
                data: file.buffer.toString('base64'),
              },
            },
          ],
        },
      ],
      config: {
        // v1beta refuses this setting (400).
        audioTranscriptionConfig: { languageCodes: LANGUAGES },
        httpOptions: { apiVersion: 'v1alpha' },
        abortSignal,
      },
    });
    if (!candidates?.length) throw new Error('unusable words');
    // One part per language spoken; none when nobody spoke.
    return (candidates[0].content?.parts ?? [])
      .map((p) => p.text?.trim())
      .filter(Boolean)
      .join(' ');
  }

  /** The learner's words, exactly as said. `draft`: they may go on talking.
   * Whisper only steps in when Gemini fails. */
  async transcribe(
    access: AccessContext,
    id: string,
    file: UploadedAudio | undefined,
    draft: boolean,
  ): Promise<NgobrolTextDto> {
    const s = await this.owned(access, id);
    if (s.endedAt && Date.now() - s.endedAt.getTime() > LAST_TEXT_MS) {
      throw new ConflictException({ field: '', message: 'ngobrol_ended' });
    }
    if (!file) throw fail('stt_no_speech');
    if (!this.texts.take(access.tokenId)) {
      throw new HttpException(
        { field: 'audio', message: 'stt_rate_limited' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const heard = await this.hear(file);
    if (heard !== null)
      return new NgobrolTextDto({ text: heard, final: true, sure: true });
    const final = !draft || !this.stt.hasFast;
    try {
      const { text } = await this.stt.transcribe(
        file,
        'auto',
        undefined,
        draft,
      );
      return new NgobrolTextDto({ text, final });
    } catch (err) {
      // A cough or a door is normal here, not an error.
      const body = err instanceof HttpException && err.getResponse();
      if (
        body &&
        typeof body === 'object' &&
        (body as { message?: unknown }).message === 'stt_no_speech'
      ) {
        return new NgobrolTextDto({ text: '', final });
      }
      throw err;
    }
  }
}
