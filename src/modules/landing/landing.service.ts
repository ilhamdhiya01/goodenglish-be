import { Injectable } from '@nestjs/common';
import { wibMidnight } from '../../common/coba.config';
import { PrismaService } from '../../common/prisma/prisma.service';
import { jakartaDay } from '../ai/ai-quota.service';
import {
  LANDING_EVENTS,
  type LandingSummaryDto,
  type PostLandingEventDto,
} from './dto/landing.dto';

const DAY_MS = 86_400_000;

@Injectable()
export class LandingService {
  constructor(private readonly prisma: PrismaService) {}

  async add({ event, inApp }: PostLandingEventDto): Promise<null> {
    const id = { day: jakartaDay(new Date()), event, inApp };
    await this.prisma.landingCount.upsert({
      where: { day_event_inApp: id },
      create: id,
      update: { count: { increment: 1 } },
    });
    return null;
  }

  async summary(now = new Date()): Promise<LandingSummaryDto> {
    const today = jakartaDay(now).getTime();
    const week = today - 6 * DAY_MS;
    const trialsIn = (gte: Date, lt?: Date) =>
      this.prisma.accessToken.count({
        where: { trialGoogleSub: { not: null }, createdAt: { gte, lt } },
      });
    const [rows, trialsWeek, trialsBefore] = await Promise.all([
      this.prisma.landingCount.findMany({
        where: { day: { gte: new Date(today - 13 * DAY_MS) } },
      }),
      trialsIn(wibMidnight(now, -6)),
      trialsIn(wibMidnight(now, -13), wibMidnight(now, -6)),
    ]);
    const sum = (of: typeof rows) => of.reduce((n, r) => n + r.count, 0);
    return {
      events: LANDING_EVENTS.map((event) => {
        const mine = rows.filter((r) => r.event === event);
        const recent = mine.filter((r) => r.day.getTime() >= week);
        return {
          event,
          week: sum(recent),
          weekInApp: sum(recent.filter((r) => r.inApp)),
          weekBefore: sum(mine) - sum(recent),
        };
      }),
      trials: { week: trialsWeek, weekBefore: trialsBefore },
    };
  }
}
