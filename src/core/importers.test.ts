import { describe, expect, it } from 'vitest';
import { detectAndImport, importWireLorebook, mergeImport, migrateV4Project } from './importers';
import { sampleWorkspace } from './sample';

const v4 = {
  app: 'loreweaver', version: 4, activeBookId: 'book_1', activeEntryId: '0',
  books: [{ id: 'book_1', name: 'Test Book', description: '', tags: [], tokenBudget: 2048,
    entries: [{ id: '0', title: 'Erin', keys: ['Erin'], secondaryKeys: [], tags: [], content: 'Innkeeper.',
      notes: '', enabled: true, constant: false, selective: false, caseSensitive: false,
      matchWholeWords: false, order: 100, position: 'before_char', probability: 100,
      tokenLimit: 0, charLimit: 0, color: '',
      extensions: { source: 'sillytavern', sourceId: '0',
        sourceFields: { depth: 4, role: 0, group: 'cast', selectiveLogic: 3, sticky: 2 } } }],
    extensions: {}, createdAt: 1, updatedAt: 2 }],
  cards: [{ id: 'card_1', name: 'Erin', description: 'd', personality: '', scenario: '',
    firstMessage: 'hi', alternateGreetings: [], groupOnlyGreetings: [], exampleMessages: '',
    systemPrompt: '', postHistoryInstructions: '', creator: '', creatorNotes: '', characterVersion: '',
    nickname: '', depthPrompt: { prompt: '', depth: 4, role: 'system' }, talkativeness: 0.5,
    avatarDataUrl: '', bookId: 'book_1', tags: [], extensions: {}, createdAt: 1, updatedAt: 2 }],
  customTemplates: [{ id: 'template_1', name: 'Place', patch: { title: 'x' } }],
};

describe('migrateV4Project', () => {
  it('maps books/cards/templates into v5 assets and a project manifest', () => {
    const r = migrateV4Project(v4);
    expect(r.counts).toEqual({ books: 1, cards: 1, entries: 1 });
    expect(r.workspace.version).toBe(5);
    expect(r.workspace.projects).toHaveLength(1);
    expect(r.workspace.projects[0]?.members).toHaveLength(3);
  });
  it('preserves numeric-string entry ids verbatim', () => {
    const r = migrateV4Project(v4);
    const book = r.workspace.assets.find((a) => a.kind === 'lorebook');
    expect(book?.kind === 'lorebook' && book.entries[0]?.id).toBe('0');
  });
  it('promotes advanced fields from extensions.sourceFields', () => {
    const r = migrateV4Project(v4);
    const book = r.workspace.assets.find((a) => a.kind === 'lorebook');
    const e = book?.kind === 'lorebook' ? book.entries[0] : undefined;
    expect(e?.depth).toBe(4); expect(e?.role).toBe('system');
    expect(e?.group).toBe('cast'); expect(e?.selectiveLogic).toBe('and_all'); expect(e?.sticky).toBe(2);
  });
  it('links card to its book', () => {
    const r = migrateV4Project(v4);
    const card = r.workspace.assets.find((a) => a.kind === 'character');
    expect(card?.kind === 'character' && card.linkedBookIds).toEqual(['book_1']);
  });
});

describe('importWireLorebook (SillyTavern)', () => {
  it('imports uid-keyed entries with wire mapping', () => {
    const r = importWireLorebook({ name: 'WI', entries: {
      '0': { uid: 0, key: ['Erin'], keysecondary: [], comment: 'Erin', content: 'Innkeeper.',
        disable: false, constant: true, order: 100, position: 0, depth: 4, role: 0, selectiveLogic: 0 },
      '1': { uid: 1, key: 'inn, Wandering Inn', comment: 'The Inn', content: 'An inn.', disable: true, position: 4 },
    } }, 'fallback');
    expect(r.counts.entries).toBe(2);
    const book = r.workspace.assets[0];
    const entries = book?.kind === 'lorebook' ? book.entries : [];
    expect(entries[0]?.constant).toBe(true);
    expect(entries[0]?.depth).toBe(4);
    expect(entries[1]?.keys).toEqual(['inn', 'Wandering Inn']);
    expect(entries[1]?.enabled).toBe(false);
    expect(entries[1]?.position).toBe('at_depth');
  });
});

describe('detectAndImport + mergeImport', () => {
  it('detects native container', () => {
    expect(detectAndImport(v4, 'x').format).toBe('loreweaver-native');
  });
  it('merge remaps colliding asset ids', () => {
    const base = sampleWorkspace();
    const merged = mergeImport(base, base);
    const ids = merged.assets.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(merged.assets.length).toBe(base.assets.length * 2);
  });
});
