import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { assertLevelOpen } from '../../common/levels/effective-levels';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LEVEL_WIRE, levelFromDb } from '../../common/token/access-enums';
import type { AccessContext } from '../../common/types/access-context';
import type { SharedWord } from '../../generated/prisma/client';
import { Menu } from '../../generated/prisma/enums';
import {
  AdminSharedWordQueryDto,
  CreateSharedWordDto,
  SharedWordDto,
  UpdateSharedWordDto,
} from './dto/shared-word.dto';
import type { WordNoteBody } from './reading.parse';
import { WordNoteService } from './word-note.service';

// Both or neither: one form alone is not a verb's forms.
const forms = (v2?: string, v3?: string) => {
  const a = (v2 ?? '').trim().toLowerCase();
  const b = (v3 ?? '').trim().toLowerCase();
  return a && b ? { v2: a, v3: b } : { v2: '', v3: '' };
};

// Words an admin adds from Bacaan for every learner of a level. Learners
// see them in Kosakata ("Dari bacaan") and Ulang; they count for nothing.
@Injectable()
export class SharedWordService {
  private readonly logger = new Logger(SharedWordService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notes: WordNoteService,
  ) {}

  // Kosakata / Ulang: one open level's shared words, with their notes.
  async list(
    access: AccessContext,
    level: SharedWordDto['level'],
  ): Promise<SharedWordDto[]> {
    if (
      !access.menus.includes(Menu.VOCAB) &&
      !access.menus.includes(Menu.REVIEW)
    )
      throw new ForbiddenException({ field: '', message: 'vocab_not_allowed' });
    await assertLevelOpen(this.prisma, access, level);
    const rows = await this.prisma.sharedWord.findMany({
      where: { level: LEVEL_WIRE[level] },
      orderBy: { createdAt: 'asc' },
    });
    return this.withNotes(rows);
  }

  async adminList(q: AdminSharedWordQueryDto): Promise<SharedWordDto[]> {
    const rows = await this.prisma.sharedWord.findMany({
      where: q.level ? { level: LEVEL_WIRE[q.level] } : {},
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return this.withNotes(rows);
  }

  async create(
    access: AccessContext,
    dto: CreateSharedWordDto,
  ): Promise<SharedWordDto> {
    const en = dto.en.trim().toLowerCase().replace(/’/g, "'");
    const meaningId = dto.meaningId.trim();
    const level = LEVEL_WIRE[dto.level];
    const dup = await this.prisma.sharedWord.findUnique({
      where: { level_en_meaningId: { level, en, meaningId } },
    });
    if (dup)
      throw new ConflictException({
        field: 'en',
        message: 'shared_word_exists',
      });
    const row = await this.prisma.sharedWord.create({
      data: {
        level,
        type: dto.type,
        en,
        meaningId,
        pron: (dto.pron ?? '').trim(),
        example: (dto.example ?? '').trim(),
        ...forms(dto.v2, dto.v3),
        source: (dto.source ?? '').trim(),
        createdBy: access.label,
      },
    });
    // The explanation, written once and shared (failure only leaves it out).
    await this.notes
      .note(access, {
        lemma: en,
        meaningId,
        level: dto.level,
        sentence: row.example || undefined,
      })
      .catch((err: unknown) =>
        this.logger.warn(
          `No note for shared word "${en}": ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    const [out] = await this.withNotes([row]);
    return out;
  }

  async update(id: string, dto: UpdateSharedWordDto): Promise<SharedWordDto> {
    await this.mustExist(id);
    const row = await this.prisma.sharedWord.update({
      where: { id },
      data: {
        ...(dto.meaningId !== undefined
          ? { meaningId: dto.meaningId.trim() }
          : {}),
        ...(dto.pron !== undefined ? { pron: dto.pron.trim() } : {}),
        ...(dto.v2 !== undefined || dto.v3 !== undefined
          ? forms(dto.v2, dto.v3)
          : {}),
      },
    });
    const [out] = await this.withNotes([row]);
    return out;
  }

  // Learners' progress on it stays, unused (Ulang skips missing words).
  async remove(id: string): Promise<void> {
    await this.mustExist(id);
    await this.prisma.sharedWord.delete({ where: { id } });
  }

  private async withNotes(rows: SharedWord[]): Promise<SharedWordDto[]> {
    const notes = rows.length
      ? await this.prisma.wordNoteShared.findMany({
          where: {
            OR: rows.map((r) => ({
              lemma: r.en,
              meaningId: r.meaningId,
              level: r.level,
            })),
          },
        })
      : [];
    const noteOf = (r: SharedWord) => {
      const n = notes.find(
        (x) =>
          x.lemma === r.en &&
          x.meaningId === r.meaningId &&
          x.level === r.level,
      );
      return n?.needsNote ? ((n.note as WordNoteBody | null) ?? null) : null;
    };
    return rows.map(
      (r) =>
        new SharedWordDto({
          id: r.id,
          level: levelFromDb(r.level),
          type: r.type,
          en: r.en,
          pron: r.pron,
          meaningId: r.meaningId,
          example: r.example,
          v2: r.v2,
          v3: r.v3,
          source: r.source,
          note: noteOf(r),
          createdBy: r.createdBy,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }),
    );
  }

  private async mustExist(id: string) {
    const row = await this.prisma.sharedWord.findUnique({ where: { id } });
    if (!row)
      throw new NotFoundException({
        field: 'id',
        message: 'shared_word_not_found',
      });
  }
}
