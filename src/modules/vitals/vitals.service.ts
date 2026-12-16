import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { startHourly } from '../../common/daily-content';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { PostVitalsDto } from './dto/vitals.dto';

export const VITALS_KEEP_DAYS = 30;

// Page speed from learners' browsers. Read it with SQL, e.g. p75 per page
// and phone class over the last week:
//   SELECT path, name, (memory <= 4 OR cores <= 4) AS weak, count(*),
//          percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75
//   FROM web_vitals WHERE "createdAt" > now() - interval '7 days'
//   GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
@Injectable()
export class VitalsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(VitalsService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap(): void {
    this.timer = startHourly(() => this.deleteOld(), this.logger);
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async add(dto: PostVitalsDto): Promise<{ saved: number }> {
    const { path, memory, cores, net } = dto;
    const { count } = await this.prisma.webVital.createMany({
      data: dto.metrics.map((m) => ({
        name: m.name,
        value: m.value,
        path,
        memory,
        cores,
        net,
      })),
    });
    return { saved: count };
  }

  async deleteOld(now = Date.now()): Promise<void> {
    await this.prisma.webVital.deleteMany({
      where: {
        createdAt: { lt: new Date(now - VITALS_KEEP_DAYS * 86_400_000) },
      },
    });
  }
}
