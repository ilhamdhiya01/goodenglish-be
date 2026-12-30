import { dayIn, PILOT } from './pilot.config';

// "Coba gratis": a trial token made by signing in with Google. The landing
// page and the app show the same numbers (goodenglish-fe
// const/kontak.constant.ts, COBA): change them together.
export const COBA = {
  /** Calendar days in WIB, the first day included. */
  hari: 3,
  /** Tanya AI questions a day. */
  tanya: 5,
  /** Main peran sessions a day. */
  sesi: 1,
  /** Ngobrol Live talks in the whole trial. */
  ngobrol: 1,
  /** New trials a day, so a busy day can't run up the AI bill. */
  baruPerHari: 30,
  /** Days the progress is kept, at least, after the trial ends. */
  simpan: 90,
} as const;

const DAY_MS = 86_400_000;
const WIB_MS = 7 * 60 * 60 * 1000;

/** 00.00 WIB, `days` days from today. */
export const wibMidnight = (now: Date, days = 0): Date =>
  new Date(
    (dayIn(now.getTime(), PILOT.defaultTimeZone) + days) * DAY_MS - WIB_MS,
  );

export interface TrialInfo {
  startedAt: Date;
  /** The app is closed; only the "pilih paket" screen is left. */
  ended: boolean;
  /** Progress is kept at least until this day. */
  keptUntil: Date;
}

interface TrialToken {
  trialGoogleSub: string | null;
  expiresAt: Date | null;
  createdAt: Date;
}

/** null = not on trial. Paying removes the token's end date, so a token that
 * started as a trial and was paid for is an ordinary one. */
export const trialOf = (t: TrialToken, now = new Date()): TrialInfo | null =>
  t.trialGoogleSub && t.expiresAt
    ? {
        startedAt: t.createdAt,
        ended: t.expiresAt <= now,
        keptUntil: new Date(t.expiresAt.getTime() + COBA.simpan * DAY_MS),
      }
    : null;
