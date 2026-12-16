import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { PostVitalsDto } from './dto/vitals.dto';
import { VitalsService } from './vitals.service';

jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class {},
}));

const setup = () => {
  const webVital = {
    createMany: jest.fn((a: { data: object[] }) => ({ count: a.data.length })),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const service = new VitalsService({ webVital } as unknown as PrismaService);
  return { service, webVital };
};
const errorsOf = (o: object) =>
  validateSync(plainToInstance(PostVitalsDto, o)).map((e) => e.property);
const view = (o: object = {}) => ({
  path: '/vocab',
  memory: 4,
  cores: 8,
  net: '4g',
  metrics: [
    { name: 'LCP', value: 2400 },
    { name: 'CLS', value: 0.05 },
  ],
  ...o,
});

describe('VitalsService', () => {
  it('saves one row per metric with the device of the page view', async () => {
    const { service, webVital } = setup();
    expect(await service.add(view() as PostVitalsDto)).toEqual({ saved: 2 });
    expect(webVital.createMany.mock.calls[0][0].data).toEqual([
      {
        name: 'LCP',
        value: 2400,
        path: '/vocab',
        memory: 4,
        cores: 8,
        net: '4g',
      },
      {
        name: 'CLS',
        value: 0.05,
        path: '/vocab',
        memory: 4,
        cores: 8,
        net: '4g',
      },
    ]);
  });

  it('deletes rows older than 30 days', async () => {
    const { service, webVital } = setup();
    const now = Date.UTC(2026, 11, 31);
    await service.deleteOld(now);
    expect(webVital.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date(Date.UTC(2026, 11, 1)) } },
    });
  });
});

describe('PostVitalsDto', () => {
  it('accepts a page view, device fields optional', () => {
    expect(errorsOf(view())).toEqual([]);
    expect(
      errorsOf({ path: '/', metrics: [{ name: 'TTFB', value: 80 }] }),
    ).toEqual([]);
  });

  it('rejects odd paths, unknown metrics and oversized batches', () => {
    expect(errorsOf(view({ path: '/vocab?token=abc' }))).toEqual(['path']);
    expect(errorsOf(view({ path: 'https://x.io/' }))).toEqual(['path']);
    expect(errorsOf(view({ metrics: [{ name: 'FID', value: 1 }] }))).toEqual([
      'metrics',
    ]);
    expect(errorsOf(view({ metrics: [{ name: 'LCP', value: -1 }] }))).toEqual([
      'metrics',
    ]);
    expect(
      errorsOf(view({ metrics: Array(6).fill({ name: 'LCP', value: 1 }) })),
    ).toEqual(['metrics']);
    expect(errorsOf(view({ net: 'wifi' }))).toEqual(['net']);
  });
});
