import { IsBoolean, IsIn } from 'class-validator';

export const LANDING_EVENTS = [
  // The page was opened.
  'visit',
  // The first answer in the coffee demo.
  'demo',
  // The prices came into view.
  'price',
  // "Coba gratis" pressed: with Google, or through WhatsApp.
  'trial_google',
  'trial_wa',
  'buy_basic',
  'buy_premium',
] as const;
export type LandingEvent = (typeof LANDING_EVENTS)[number];

export class PostLandingEventDto {
  @IsIn(LANDING_EVENTS)
  event!: LandingEvent;

  @IsBoolean()
  inApp!: boolean;
}

export class LandingEventTotalDto {
  event!: LandingEvent;
  /** The last 7 days (WIB), today included. */
  week!: number;
  /** Of `week`: opened inside an app (Instagram, TikTok…). */
  weekInApp!: number;
  /** The 7 days before those. */
  weekBefore!: number;
}

export class LandingSummaryDto {
  events!: LandingEventTotalDto[];
  /** Free trials that really started with Google; counted from the tokens, so
   * weeks before this table existed are right too. */
  trials!: { week: number; weekBefore: number };
}
