import { blocksOn, dayCounts, streakOf } from '../admin/learner-overview';

/** Days away that still get a reminder; then one goodbye on day PAMIT. */
const ABSEN_MAKS = 3;
const PAMIT = 7;

export interface Pesan {
  title: string;
  body: string;
}

/**
 * Today's reminder from the plan's day records, or null: the day already
 * counts for the streak, or the learner has been away too long to keep
 * asking. `mulai` = the day the reminder was turned on, so someone who
 * turns it on after a long break is reminded from there.
 */
export const pesanPengingat = (
  planDays: Record<string, unknown>,
  today: number,
  mulai: number,
): Pesan | null => {
  if (dayCounts(planDays, today)) return null;
  let aktif = today;
  while (aktif > mulai && blocksOn(planDays, aktif) === 0) aktif--;
  const absen = today - aktif;
  if (absen === PAMIT)
    return {
      title: 'Gegi berhenti ngingetin dulu, ya',
      body: 'Progresmu tetap aman. Pengingat jalan lagi begitu kamu belajar.',
    };
  if (absen > ABSEN_MAKS) return null;

  const streak = streakOf(planDays, today);
  return {
    title:
      streak > 0
        ? `Streak ${streak} harimu belum aman hari ini`
        : 'Belajar sebentar, yuk',
    // Never "one step is enough": weekdays need up to four for the streak.
    body:
      blocksOn(planDays, today) > 0
        ? 'Langkah hari ini belum selesai. Tinggal lanjut, yuk.'
        : 'Mulai dari satu langkah dulu, yuk.',
  };
};
