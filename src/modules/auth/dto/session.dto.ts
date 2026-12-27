import type { TrialInfo } from '../../../common/coba.config';
import {
  LevelWire,
  MenuWire,
  RoleWire,
} from '../../../common/token/access-enums';

// What the frontend gets to decide which tabs/levels to show.
export class SessionDto {
  // Id of the access token: the frontend tags progress saves left on the
  // device with it, so they are never replayed into another token.
  tokenId!: string;
  label!: string;
  role!: RoleWire;
  menus!: MenuWire[];
  levels!: LevelWire[];
  expiresAt!: Date | null;
  // "Wajib lulus ujian untuk naik level".
  requireExam!: boolean;
  // IANA time zone of the learning day (default Asia/Jakarta).
  timeZone!: string;
  // Google account linked for "Masuk dengan Google"; null = none.
  googleEmail!: string | null;
  // Its profile photo URL: the avatar; null = show the initial.
  googlePicture!: string | null;
  // "Coba gratis"; null = not on trial. Once `ended`, only the endpoints
  // marked `endedTrial` still answer.
  trial!: TrialInfo | null;
  // Google is the only way in, so it can't be unlinked in the app.
  googleOnly!: boolean;

  // Public key for "Pengingat belajar" push subscriptions; '' = feature off.
  pushKey!: string;

  // The voice GET /tts speaks with now; the app keeps audio under it.
  ttsVersion!: string;

  constructor(partial: Partial<SessionDto>) {
    Object.assign(this, partial);
  }
}
