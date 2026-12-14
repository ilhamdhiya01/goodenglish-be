// Tujuan belajar (plan.tujuan in the learner's progress): the ids shared with
// goodenglish-fe const/tujuan.constant.ts — keep them in sync. Stored as
// plain text, so a new goal needs no migration.
export const TUJUAN = ['harian', 'kerja', 'luar-negeri'] as const;
export type Tujuan = (typeof TUJUAN)[number];

export const TUJUAN_LABEL: Record<Tujuan, string> = {
  harian: 'Sehari-hari',
  kerja: 'Untuk kerja',
  'luar-negeri': 'Kerja di luar negeri',
};

export const isTujuan = (v: unknown): v is Tujuan =>
  (TUJUAN as readonly unknown[]).includes(v);

/** What the goal's texts are about, for the Gemini prompts (Bacaan, Menyimak). */
export const TUJUAN_TOPIK: Record<Tujuan, string> = {
  harian:
    'everyday life in Indonesia or abroad: friends, family, food, shopping, travel, hobbies, health',
  kerja:
    'office work: meetings, emails, projects, colleagues, presentations, job interviews',
  'luar-negeri':
    'working and living in another country: the workplace, renting a place, banks, transport, doctors, making friends with locals',
};

/** Prisma filter: content for every goal (goal null) or for this one. */
export const forGoal = (goal: Tujuan) => ({ OR: [{ goal: null }, { goal }] });

/** Drops content for every goal where content for the goal fills the same
 * place (same week and slot, same day), so a learner sees one of them. */
export const preferGoal = <T extends { goal: string | null }>(
  rows: T[],
  place: (r: T) => string,
): T[] => {
  const taken = new Set(rows.filter((r) => r.goal).map(place));
  return rows.filter((r) => r.goal || !taken.has(place(r)));
};
