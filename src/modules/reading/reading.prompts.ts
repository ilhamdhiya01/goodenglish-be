import type { LevelWire } from '../../common/token/access-enums';
import { LEVEL_TEXT } from '../../common/levels/level-cefr';

export type SlotWire = 'A' | 'B';

/** Word range per slot (product spec). */
export const SLOT_WORDS: Record<SlotWire, [number, number]> = {
  A: [150, 200],
  B: [200, 300],
};
export const MIN_TARGET_WORDS = 8;

// Bacaan harian: made by the server each day, no week vocabulary. Length is
// a guide only (no warnings). The topic turns daily (topicOf); this week's
// titles keep the angle fresh.
export const dailyInstruction = (
  level: LevelWire,
  recent: string[],
  topic: string,
): string =>
  `You write a short graded reading text for Indonesian learners of English.

Level: ${LEVEL_TEXT[level]}.
Topic: something interesting about ${topic}.${recent.length ? ` Make it different from these texts of this week: ${recent.join('; ')}.` : ''}

- About 150–250 words in 4–6 paragraphs, 3–5 sentences each.
- Words and sentences suited to the level; the English must be correct and natural.
- "target_words_used": an empty array.
- "paragraphs": each item has "en" (the English paragraph) and "id" (a natural Indonesian translation of that paragraph).
- "glossary": words in the text that may be hard at this level (at most 10), each with "meaning_id" (short Indonesian meaning in this context).
- "mcq": exactly 3 comprehension questions in simple English, each with 4 different "options", "answer_index" (0-based) and "explanation_id" (Indonesian, quoting the text).
- "true_false": one "statement" about the text, boolean "answer", "explanation_id" (Indonesian).
- "find_word": "prompt_id" in Indonesian ("Temukan kata di teks yang artinya …") and "answer_word": that word exactly as it appears in the text.
- "title": short English title (max 6 words).`;

const str = { type: 'string' } as const;

export const GENERATE_SCHEMA = {
  type: 'object',
  properties: {
    title: str,
    paragraphs: {
      type: 'array',
      items: {
        type: 'object',
        properties: { en: str, id: str },
        required: ['en', 'id'],
      },
    },
    target_words_used: { type: 'array', items: str },
    glossary: {
      type: 'array',
      items: {
        type: 'object',
        properties: { word: str, meaning_id: str },
        required: ['word', 'meaning_id'],
      },
    },
    mcq: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: {
        type: 'object',
        properties: {
          question: str,
          options: { type: 'array', items: str, minItems: 4, maxItems: 4 },
          answer_index: { type: 'integer' },
          explanation_id: str,
        },
        required: ['question', 'options', 'answer_index', 'explanation_id'],
      },
    },
    true_false: {
      type: 'object',
      properties: {
        statement: str,
        answer: { type: 'boolean' },
        explanation_id: str,
      },
      required: ['statement', 'answer', 'explanation_id'],
    },
    find_word: {
      type: 'object',
      properties: { prompt_id: str, answer_word: str },
      required: ['prompt_id', 'answer_word'],
    },
  },
  required: [
    'title',
    'paragraphs',
    'target_words_used',
    'glossary',
    'mcq',
    'true_false',
    'find_word',
  ],
} as const;

// Tap-a-word lookup for a word that is in neither Kosakata nor the glossary.
export const lookupInstruction = (level: LevelWire) =>
  `You explain one English word to an Indonesian learner (${LEVEL_TEXT[level]}) who tapped it while reading.
Return its dictionary form ("lemma", e.g. "went" → "go", "studies" → "study"), a short Indonesian meaning that fits the sentence ("meaning_id", max 8 words, no explanation), a simple pronunciation guide written with Indonesian spelling, not IPA ("pron", e.g. "kə-MYUT" for commute, "WENT" for went), and, only when the word is used as a verb in the sentence, the past simple and past participle of the lemma ("v2", "v3", e.g. "go" → "went", "gone"; "lift" → "lifted", "lifted"). When it is not a verb there (e.g. "take the lift"), "v2" and "v3" are empty strings.`;

export const LOOKUP_SCHEMA = {
  type: 'object',
  properties: {
    lemma: { type: 'string' },
    meaning_id: { type: 'string' },
    pron: { type: 'string' },
    v2: { type: 'string' },
    v3: { type: 'string' },
  },
  required: ['lemma', 'meaning_id', 'pron', 'v2', 'v3'],
} as const;

// Explanation of a word a learner saved from Bacaan. The criteria are spelled
// out so plain words consistently get none (Dec 2026 plan).
export const wordNoteInstruction = (level: LevelWire) =>
  `You write a short explanation of one English word for an Indonesian learner (${LEVEL_TEXT[level]}) who saved it while reading. You get the word's dictionary form, its Indonesian meaning in that text, and the sentence.
First decide "needs_note":
- true when at least one holds: the word has several common meanings; Indonesian learners often misuse it (false friend, fixed preposition, confused with a similar word); its forms are irregular; it is a collocation, phrasal verb or idiom.
- false for a plain concrete noun or any word whose single meaning is already clear from the translation (e.g. "apple", "table"). Then leave every other field empty.
When true, write in plain, friendly Indonesian, in full sentences, at the learner's level:
- "core": 2 to 4 sentences: what it means in this sense, when it is used, and how it differs from similar words.
- "forms": up to 4 items: verb forms, common collocations or phrasal verbs with this word ("en"), each with its Indonesian meaning ("id").
- "use": 2 or 3 natural example sentences in American English ("en"), each with its Indonesian translation ("id").
- "traps": up to 2 mistakes Indonesian learners really make: the wrong sentence, the right sentence, and a short Indonesian reason. Leave empty when there is none.`;

export const WORD_NOTE_SCHEMA = {
  type: 'object',
  properties: {
    needs_note: { type: 'boolean' },
    core: { type: 'string' },
    forms: {
      type: 'array',
      items: {
        type: 'object',
        properties: { en: { type: 'string' }, id: { type: 'string' } },
        required: ['en', 'id'],
      },
    },
    use: {
      type: 'array',
      items: {
        type: 'object',
        properties: { en: { type: 'string' }, id: { type: 'string' } },
        required: ['en', 'id'],
      },
    },
    traps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          wrong: { type: 'string' },
          right: { type: 'string' },
          why: { type: 'string' },
        },
        required: ['wrong', 'right', 'why'],
      },
    },
  },
  required: ['needs_note', 'core', 'forms', 'use', 'traps'],
} as const;
