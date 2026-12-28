import { describe, expect, it } from 'vitest';
import { analyzeBook, backlinks } from './analysis';
import { bulkReplace, mergeEntries, renameKey, splitEntry } from './refactor';
import { simulate } from './simulation';
import { createEntry, createLorebook } from './schema';

function book() {
  return createLorebook('Test', [
    createEntry({ title: 'World', content: 'Premise.', constant: true, order: 10 }),
    createEntry({ title: 'Mara', keys: ['Mara'], content: 'Mara tends the Tidebinding lighthouse.', order: 20 }),
    createEntry({ title: 'Tidebinding', keys: ['Tidebinding'], content: 'Old sea magic.', order: 30 }),
    createEntry({ title: 'Dead', keys: [], content: 'Never fires.', order: 40 }),
    createEntry({ title: 'Bad regex', keys: ['/[/'], content: 'x', order: 50 }),
  ]);
}

describe('analysis', () => {
  it('finds dead entries and invalid regex', () => {
    const problems = analyzeBook(book());
    expect(problems.some((p) => p.kind === 'dead-entry')).toBe(true);
    expect(problems.some((p) => p.kind === 'invalid-regex' && p.severity === 'error')).toBe(true);
  });
  it('backlinks find mentions', () => {
    const b = book();
    const tide = b.entries.find((e) => e.title === 'Tidebinding')!;
    expect(backlinks(b, tide).map((e) => e.title)).toContain('Mara');
  });
});

describe('simulation', () => {
  it('constant + key + recursion activation, ordered prompt', () => {
    const result = simulate(book(), 'Mara waves from the dock.');
    const titles = result.activations.map((a) => a.entry.title);
    expect(titles).toEqual(['World', 'Mara', 'Tidebinding']);
    expect(result.activations[2]!.reason).toBe('recursion');
    expect(result.prompt[0]!.text).toContain('Premise.');
  });
  it('selective secondary logic gates activation', () => {
    const b = createLorebook('S', [
      createEntry({ title: 'Secret', keys: ['door'], secondaryKeys: ['key'],
        selective: true, selectiveLogic: 'and_any', content: 'Opened.' }),
    ]);
    expect(simulate(b, 'the door').activations).toHaveLength(0);
    expect(simulate(b, 'the door and key').activations).toHaveLength(1);
  });
  it('whole-word matching does not substring-match', () => {
    const b = createLorebook('S', [
      createEntry({ title: 'Cat', keys: ['cat'], matchWholeWords: true, content: 'Meow.' }),
    ]);
    expect(simulate(b, 'concatenate').activations).toHaveLength(0);
    expect(simulate(b, 'a cat!').activations).toHaveLength(1);
  });
});

describe('refactor', () => {
  it('bulk replace counts and applies', () => {
    const { book: b, replacements } = bulkReplace(book(), 'Mara', 'Sera',
      { titles: true, keys: true, content: true });
    expect(replacements).toBeGreaterThanOrEqual(3);
    expect(b.entries.some((e) => e.title === 'Sera')).toBe(true);
  });
  it('merge unions keys and concatenates', () => {
    const b = book();
    const merged = mergeEntries(b, [b.entries[1]!.id, b.entries[2]!.id]);
    expect(merged.entries).toHaveLength(4);
    expect(merged.entries[1]!.keys).toEqual(expect.arrayContaining(['Mara', 'Tidebinding']));
  });
  it('split by headings', () => {
    const b = createLorebook('S', [
      createEntry({ title: 'Big', keys: ['big'], content: '# One\nFirst.\n\n# Two\nSecond.' }),
    ]);
    const { book: out, created } = splitEntry(b, b.entries[0]!.id);
    expect(created).toBe(1);
    expect(out.entries.map((e) => e.title)).toEqual(['One', 'Two']);
  });
  it('rename key everywhere', () => {
    const { replacements } = renameKey(book(), 'Mara', 'Sera');
    expect(replacements).toBe(1);
  });
});
