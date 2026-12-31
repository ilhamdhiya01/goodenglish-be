import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sendNotification, WebPushError } from 'web-push';
import { dayIn, PILOT } from '../../common/pilot.config';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { PushSubscription } from '../../generated/prisma/client';
import type { PutPengingatDto } from './dto/pengingat.dto';
import { type Pesan, pesanPengingat } from './pesan';

const TICK_MS = 5 * 60_000;
/** Someone using the app right now is left alone until a later tick. */
const SEDANG_BELAJAR_MS = 10 * 60_000;

const hourIn = (ms: number, timeZone: string) =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(ms),
  );

@Injectable()
export class PengingatService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(PengingatService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get<string>('push.publicKey')) return;
    const run = () =>
      void this.kirim().catch((e: unknown) => this.logger.warn(String(e)));
    run();
    this.timer = setInterval(run, TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Sends the reminders whose hour it is now, in each token's time zone. */
  async kirim(now = Date.now()): Promise<void> {
    // Signed out, or devices reset by an admin.
    await this.prisma.pushSubscription.deleteMany({
      where: { session: { revokedAt: { not: null } } },
    });
    // shortcut: reads every subscription each tick, fine for thousands;
    // store the next UTC send time and index it beyond that.
    const subs = await this.prisma.pushSubscription.findMany({
      where: {
        session: {
          accessToken: {
            revokedAt: null,
            AND: [
              {
                OR: [{ expiresAt: null }, { expiresAt: { gt: new Date(now) } }],
              },
              {
                OR: [
                  { lastUsedAt: null },
                  { lastUsedAt: { lt: new Date(now - SEDANG_BELAJAR_MS) } },
                ],
              },
            ],
          },
        },
      },
      include: {
        session: {
          select: { accessToken: { select: { id: true, timeZone: true } } },
        },
      },
    });
    for (const sub of subs) {
      const { id: accessTokenId, timeZone } = sub.session.accessToken;
      const tz = timeZone || PILOT.defaultTimeZone;
      const today = dayIn(now, tz);
      if (sub.hour !== hourIn(now, tz) || sub.lastSentDay === today) continue;

      const plan = await this.prisma.progressDoc.findUnique({
        where: { accessTokenId_key: { accessTokenId, key: 'PLAN' } },
        select: { data: true },
      });
      const { days } = (plan?.data ?? {}) as { days?: Record<string, unknown> };
      const pesan = pesanPengingat(
        days ?? {},
        today,
        dayIn(sub.createdAt.getTime(), tz),
      );
      if (!pesan) continue;

      // Marked first: a crash or a slow send may lose one, never repeat it.
      await this.prisma.pushSubscription.updateMany({
        where: { id: sub.id },
        data: { lastSentDay: today },
      });
      await this.push(sub, pesan);
    }
  }

  /** Sends one notification; false = it did not get through. */
  async push(
    sub: PushSubscription,
    pesan: Pesan & { tag?: string; url?: string },
    // A phone that is off for longer than this misses today's.
    TTL = 3 * 60 * 60,
  ): Promise<boolean> {
    try {
      await sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify(pesan),
        {
          vapidDetails: {
            // Must be https (or mailto); FE_URL is plain http only locally.
            subject: this.config
              .getOrThrow<string>('feUrl')
              .replace(/^http:/, 'https:'),
            publicKey: this.config.getOrThrow<string>('push.publicKey'),
            privateKey: this.config.getOrThrow<string>('push.privateKey'),
          },
          TTL,
          // Otherwise Android holds it until the phone is next picked up.
          urgency: 'high',
          timeout: 10_000,
        },
      );
      return true;
    } catch (e) {
      const status = e instanceof WebPushError ? e.statusCode : 0;
      // The browser dropped it (permission taken back, app removed).
      if (status === 404 || status === 410) {
        this.logger.log(`push subscription gone (${status}), removed`);
        await this.prisma.pushSubscription.deleteMany({
          where: { id: sub.id },
        });
        return false;
      }
      this.logger.warn(`push failed (${status}): ${String(e)}`);
      return false;
    }
  }

  /**
   * One subscription per session. The app sends it again on every start
   * (new session after a new sign-in, a rotated endpoint), so a known
   * endpoint is updated, never recreated: lastSentDay must survive.
   */
  async save(sessionId: string, dto: PutPengingatDto): Promise<void> {
    const { endpoint, keys, hour } = dto;
    const data = { sessionId, p256dh: keys.p256dh, auth: keys.auth, hour };
    await this.prisma.$transaction([
      this.prisma.pushSubscription.deleteMany({
        where: { sessionId, endpoint: { not: endpoint } },
      }),
      this.prisma.pushSubscription.upsert({
        where: { endpoint },
        create: { endpoint, ...data },
        update: data,
      }),
    ]);
  }

  async remove(sessionId: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { sessionId } });
  }
}
