import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import {
  cardLine,
  chatInstruction,
  contextBlock,
  withCardContext,
} from './ai.prompts';
import { AiContextDto } from './dto/ai-context.dto';

describe('contextBlock', () => {
  it('names the learning goal so examples follow it', () => {
    expect(contextBlock({ tujuan: 'kerja' })).toContain(
      'Tujuan belajar: Untuk kerja.',
    );
    expect(contextBlock({ level: 'pre' })).not.toContain('Tujuan belajar');
  });

  it('rejects a goal id the app does not know', () => {
    const dto = plainToInstance(AiContextDto, { tujuan: 'ujian' });
    expect(validateSync(dto).map((e) => e.property)).toEqual(['tujuan']);
  });
});

describe('withCardContext', () => {
  const thread = [
    { role: 'user', parts: [{ text: 'test' }] },
    { role: 'model', parts: [{ text: 'Halo!' }] },
    { role: 'user', parts: [{ text: 'ini maksudnya apa' }] },
  ];

  it("puts the open card before the learner's last message only", () => {
    const out = withCardContext(thread, {
      word: 'grumpy',
      meaning: 'pemarah',
    });
    const last = out[2].parts![0].text!;
    expect(last).toMatch(/^\[Konteks aplikasi/);
    expect(last).toContain('"grumpy"');
    expect(last).toContain('pemarah');
    expect(last.endsWith('\n\nini maksudnya apa')).toBe(true);
    expect(out[0].parts![0].text).toBe('test');
    expect(out[1].parts![0].text).toBe('Halo!');
  });

  it('points at an Ulang mistake card by its sentence', () => {
    const out = withCardContext(thread, {
      mistake: 'Salah: She go … Benar: She goes …',
      card: 'She goes to school.',
    });
    expect(out[2].parts![0].text).toContain('"She goes to school."');
  });

  it('leaves the thread as it is without a card, and never edits the input', () => {
    expect(withCardContext(thread, { level: 'pre' })).toEqual(thread);
    expect(withCardContext(thread, undefined)).toEqual(thread);
    withCardContext(thread, { word: 'grumpy' });
    expect(thread[2].parts[0].text).toBe('ini maksudnya apa');
  });

  it("tells the spelling check that the card line isn't the learner's", () => {
    expect(chatInstruction()).toContain('[Konteks aplikasi');
  });
});

describe('the card example', () => {
  const card = {
    word: 'settle',
    meaning: 'menyelesaikan (masalah)',
    wordType: 'kata kerja',
    example: 'They settled the dispute out of court.',
    exampleId: 'Mereka menyelesaikan sengketa itu di luar pengadilan.',
  };

  it('goes into the system instruction with the sense to explain first', () => {
    const block = contextBlock(card);
    expect(block).toContain('Contoh di kartu: They settled the dispute');
    expect(block).toContain('Mereka menyelesaikan sengketa');
    expect(block).toContain('kata kerja');
    expect(block).toContain('arti yang dipakai di contoh kartu');
  });

  it("goes into the line before the learner's message", () => {
    const line = cardLine(card);
    expect(line).toContain('They settled the dispute out of court.');
    expect(line).toContain('kata kerja');
  });

  it('is length-capped like the other card fields', () => {
    const long = plainToInstance(AiContextDto, { example: 'a'.repeat(301) });
    expect(validateSync(long).map((e) => e.property)).toEqual(['example']);
    const ok = plainToInstance(AiContextDto, card);
    expect(validateSync(ok)).toEqual([]);
  });
});
