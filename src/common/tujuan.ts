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
