import { describe, expect, it } from 'vitest';
import { detectAndImport } from './importers';
import {
  embedCardInPng, exportCardJson, exportCharx, exportCharacterBook,
  exportSillyTavernBook, extractCardFromCharx, extractCardFromPng,
} from './exporters';
import { createCharacter, createEntry, createLorebook } from './schema';

function sampleBook() {
  return createLorebook('Aurora Vale', [
    createEntry({ title: 'Mara Voss', keys: ['Mara', 'Voss'], secondaryKeys: ['tide'],
      content: 'Mara keeps the lighthouse.', order: 120, constant: false,
      selective: true, selectiveLogic: 'and_all', position: 'after_char',
      probability: 80, useProbability: true, depth: 6, role: 'user', group: 'cast' }),
    createEntry({ title: 'World', keys: [], content: 'Constant premise.', constant: true }),
  ]);
}

describe('SillyTavern round-trip', () => {
  it('export -> import preserves entry fields', () => {
    const book = sampleBook();
    const wire = exportSillyTavernBook(book);
    const back = detectAndImport(wire, 'x');
    const imported = back.workspace.assets[0];
    if (imported?.kind !== 'lorebook') throw new Error('expected lorebook');
    expect(imported.entries).toHaveLength(2);
    const mara = imported.entries[0]!;
    expect(mara.title).toBe('Mara Voss');
    expect(mara.keys).toEqual(['Mara', 'Voss']);
    expect(mara.secondaryKeys).toEqual(['tide']);
    expect(mara.order).toBe(120);
    expect(mara.position).toBe('after_char');
    expect(mara.selectiveLogic).toBe('and_all');
    expect(mara.probability).toBe(80);
    expect(mara.depth).toBe(6);
    expect(mara.role).toBe('user');
    expect(mara.group).toBe('cast');
    expect(imported.entries[1]!.constant).toBe(true);
  });
});

describe('character_book round-trip', () => {
  it('export -> import via card preserves entries', () => {
    const book = sampleBook();
    const card = createCharacter('Mara');
    card.firstMessage = 'Hello.';
    const json = exportCardJson(card, [book], 'v3');
    const back = detectAndImport(json, 'Mara');
    expect(back.counts.cards).toBe(1);
    expect(back.counts.books).toBe(1);
    expect(back.counts.entries).toBe(2);
    const importedCard = back.workspace.assets.find((a) => a.kind === 'character');
    if (importedCard?.kind !== 'character') throw new Error('expected card');
    expect(importedCard.firstMessage).toBe('Hello.');
    expect(importedCard.linkedBookIds).toHaveLength(1);
  });

  it('character_book shape has insertion_order', () => {
    const cb = exportCharacterBook(sampleBook()) as { entries: Array<Record<string, unknown>> };
    expect(cb.entries[0]!['insertion_order']).toBe(120);
    expect(cb.entries[0]!['enabled']).toBe(true);
  });
});

// Minimal valid 1x1 PNG
const PNG_1PX = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=',
), (c) => c.charCodeAt(0));

describe('PNG card chunks', () => {
  it('embed -> extract round-trips the card', () => {
    const card = createCharacter('Mara');
    card.description = 'Lighthouse keeper — ünïcode ✓';
    const png = embedCardInPng(PNG_1PX, card, [sampleBook()]);
    const extracted = extractCardFromPng(png) as { spec: string; data: { name: string; description: string } };
    expect(extracted.spec).toBe('chara_card_v3');
    expect(extracted.data.name).toBe('Mara');
    expect(extracted.data.description).toContain('ünïcode');
    // Re-embedding replaces chunks instead of duplicating
    const again = embedCardInPng(png, card, []);
    expect(extractCardFromPng(again)).toBeTruthy();
    expect(again.length).toBeLessThan(png.length);
  });
});

describe('CHARX', () => {
  it('export -> extract round-trips', () => {
    const card = createCharacter('Mara');
    const bytes = exportCharx(card, [sampleBook()]);
    const extracted = extractCardFromCharx(bytes) as { data: { name: string; character_book: unknown } };
    expect(extracted.data.name).toBe('Mara');
    expect(extracted.data.character_book).toBeTruthy();
  });
});
