import type { LevelWire } from '../../common/token/access-enums';
import { LEVEL_TEXT } from '../../common/levels/level-cefr';

export const MIN_WORDS = 40;
export const MAX_WORDS = 160;
export const QUESTIONS = 3;
export const OPTIONS = 4;
// Target length per level (within MIN_WORDS–MAX_WORDS): longer stretches
// of speech as the CEFR level rises (oral comprehension, CV p.48).
export const LEVEL_WORDS: Record<LevelWire, [number, number]> = {
  beginner: [40, 60],
  pre: [60, 80],
  inter: [80, 100],
  upper: [100, 120],
  adv: [120, 160],
};

export type ListeningTypeWire = 'dialog' | 'monolog';

// The app works one item in steps: the gist, details, two phrases whose
// words run together (found by the app from REDUCED below, kept in sync
// with goodenglish-fe lib/helpers/audio-flow.helper.ts), a dictated line,
// then the transcript with notes.
const REDUCED =
  "did you, would you, could you, don't you, want to, going to (+ verb), have to, has to, got to (= have to), let me, give me, kind of, out of, don't know, got you, meet you";

const itemRules = (type: ListeningTypeWire): string =>
  `- ${
    type === 'dialog'
      ? '"speakers": give speaker A and speaker B first names that fit the topic, one woman and one man, each with "name" and "gender" ("f" or "m"). Use the names in the lines only where natural.'
      : '"speakers": only A. For a public announcement the name is "Pengumuman"; for a voice message, the first name of the person speaking. "gender" is "f" or "m".'
  }
- Learners practise hearing words that run together. Use at least two of these phrases naturally, each in a different line: ${REDUCED}. Write them in full (never "gonna", "wanna", "lemme").
- For 1–3 lines, add "note": one useful phrase from that line and its Indonesian meaning, as "phrase = arti" (e.g. "hold something up = menghambat"). No note on the other lines.

Then write exactly ${QUESTIONS} multiple-choice questions in Indonesian about what was SAID, answerable only by listening:
- Question 1 is about the gist: what it is mainly about, or its purpose. Questions 2 and 3 are about details (times, places, reasons, what happens next).
- "question" in simple Indonesian; exactly ${OPTIONS} short "options" in Indonesian (English only for names and numbers), one correct, the others plausible; "answer_index" is the 0-based index of the correct option.
- "explanation_id": 1 short sentence in Indonesian saying why the answer is right, quoting the key English words from the audio.
- "title": a short English title (max 8 words), e.g. "Rina and Dan before the morning meeting".`;

// Menyimak harian: made by the server each day, no week vocabulary. The
// topic turns daily (topicOf); this week's titles keep the angle fresh.
export const dailyInstruction = (
  level: LevelWire,
  type: ListeningTypeWire,
  recent: string[],
  topic: string,
): string =>
  `You write listening-comprehension material for Indonesian learners of English.

Level: ${LEVEL_TEXT[level]}.
Topic: ${topic}.${recent.length ? ` Make it different from these items of this week: ${recent.join('; ')}.` : ''}

Write ONE ${
    type === 'dialog'
      ? 'short, natural dialogue between two people, speaker "A" and speaker "B", taking turns'
      : 'monologue: a public announcement or a voice message, all lines by speaker "A"'
  }.
- ${LEVEL_WORDS[level][0]}–${LEVEL_WORDS[level][1]} words in total across all lines (never under ${MIN_WORDS} or over ${MAX_WORDS}).
- Words and sentences suited to the level. Short sentences. No slang that is hard to hear.
- It is spoken aloud by a text-to-speech voice: write numbers, times and prices so they read naturally, no emojis, no stage directions.
- The English must be correct and natural: learners copy what they hear.
- ${type === 'dialog' ? 'Each line is one turn of 1–2 sentences.' : 'Split the monologue into 3–6 lines of 1–2 sentences each.'}

${itemRules(type)}`;

const SPEAKER_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    gender: { type: 'string', enum: ['f', 'm'] },
  },
  required: ['name', 'gender'],
} as const;

export const GENERATE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    type: { type: 'string', enum: ['dialog', 'monolog'] },
    speakers: {
      type: 'object',
      properties: {
        A: SPEAKER_SCHEMA,
        B: SPEAKER_SCHEMA,
      },
      required: ['A'],
    },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          speaker: { type: 'string', enum: ['A', 'B'] },
          text: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['speaker', 'text'],
      },
    },
    questions: {
      type: 'array',
      minItems: QUESTIONS,
      maxItems: QUESTIONS,
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: {
            type: 'array',
            minItems: OPTIONS,
            maxItems: OPTIONS,
            items: { type: 'string' },
          },
          answer_index: { type: 'integer' },
          explanation_id: { type: 'string' },
        },
        required: ['question', 'options', 'answer_index', 'explanation_id'],
      },
    },
  },
  required: ['title', 'type', 'speakers', 'lines', 'questions'],
} as const;
