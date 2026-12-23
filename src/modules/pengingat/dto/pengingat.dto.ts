import { Type } from 'class-transformer';
import {
  IsDefined,
  IsInt,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

// The server posts to this URL, so only the browsers' own push services are
// accepted (Chrome/Edge/Android, Firefox, Safari, old Edge): never an
// address inside the Compose network. Google uses more than one host
// (fcm.googleapis.com, jmt17.google.com).
const PUSH_SERVICE =
  /^https:\/\/([a-z0-9.-]+\.google(?:apis)?\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\/[^\s\\]+$/;
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export class PushKeysDto {
  @Matches(BASE64URL)
  @MaxLength(200)
  p256dh!: string;

  @Matches(BASE64URL)
  @MaxLength(100)
  auth!: string;
}

export class PutPengingatDto {
  @Matches(PUSH_SERVICE, { message: 'push_bad_endpoint' })
  @MaxLength(1024)
  endpoint!: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => PushKeysDto)
  keys!: PushKeysDto;

  @IsInt()
  @Min(0)
  @Max(23)
  hour!: number;
}
