import type { RoleplayContextDto } from './dto/roleplay.dto';
import {
  HELP_MAX_WORDS,
  helpInstruction,
  turnInstruction,
} from './roleplay.prompts';

const ctx = (level: RoleplayContextDto['level']): RoleplayContextDto => ({
  level,
  title: 'Memesan di kafe',
  roleAi: 'cafe cashier',
  roleUser: 'customer',
  mission: 'Order 2 drinks',
  steps: ['Greet', 'Order 2 drinks'],
  phrases: [],
});

describe('roleplay prompts by level', () => {
  it('the partner carries an A1 learner and lets a B2 learner lead', () => {
    expect(turnInstruction(ctx('beginner'))).toContain('repeat your line');
    expect(turnInstruction(ctx('upper'))).toContain('do not simplify');
    expect(turnInstruction(ctx('upper'))).not.toContain('repeat your line');
  });

  it('"Bantu aku" suggestions grow longer with the level', () => {
    expect(Object.values(HELP_MAX_WORDS)).toEqual([6, 9, 12, 15, 18]);
    expect(helpInstruction(ctx('beginner'))).toContain('at most 6 words');
    expect(helpInstruction(ctx('upper'))).toContain('at most 15 words');
  });
});
