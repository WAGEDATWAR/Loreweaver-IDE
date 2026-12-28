import { describe, expect, it } from 'vitest';
import { parseRegexScripts, runRegexScripts } from './regexScripts';
import { exportCardJson, exportCharx, extractCardFromCharx } from './exporters';
import { createCharacter, createLorebook, createEntry } from './schema';
import { importCard } from './importers';

describe('regex bench', () => {
  const scripts = parseRegexScripts([
    { scriptName: 'Emphasis', findRegex: '/\\*(.+?)\\*/g', replaceString: '<em>$1</em>', placement: [1] },
    { scriptName: 'Off', findRegex: 'x', replaceString: 'y', placement: [1], disabled: true },
    { scriptName: 'Bad', findRegex: '/[/g', replaceString: '', placement: [1] },
    { scriptName: 'Input only', findRegex: 'hi', replaceString: 'hello', placement: [0] },
  ]);
  it('applies enabled placement scripts with groups', () => {
    const r = runRegexScripts(scripts, 'say *hi* x', 1);
    expect(r.output).toBe('say <em>hi</em> x');
    expect(r.errors).toHaveLength(1);
  });
});

describe('card builds', () => {
  it('preserves regex_scripts through export', () => {
    const card = createCharacter('Mara');
    card.extensions = { cardExtensions: { regex_scripts: [{ scriptName: 'S', findRegex: 'a', replaceString: 'b', placement: [1] }] } };
    const json = exportCardJson(card, [], 'v3') as { data: { extensions: Record<string, unknown> } };
    expect(json.data.extensions['regex_scripts']).toBeTruthy();
  });
  it('CHARX carries avatar and reimports it', () => {
    const card = createCharacter('Mara');
    card.avatarDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const book = createLorebook('B', [createEntry({ title: 'E', keys: ['e'], content: 'c' })]);
    const extracted = extractCardFromCharx(exportCharx(card, [book]));
    const result = importCard(extracted, 'Mara');
    const imported = result.workspace.assets.find((a) => a.kind === 'character');
    expect(imported?.kind === 'character' && imported.avatarDataUrl).toContain('data:image/png');
    expect(result.counts.entries).toBe(1);
  });
});
