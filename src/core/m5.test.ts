import { describe, expect, it } from 'vitest';
import { contrastRatio, coverageOf, presentationChecks, runEvalCase } from './evals';
import { buildPlaytestPrompt, expandMacros, traceOf } from './playtest';
import { createCharacter, createEntry, createLorebook } from './schema';

const book = () => createLorebook('Aurora', [
  createEntry({ title: 'World', content: 'Premise.', constant: true }),
  createEntry({ title: 'Mara', keys: ['Mara'], content: 'Mara tends the lighthouse.' }),
  createEntry({ title: 'Secret', keys: ['vault'], content: 'Hidden.' }),
]);

describe('playtest prompt', () => {
  it('assembles card + activations, expands macros, traces', () => {
    const card = createCharacter('Mara');
    card.description = '{{char}} keeps the light for {{user}}.';
    const { messages, simulations } = buildPlaytestPrompt(card, [book()], [
      { id: '1', role: 'user', content: 'Mara, hello!', createdAt: 0 },
    ]);
    expect(messages[0]!.content).toContain('Mara keeps the light for User.');
    expect(messages[0]!.content).toContain('Premise.');
    expect(traceOf(simulations)?.map((t) => t.title)).toContain('Mara');
    expect(expandMacros('{{char}}/{{user}}', 'A', 'B')).toBe('A/B');
  });
});

describe('evals', () => {
  it('passes and fails cases correctly', () => {
    const b = book();
    const good = runEvalCase(b, { id: '1', name: 'g', input: 'Mara waves',
      expectActivated: ['Mara', 'World'], expectSilent: ['Secret'],
      promptIncludes: ['lighthouse'], promptExcludes: ['Hidden'] });
    expect(good.passed).toBe(true);
    const bad = runEvalCase(b, { id: '2', name: 'b', input: 'nothing here',
      expectActivated: ['Mara'], expectSilent: [], promptIncludes: [], promptExcludes: [] });
    expect(bad.passed).toBe(false);
  });
  it('coverage reports never-activated', () => {
    const b = book();
    const cases = [{ id: '1', name: 'g', input: 'Mara waves', expectActivated: [],
      expectSilent: [], promptIncludes: [], promptExcludes: [] }];
    const cov = coverageOf(b, [runEvalCase(b, cases[0]!)], cases);
    expect(cov.neverActivatedTitles).toContain('Secret');
    expect(cov.percent).toBe(67);
  });
  it('presentation evals: contrast math + shipped themes pass', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 0);
    const checks = presentationChecks();
    const failing = checks.filter((c) => !c.passed);
    expect(failing).toEqual([]);
  });
});
