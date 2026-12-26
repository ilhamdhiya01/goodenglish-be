// GET /auth/trial: the receipt on the trial's last screen.
export class TrialSummaryDto {
  /** Words marked as known. */
  words!: number;
  /** Main peran sessions with at least one answer. */
  talks!: number;
  /** Sentences corrected ("Buku kesalahanku"). */
  corrections!: number;

  constructor(partial: Partial<TrialSummaryDto>) {
    Object.assign(this, partial);
  }
}
