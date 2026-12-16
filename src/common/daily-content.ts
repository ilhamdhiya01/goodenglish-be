import type { Logger } from '@nestjs/common';
import { jakartaDay } from '../modules/ai/ai-quota.service';
import { weekStartOf } from '../modules/roleplay/roleplay-weeks';

// Bacaan and Menyimak harian: content the server makes itself each WIB day
// (week 0, `day` set). Learners see the current calendar week (Monday to
// Sunday WIB); the daily job deletes older days.

/** Monday (WIB) of the current calendar week. */
export const thisWeekStart = (now = new Date()): Date =>
  weekStartOf(jakartaDay(now));

/** Prisma filter: content of the current calendar week. */
export const thisWeek = (now = new Date()) => ({
  day: { gte: thisWeekStart(now) },
});

/** Runs `job` now and then hourly, not once at midnight: a failed Gemini
 * call or a restart is made up within the hour. */
export const startHourly = (
  job: () => Promise<void>,
  logger: Logger,
): NodeJS.Timeout => {
  const run = () =>
    void job().catch((err: unknown) => logger.warn(String(err)));
  run();
  const timer = setInterval(run, 60 * 60_000);
  timer.unref();
  return timer;
};
