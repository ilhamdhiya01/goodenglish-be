import {
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  startHourly,
  thisWeek,
  thisWeekStart,
} from '../../common/daily-content';
import { assertLevelOpen } from '../../common/levels/effective-levels';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  LEVEL_WIRE,
  LEVEL_WIRE_VALUES,
  levelFromDb,
  type LevelWire,
} from '../../common/token/access-enums';
import type { AccessContext } from '../../common/types/access-context';
import {
  TUJUAN,
  forGoal,
  isTujuan,
  preferGoal,
  topicOf,
  type Tujuan,
} from '../../common/tujuan';
import { Menu } from '../../generated/prisma/enums';
import type { ListeningItem, Prisma } from '../../generated/prisma/client';
import { jakartaDay } from '../ai/ai-quota.service';
import { GeminiJsonService } from '../ai/gemini-json.service';
import {
  AdminListQueryDto,
  ListeningItemDto,
  UpdateListeningDto,
} from './dto/listening.dto';
import {
  ListeningContentError,
  parseGenerated,
  validateContent,
  type ListeningContent,
} from './listening.parse';
import { GENERATE_SCHEMA, dailyInstruction } from './listening.prompts';

export const assertListening = (access: AccessContext): void => {
  if (!access.menus.includes(Menu.LISTENING)) {
    throw new ForbiddenException({
      field: '',
      message: 'listening_not_allowed',
    });
  }
};

const toDto = (i: ListeningItem) =>
  new ListeningItemDto({
    id: i.id,
    level: levelFromDb(i.level),
    week: i.week,
    status: i.status === 'PUBLISHED' ? 'published' : 'draft',
    type: i.type === 'MONOLOG' ? 'monolog' : 'dialog',
    title: i.title,
    lines: i.lines as unknown as ListeningItemDto['lines'],
    questions: i.questions as unknown as ListeningItemDto['questions'],
    speakers: (i.speakers ?? null) as unknown as ListeningItemDto['speakers'],
    wordCount: i.wordCount,
    createdBy: i.createdBy,
    publishedAt: i.publishedAt,
    day: i.day.toISOString().slice(0, 10),
    goal: isTujuan(i.goal) ? i.goal : null,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
  });

const contentData = (c: ListeningContent) => ({
  title: c.title,
  type: c.type === 'monolog' ? ('MONOLOG' as const) : ('DIALOG' as const),
  lines: c.lines as unknown as Prisma.InputJsonValue,
  questions: c.questions as unknown as Prisma.InputJsonValue,
  wordCount: c.wordCount,
  // Older items have none; editing never adds or drops them.
  ...(c.speakers
    ? { speakers: c.speakers as unknown as Prisma.InputJsonValue }
    : {}),
});

