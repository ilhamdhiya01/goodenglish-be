import { Level, Menu, Role } from '../../generated/prisma/enums';
import type { TrialInfo } from '../coba.config';

// What the JWT in the `session` cookie carries. Deliberately only ids:
// permissions are always read fresh from the DB (see TokenSessionGuard), so
// an admin editing or revoking a token takes effect on the very next request
// instead of whenever the JWT happens to expire.
export interface SessionJwtPayload {
  sub: string; // TokenSession id
  tokenId: string;
}

// Attached to the request by TokenSessionGuard after the DB check.
export interface AccessContext {
  sessionId: string;
  tokenId: string;
  label: string;
  role: Role;
  menus: Menu[];
  levels: Level[];
  expiresAt: Date | null;
  // "Tanya AI" questions per day; null = unlimited.
  aiDailyLimit: number | null;
  // "Main peran" sessions per day; null = unlimited.
  roleplayDailyLimit: number | null;
  // "Ngobrol Live" talks per calendar week, or in the whole trial; null =
  // unlimited.
  ngobrolWeeklyLimit: number | null;
  // Next level only after passing the exam of the level before it.
  requireExam: boolean;
  // IANA time zone of the learning day.
  timeZone: string;
  // Google account linked to the token; null = none.
  googleEmail: string | null;
  // Its profile photo URL; null = none or not linked.
  googlePicture: string | null;
  // "Coba gratis"; null = not on trial.
  trial: TrialInfo | null;
  // Made by "Coba gratis": its owner never saw the token itself, so Google is
  // the only way in.
  googleOnly: boolean;
}
