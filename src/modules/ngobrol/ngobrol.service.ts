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
import { Modality, ThinkingLevel } from '@google/genai';
import { thisWeekStart } from '../../common/daily-content';
import { assertLevelOpen } from '../../common/levels/effective-levels';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { LevelWire } from '../../common/token/access-enums';
import type { AccessContext } from '../../common/types/access-context';
import type { NgobrolSession } from '../../generated/prisma/client';
import { Menu } from '../../generated/prisma/enums';
import { jakartaDay } from '../ai/ai-quota.service';
import { AiSettingsService } from '../ai/ai-settings.service';
import { createGemini } from '../ai/gemini.client';
import {
  SttRateLimiter,
  SttService,
  type UploadedAudio,
} from '../stt/stt.service';
import {
  HelpNgobrolDto,
  NgobrolHelpDto,
  NgobrolPassDto,
  NgobrolPauseDto,
  NgobrolTextDto,
  type NgobrolTopic,
  NgobrolTimeDto,
  NgobrolUsageDto,
  ResumeNgobrolDto,
  StartNgobrolDto,
  type WaitSeconds,
} from './dto/ngobrol.dto';
import {
  HELP_SCHEMA,
  helpInstruction,
  ngobrolInstruction,
  parseHelp,
} from './ngobrol.prompt';

export const NGOBROL_MODEL = 'gemini-4-live';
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
/** Recordings per token per minute: one per short pause and one per turn. */
export const TEXTS_PER_MIN = 40;
// Not the model from Admin: these are many small questions, and they must not
// use up what Tanya AI may ask in a day.
export const HELP_MODEL = 'gemini-3.5-flash-lite';
/** "Arti" and "Bantu aku" per token per minute. */
export const HELPS_PER_MIN = 20;
const HELP_TIMEOUT_MS = 6_000;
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

const time = (usedSec: number) =>
  new NgobrolTimeDto({ usedSec, remainingSec: MAX_SEC - usedSec });

// "Ngobrol Live": a voice talk with Gemini Live. The browser connects to
// Google itself with a one-use pass made here, so the API key stays on the
// server. No sound or text of the talk is kept.
@Injectable()
export class NgobrolService {
  private readonly logger = new Logger(NgobrolService.name);
  private readonly texts = new SttRateLimiter(TEXTS_PER_MIN);
  private readonly helps = new SttRateLimiter(HELPS_PER_MIN);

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
    opts: {
      level: LevelWire;
      topic: NgobrolTopic;
      wait: WaitSeconds;
      remainingSec: number;
    },
  ): Promise<string> {
    const now = Date.now();
    try {
      const { name } = await createGemini(apiKey).authTokens.create({
        config: {
          uses: 1,
          newSessionExpireTime: new Date(now + CONNECT_MS).toISOString(),
          expireTime: new Date(
            now + opts.remainingSec * 1000 + GRACE_MS,
          ).toISOString(),
          httpOptions: { apiVersion: 'v1alpha', timeout: PASS_TIMEOUT_MS },
          liveConnectConstraints: {
            model: NGOBROL_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              systemInstruction: ngobrolInstruction(opts.level, opts.topic),
              speechConfig: {
                languageCode: 'en-US',
                voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } },
              },
              inputAudioTranscription: {},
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
            },
          },
        },
      });
      if (!name) throw new Error('Gemini returned no pass');
      return name;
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
        day: { gte: thisWeekStart(now) },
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
          day: { gte: thisWeekStart(now) },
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
      const token = await this.pass(apiKey, { ...dto, remainingSec: MAX_SEC });
      return new NgobrolPassDto({
        id,
        token,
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
    data: Partial<NgobrolSession>,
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

  async pause(access: AccessContext, id: string): Promise<NgobrolPauseDto> {
    const s = await this.owned(access, id);
    const paused = (usedSec: number) =>
      new NgobrolPauseDto({
        ...time(usedSec),
        resumesLeft: resumesLeft(s.connects, usedSec),
      });
    if (!s.connectedAt) return paused(s.usedSec); // already paused or ended
    const now = new Date();
    const usedSec = elapsed(s, now);
    await this.save(s, { usedSec, connectedAt: null, pausedAt: now });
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
    const token = await this.pass(await this.apiKey(), {
      level: s.level as LevelWire,
      topic: s.topic as NgobrolTopic,
      wait: dto.wait,
      remainingSec,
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
      token,
      model: NGOBROL_MODEL,
      remainingSec,
    });
  }

  async end(access: AccessContext, id: string): Promise<NgobrolTimeDto> {
    const s = await this.owned(access, id);
    if (s.endedAt) return time(s.usedSec);
    const now = new Date();
    const usedSec = elapsed(s, now);
    await this.save(s, { usedSec, connectedAt: null, endedAt: now });
    return time(usedSec);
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

  /** The learner's words, exactly as said. `draft`: they may go on talking. */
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
