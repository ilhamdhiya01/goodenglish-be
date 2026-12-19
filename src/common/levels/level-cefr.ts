import type { LevelWire } from '../token/access-enums';

// The one place each app level meets the CEFR: one level each, never a range
// (reports/Standar level CEFR GoodEnglish.md). Every AI prompt that names the
// learner's level reads it from here, so they all aim at the same level.
export const LEVEL_CEFR: Record<LevelWire, 'A1' | 'A2' | 'B1' | 'B2' | 'C1'> = {
  beginner: 'A1',
  pre: 'A2',
  inter: 'B1',
  upper: 'B2',
  adv: 'C1',
};

export const LEVEL_LABEL: Record<LevelWire, string> = {
  beginner: 'Beginner',
  pre: 'Pre-intermediate',
  inter: 'Intermediate',
  upper: 'Upper-intermediate',
  adv: 'Advanced',
};

/** "Pre-intermediate (CEFR A2)"; anything else is returned as is. */
export const levelPromptName = (level: string): string =>
  level in LEVEL_CEFR
    ? `${LEVEL_LABEL[level as LevelWire]} (CEFR ${LEVEL_CEFR[level as LevelWire]})`
    : level;

// The level line of the generating prompts (roleplay, listening, reading,
// word lookup), worded after the CEFR Companion Volume descriptors.
export const LEVEL_TEXT: Record<LevelWire, string> = {
  beginner: `${levelPromptName('beginner')}: very common everyday words and basic phrases about familiar, concrete things, short simple sentences, present tense where possible`,
  pre: `${levelPromptName('pre')}: common words for simple, routine everyday topics, simple sentences, everyday phrasal verbs`,
  inter: `${levelPromptName('inter')}: clear standard English on familiar everyday and work topics, some common idioms, avoid rare words`,
  upper: `${levelPromptName('upper')}: natural, fluent English on concrete and abstract topics as used at work, idioms are fine`,
  adv: `${levelPromptName('adv')}: fluent, spontaneous English on complex and abstract topics, a wide range of idiomatic and colloquial expressions, shifts of register (formal, diplomatic, casual), implied meaning`,
};
