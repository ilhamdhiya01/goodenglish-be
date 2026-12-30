import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { PostLandingEventDto } from './dto/landing.dto';
import { LandingService } from './landing.service';

jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));

const day = (d: number) => new Date(Date.UTC(2026, 11, d));

const setup = (rows: object[] = []) => {
  const landingCount = {
    upsert: jest.fn().mockResolvedValue({}),
    findMany: jest.fn().mockResolvedValue(rows),
  };
  const accessToken = {
    count: jest.fn().mockResolvedValueOnce(4).mockResolvedValueOnce(2),
  };
  const service = new LandingService({
    landingCount,
    accessToken,
  } as unknown as PrismaService);
  return { service, landingCount, accessToken };
};

describe('LandingService', () => {
  afterEach(() => jest.useRealTimers());

  it('raises the total of the WIB day', async () => {
    // 00.30 WIB on the 31st is still the 30th in UTC.
    jest.useFakeTimers({ now: Date.UTC(2026, 11, 30, 17, 30) });
    const { service, landingCount } = setup();
    await service.add({ event: 'visit', inApp: true });
    const id = { day: day(31), event: 'visit', inApp: true };
    expect(landingCount.upsert).toHaveBeenCalledWith({
      where: { day_event_inApp: id },
      create: id,
      update: { count: { increment: 1 } },
    });
  });

  it('compares the last 7 days with the 7 before', async () => {
    const { service, landingCount, accessToken } = setup([
      { day: day(31), event: 'visit', inApp: false, count: 10 },
      { day: day(25), event: 'visit', inApp: true, count: 5 },
      { day: day(24), event: 'visit', inApp: true, count: 7 },
      { day: day(30), event: 'trial_wa', inApp: true, count: 1 },
    ]);
    const now = new Date(Date.UTC(2026, 11, 31, 3));
    const { events, trials } = await service.summary(now);
    const of = (event: string) => events.find((e) => e.event === event);
    expect(of('visit')).toEqual({
      event: 'visit',
      week: 15,
      weekInApp: 5,
      weekBefore: 7,
    });
    expect(of('trial_wa')).toMatchObject({ week: 1, weekInApp: 1 });
    expect(of('demo')).toMatchObject({ week: 0, weekBefore: 0 });
    expect(trials).toEqual({ week: 4, weekBefore: 2 });
    expect(landingCount.findMany).toHaveBeenCalledWith({
      where: { day: { gte: day(18) } },
    });
    // 00.00 WIB on the 25th = 17.00 UTC on the 24th.
    expect(accessToken.count).toHaveBeenNthCalledWith(1, {
      where: {
        trialGoogleSub: { not: null },
        createdAt: { gte: new Date(Date.UTC(2026, 11, 24, 17)), lt: undefined },
      },
    });
  });
});

describe('PostLandingEventDto', () => {
  const errorsOf = (o: object) =>
    validateSync(plainToInstance(PostLandingEventDto, o)).map(
      (e) => e.property,
    );

  it('takes only known events', () => {
    expect(errorsOf({ event: 'visit', inApp: false })).toEqual([]);
    expect(errorsOf({ event: 'x', inApp: false })).toEqual(['event']);
    expect(errorsOf({ event: 'visit' })).toEqual(['inApp']);
  });
});
