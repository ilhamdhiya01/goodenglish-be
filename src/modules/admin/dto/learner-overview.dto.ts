// One row of "Ringkasan pelajar" (Admin › Kelola).
export class LearnerOverviewDto {
  id!: string;
  label!: string;
  status!: 'active' | 'revoked' | 'expired';
  levels!: string[];
  menus!: string[];
  /** Active level in the app (progress doc LEVEL), if set. */
  level!: string | null;
  /** Tujuan belajar (plan.tujuan); null = not picked yet (app: harian). */
  tujuan!: string | null;
  /** Last day with recorded learning (activity log), end of that day. */
  lastActiveAt!: Date | null;
  /** Last time the app was opened (any request with the session). */
  lastOpenedAt!: Date | null;
  streak!: number;
  minutes7d!: number;
  wordsThisWeek!: number;
  /** % "Ingat" in Ulang over 28 days; null without reviews. */
  retention!: number | null;
  reviews28d!: number;

  constructor(partial: Partial<LearnerOverviewDto>) {
    Object.assign(this, partial);
  }
}
