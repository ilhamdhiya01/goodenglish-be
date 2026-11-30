import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { AiRole } from './chat.dto';

// GET /ai/conversations: one row per thread, newest first.
export class AiConversationSummaryDto {
  id!: string;
  title!: string;
  updatedAt!: Date;
  messageCount!: number;

  constructor(partial: Partial<AiConversationSummaryDto>) {
    Object.assign(this, partial);
  }
}

export class AiChatMessageDto {
  id!: string;
  role!: AiRole;
  text!: string;
  // The word card the question came from.
  word?: { word: string; meaning?: string };
  // The Ulang mistake card it came from: that card's right sentence.
  card?: string;
  createdAt!: Date;

  constructor(partial: Partial<AiChatMessageDto>) {
    Object.assign(this, partial);
  }
}

// GET /ai/conversations/:id?before=<message id>: the newest page of
// messages (oldest first), or the page before that message.
export class AiConversationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  before?: string;
}

export class AiConversationDto {
  id!: string;
  title!: string;
  updatedAt!: Date;
  messages!: AiChatMessageDto[];
  // Older messages are left to load.
  hasMore!: boolean;

  constructor(partial: Partial<AiConversationDto>) {
    Object.assign(this, partial);
  }
}
