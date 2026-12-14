import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { contextBlock } from './ai.prompts';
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
