import { Matches } from 'class-validator';

// The two words of a pair ("ship", "sheep"), in any order: the answer says
// which of them was heard.
export class SttCompareDto {
  @Matches(/^[a-z]{2,20}$/)
  word!: string;

  @Matches(/^[a-z]{2,20}$/)
  other!: string;
}

export class SttComparisonDto {
  /** The word heard; empty when it could be either, or something else. */
  constructor(readonly heard: string) {}
}
