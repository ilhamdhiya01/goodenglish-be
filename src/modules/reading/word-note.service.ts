import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ThinkingLevel } from '@google/genai';

import { assertLevelOpen } from '../../common/levels/effective-levels';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LEVEL_WIRE, levelFromDb } from '../../common/token/access-enums';
import type { AccessContext } from '../../common/types/access-context';
import type { Prisma, WordNoteShared } from '../../generated/prisma/client';
import { GeminiJsonService } from '../ai/gemini-json.service';
import { SttRateLimiter } from '../stt/stt.service';
import {
  UpdateWordNoteDto,
  WordNoteDto,
  WordNoteRequestDto,
  WordNoteResultDto,
} from './dto/word-note.dto';
import { WordMeaningQueryDto } from './dto/reading.dto';
import { parseWordNote, type WordNoteBody } from './reading.parse';
import { WORD_NOTE_SCHEMA, wordNoteInstruction } from './reading.prompts';
import { assertReading } from './reading.service';
import { LOOKUPS_PER_MIN } from './word-lookup.service';

type Row = WordNoteShared;

const toDto = (r: Row) =>
  new WordNoteDto({
    id: r.id,
    lemma: r.lemma,
    meaningId: r.meaningId,
    level: levelFromDb(r.level),
    needsNote: r.needsNote,
    note: (r.note as WordNoteBody | null) ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  });

// An admin's note, in the stored shape: kept only when it has a core.
const cleanNote = (n: WordNoteBody): WordNoteBody | null => {
  const s = (v: unknown, max: number) =>
    typeof v === 'string' ? v.trim().slice(0, max) : '';
  const rows = (v: unknown, n2: number, len: number) =>
    (Array.isArray(v) ? v : [])
      .filter(Array.isArray)
      .map((x: unknown[]) => x.slice(0, n2).map((y) => s(y, len)))
      .filter((x) => x.length === n2 && x[0] && x[1]);
  const core = s(n.core, 1200);
  if (!core) return null;
  return {
    core,
    forms: rows(n.forms, 2, 200).slice(0, 4) as [string, string][],
    use: rows(n.use, 2, 200).slice(0, 3) as [string, string][],
    traps: rows(n.traps, 3, 200).slice(0, 2) as [string, string, string][],
  };
};

// The explanation of a word a learner saves from Bacaan: Gemini once per
// (lemma, meaning, level), then the saved answer for everyone. Uncached
// requests share the tap-a-word rate limit per token.
@Injectable()
export class WordNoteService {
  readonly limiter = new SttRateLimiter(LOOKUPS_PER_MIN);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gemini: GeminiJsonService,
  ) {}

  async note(
    access: AccessContext,
    dto: WordNoteRequestDto,
  ): Promise<WordNoteResultDto> {
    assertReading(access);
    await assertLevelOpen(this.prisma, access, dto.level);
    const lemma = dto.lemma.trim().toLowerCase().replace(/’/g, "'");
    const meaningId = dto.meaningId.trim();
    const level = LEVEL_WIRE[dto.level];
    const key = { lemma_meaningId_level: { lemma, meaningId, level } };

    const hit = await this.prisma.wordNoteShared.findUnique({ where: key });
    if (hit)
      return new WordNoteResultDto({
        needsNote: hit.needsNote,
        note: hit.needsNote
          ? ((hit.note as WordNoteBody | null) ?? null)
          : null,
        cached: true,
      });

    if (!this.limiter.take(access.tokenId))
      throw new HttpException(
        { field: '', message: 'lookup_rate_limited' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    let found: ReturnType<typeof parseWordNote>;
    try {
      const sentence = dto.sentence?.trim();
      const raw = await this.gemini.generate(
        wordNoteInstruction(dto.level),
        [
          {
            role: 'user',
            parts: [
              {
                text: `Word: "${lemma}"\nMeaning in the text: "${meaningId}"${sentence ? `\nSentence: "${sentence}"` : ''}`,
              },
            ],
          },
        ],
        WORD_NOTE_SCHEMA,
        {
          thinking: ThinkingLevel.MINIMAL,
          maxOutputTokens: 1024,
          temperature: 0.3,
          timeoutMs: 30_000,
        },
      );
      found = parseWordNote(raw);
    } catch (err) {
      throw this.gemini.failed(err);
    }
    // upsert: two learners may save the same new word at once.
    const saved = await this.prisma.wordNoteShared.upsert({
      where: key,
      create: {
        lemma,
        meaningId,
        level,
        needsNote: found.needsNote,
        note: found.note
          ? (found.note as unknown as Prisma.InputJsonObject)
          : undefined,
      },
      update: {},
    });
    return new WordNoteResultDto({
      needsNote: saved.needsNote,
      note: (saved.note as WordNoteBody | null) ?? null,
      cached: false,
    });
  }

  // Admin › Bacaan › Penjelasan kata: newest first.
  async adminList(q: WordMeaningQueryDto): Promise<WordNoteDto[]> {
    const rows = await this.prisma.wordNoteShared.findMany({
      where: {
        ...(q.level ? { level: LEVEL_WIRE[q.level] } : {}),
        ...(q.q?.trim()
          ? { lemma: { startsWith: q.q.trim().toLowerCase() } }
          : {}),
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: 200,
    });
    return rows.map(toDto);
  }

  async adminUpdate(id: string, dto: UpdateWordNoteDto): Promise<WordNoteDto> {
    await this.mustExist(id);
    const note = dto.note === undefined ? undefined : cleanNote(dto.note);
    if (dto.note !== undefined && !note && dto.needsNote !== false)
      throw new UnprocessableEntityException({
        field: 'note',
        message: 'word_note_empty',
      });
    const row = await this.prisma.wordNoteShared.update({
      where: { id },
      data: {
        ...(dto.needsNote !== undefined ? { needsNote: dto.needsNote } : {}),
        // needsNote=false keeps the old text, but it is never served.
        ...(note ? { note: note as unknown as Prisma.InputJsonObject } : {}),
      },
    });
    return toDto(row);
  }

  // Removing a note: the next save asks Gemini again.
  async adminRemove(id: string): Promise<void> {
    await this.mustExist(id);
    await this.prisma.wordNoteShared.delete({ where: { id } });
  }

  private async mustExist(id: string) {
    const row = await this.prisma.wordNoteShared.findUnique({ where: { id } });
    if (!row)
      throw new NotFoundException({
        field: 'id',
        message: 'word_note_not_found',
      });
  }
}
