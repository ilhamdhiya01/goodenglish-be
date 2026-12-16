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

// What the goal's texts are about, for the Gemini prompts (Bacaan,
// Menyimak). One topic a day, in turn: the old days are deleted, so their
// titles can't keep topics from repeating.
export const TUJUAN_TOPIK: Record<Tujuan, readonly string[]> = {
  harian: [
    'cooking a family recipe',
    'shopping at a traditional market',
    'planning a weekend trip',
    'a visit to the doctor',
    'meeting an old friend',
    'a birthday celebration',
    'taking care of a pet',
    'a new hobby',
    'moving to a new house',
    'a problem with online shopping',
    'healthy habits and exercise',
    'a day at the beach',
    'public transport in the city',
    'a wedding invitation',
    'learning to drive',
    'a favourite film or series',
    'eating at a new restaurant',
    'a rainy day and floods',
    'visiting grandparents in the village',
    'buying a new phone',
    'a school reunion',
    'a neighbour asking for help',
    'saving money for something special',
    'a trip to the mountains',
    'cleaning and fixing things at home',
    'a holiday like Lebaran or New Year',
    'a sports match with friends',
    'getting lost and asking for directions',
  ],
  kerja: [
    'preparing for a team meeting',
    'writing an email to a client',
    'a job interview',
    'the first day at a new job',
    'a project deadline',
    'asking a colleague for help',
    'giving a presentation',
    'a problem with a delivery',
    'planning a work trip',
    'a customer complaint',
    'asking for a day off',
    'training a new colleague',
    'a video call with another office',
    'a misunderstanding at work',
    'organising an office event',
    'a performance review',
    'ordering supplies for the office',
    'a technical problem with a computer',
    'negotiating a price with a supplier',
    'working from home',
    'a lunch with colleagues',
    'reporting progress to a manager',
    'a change in the schedule',
    'welcoming a visitor to the office',
    'applying for a promotion',
    'safety rules at the workplace',
    'a busy day at the front desk',
    'saying goodbye to a colleague who is leaving',
  ],
  'luar-negeri': [
    'renting a room abroad',
    'opening a bank account',
    'the first day at a workplace abroad',
    'taking the train or bus in a new city',
    'seeing a doctor abroad',
    'buying groceries in a foreign supermarket',
    'making friends with local neighbours',
    'a visa or work permit appointment',
    'sending money home',
    'a problem with the landlord',
    'cooking Indonesian food abroad',
    'asking a supervisor about the work schedule',
    'safety training at a factory',
    'getting a local SIM card',
    'the weather and seasons abroad',
    'a festival in the new country',
    'calling family in Indonesia',
    'reading a pay slip',
    'finding a place to pray',
    'joining a community of Indonesians abroad',
    'an accident at work and what to do',
    'shopping for winter clothes',
    'a day off exploring the city',
    'understanding local customs and manners',
    'a misunderstanding because of the language',
    'going to the post office',
    'a health check for work',
    'planning a trip home',
  ],
};

/** The topic of a WIB day for one goal; `shift` gives another one the same
 * day (so the dialogue, the monologue and the reading text differ). */
export const topicOf = (goal: Tujuan, day: Date, shift = 0): string => {
  const list = TUJUAN_TOPIK[goal];
  const n = Math.floor(day.getTime() / 86_400_000) + shift;
  return list[((n % list.length) + list.length) % list.length];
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