// Menyimak: the server makes the items each day (generateDaily); admins
// edit, hide or delete them; learners see this week's published items.
@Injectable()
export class ListeningService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ListeningService.name);

  // Materials are always made by Gemini (too long for the Mac's Ollama).
  // Without a key: skip, logged once instead of every hour.
  private warnedNoKey = false;
  private noKey(): void {
    if (this.warnedNoKey) return;
    this.warnedNoKey = true;
    this.logger.warn('Menyimak harian dilewati: belum ada key Gemini');
  }
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gemini: GeminiJsonService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = startHourly(() => this.generateDaily(), this.logger);
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  // Learner: published items of one level the token may open.
  async listPublished(
    access: AccessContext,
    level: LevelWire,
    goal: Tujuan = 'harian',
  ): Promise<ListeningItemDto[]> {
    assertListening(access);
    await assertLevelOpen(this.prisma, access, level);
    const lvl = LEVEL_WIRE[level];
    const items = await this.prisma.listeningItem.findMany({
      where: {
        level: lvl,
        status: 'PUBLISHED',
        AND: [thisWeek(), forGoal(goal)],
      },
      orderBy: [{ day: 'asc' }, { publishedAt: 'asc' }],
    });
    // An item for the goal replaces the one for every goal of the same day
    // and type, as Bacaan does per day.
    return preferGoal(items, (i) => `${i.day.toISOString()}|${i.type}`).map(
      toDto,
    );
  }

  async adminList(q: AdminListQueryDto): Promise<ListeningItemDto[]> {
    const items = await this.prisma.listeningItem.findMany({
      where: {
        ...(q.level ? { level: LEVEL_WIRE[q.level] } : {}),
        ...(q.status
          ? { status: q.status === 'published' ? 'PUBLISHED' : 'DRAFT' }
          : {}),
      },
      orderBy: [{ level: 'asc' }, { day: 'desc' }, { createdAt: 'asc' }],
    });
    return items.map(toDto);
  }

  // Menyimak harian: one dialog and one monolog per level for today (WIB),
  // published without review; admins can still hide or delete. Days before
  // this week's Monday are deleted first, with or without a Gemini key.
  async generateDaily(): Promise<void> {
    const { count } = await this.prisma.listeningItem.deleteMany({
      where: { day: { lt: thisWeekStart() } },
    });
    if (count) this.logger.log(`Menyimak minggu lalu dihapus: ${count}`);
    if (!(await this.gemini.hasGemini())) return this.noKey();
    const day = jakartaDay();
    for (const level of LEVEL_WIRE_VALUES)
      for (const goal of TUJUAN) await this.daily(level, goal, day);
  }

  // One level and goal, a dialog and a monolog; each skipped when there.
  private async daily(level: LevelWire, goal: Tujuan, day: Date) {
    for (const type of ['dialog', 'monolog'] as const) {
      const dbType = type === 'dialog' ? 'DIALOG' : 'MONOLOG';
      const has = await this.prisma.listeningItem.findFirst({
        where: { level: LEVEL_WIRE[level], goal, day, type: dbType },
        select: { id: true },
      });
      if (has) continue;
      const recent = await this.prisma.listeningItem.findMany({
        where: { level: LEVEL_WIRE[level], goal, ...thisWeek() },
        orderBy: { day: 'desc' },
        take: 14,
        select: { title: true },
      });
      const ask = async () => {
        const content = parseGenerated(
          await this.gemini.generate(
            dailyInstruction(
              level,
              type,
              recent.map((r) => r.title),
              // The monologue takes the topic half a round further on.
              topicOf(goal, day, type === 'dialog' ? 0 : 14),
            ),
            [{ role: 'user', parts: [{ text: 'Write the item now.' }] }],
            GENERATE_SCHEMA,
            { geminiOnly: true },
          ),
          type,
        );
        // The day's slot is per type: the other one would never be filled.
        if (content.type !== type) throw new Error(`got a ${content.type}`);
        return content;
      };
      try {
        const content = await ask().catch((err: unknown) => {
          if (err instanceof HttpException) throw err;
          return ask();
        });
        await this.prisma.listeningItem.create({
          data: {
            level: LEVEL_WIRE[level],
            week: 0,
            day,
            goal,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            createdBy: 'Otomatis',
            ...contentData(content),
          },
        });
      } catch (err) {
        // Another process made it first (unique level + day + type).
        if ((err as { code?: unknown } | null)?.code === 'P2002') continue;
        this.logger.warn(
          `Menyimak harian ${level} ${goal} ${type}: ${String(err)}`,
        );
      }
    }
  }

  // Editing keeps who made the item (createdBy).
  async update(id: string, dto: UpdateListeningDto): Promise<ListeningItemDto> {
    const cur = await this.findOrThrow(id);
    const current = toDto(cur);
    let content: ListeningContent;
    try {
      content = validateContent({
        title: dto.title ?? current.title,
        type: dto.type ?? current.type,
        lines: dto.lines ?? current.lines,
        questions: (dto.questions ?? current.questions).map((q) => ({
          question: q.question,
          options: q.options,
          answer_index: q.answerIndex,
          explanation_id: q.explanationId,
        })),
        speakers: current.speakers,
      });
    } catch (err) {
      if (err instanceof ListeningContentError) {
        throw new UnprocessableEntityException({
          field: '',
          message: err.code,
        });
      }
      throw err;
    }
    const item = await this.prisma.listeningItem.update({
      where: { id },
      data: contentData(content),
    });
    return toDto(item);
  }

  async setPublished(
    id: string,
    published: boolean,
  ): Promise<ListeningItemDto> {
    await this.findOrThrow(id);
    const item = await this.prisma.listeningItem.update({
      where: { id },
      data: published
        ? { status: 'PUBLISHED', publishedAt: new Date() }
        : { status: 'DRAFT', publishedAt: null },
    });
    return toDto(item);
  }

  async remove(id: string): Promise<void> {
    await this.findOrThrow(id);
    await this.prisma.listeningItem.delete({ where: { id } });
  }

  private async findOrThrow(id: string): Promise<ListeningItem> {
    const item = await this.prisma.listeningItem.findUnique({ where: { id } });
    if (!item) {
      throw new NotFoundException({
        field: 'id',
        message: 'listening_not_found',
      });
    }
    return item;
  }
}
