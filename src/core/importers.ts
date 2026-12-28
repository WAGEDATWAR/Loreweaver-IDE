import { asBool, asNumber, asRecord, asString, asStringArray, createEntry, emptyWorkspace, newId, now } from './schema';
import type { Asset, CharacterAsset, EntryPosition, InjectionRole, LoreEntry, LorebookAsset, Project, SelectiveLogic, Workspace } from './types';

export interface ImportResult {
  workspace: Workspace;
  format: string;
  warnings: string[];
  counts: { books: number; cards: number; entries: number };
}

const POSITIONS: EntryPosition[] = ['before_char', 'after_char', 'before_an', 'after_an', 'at_depth'];
const ROLE_BY_NUMBER: InjectionRole[] = ['system', 'user', 'assistant'];
const LOGIC_BY_NUMBER: SelectiveLogic[] = ['and_any', 'not_all', 'not_any', 'and_all'];

function positionOf(v: unknown): EntryPosition {
  if (typeof v === 'number') return POSITIONS[v] ?? 'before_char';
  const s = asString(v);
  const aliases: Record<string, EntryPosition> = {
    before: 'before_char', after: 'after_char', an_top: 'before_an', an_bottom: 'after_an',
    before_char: 'before_char', after_char: 'after_char', before_an: 'before_an',
    after_an: 'after_an', at_depth: 'at_depth',
  };
  return aliases[s] ?? 'before_char';
}

function roleOf(v: unknown): InjectionRole | undefined {
  if (typeof v === 'number') return ROLE_BY_NUMBER[v];
  return v === 'system' || v === 'user' || v === 'assistant' ? v : undefined;
}

/** Promote advanced SillyTavern fields out of extensions.sourceFields into typed v5 fields. */
function promoteAdvanced(entry: LoreEntry, sourceFields: Record<string, unknown>): LoreEntry {
  const num = (k: string) => (typeof sourceFields[k] === 'number' ? (sourceFields[k] as number) : undefined);
  const bool = (k: string) => (typeof sourceFields[k] === 'boolean' ? (sourceFields[k] as boolean) : undefined);
  const logic = sourceFields['selectiveLogic'];
  return {
    ...entry,
    ...(num('depth') !== undefined ? { depth: num('depth') } : {}),
    ...(roleOf(sourceFields['role']) ? { role: roleOf(sourceFields['role']) } : {}),
    ...(typeof sourceFields['group'] === 'string' && sourceFields['group'] ? { group: sourceFields['group'] as string } : {}),
    ...(num('groupWeight') !== undefined ? { groupWeight: num('groupWeight') } : {}),
    ...(bool('groupScoring') !== undefined ? { groupScoring: bool('groupScoring') } : {}),
    ...(bool('excludeRecursion') !== undefined ? { excludeRecursion: bool('excludeRecursion') } : {}),
    ...(bool('preventRecursion') !== undefined ? { preventRecursion: bool('preventRecursion') } : {}),
    ...(num('delayUntilRecursion') !== undefined ? { delayUntilRecursion: num('delayUntilRecursion') } : {}),
    ...(num('sticky') !== undefined ? { sticky: num('sticky') } : {}),
    ...(num('cooldown') !== undefined ? { cooldown: num('cooldown') } : {}),
    ...(num('delay') !== undefined ? { delay: num('delay') } : {}),
    ...(num('scanDepth') !== undefined ? { scanDepth: num('scanDepth') } : {}),
    ...(typeof logic === 'number' && LOGIC_BY_NUMBER[logic] ? { selectiveLogic: LOGIC_BY_NUMBER[logic] } : {}),
  };
}

function migrateV4Entry(raw: unknown): LoreEntry {
  const e = asRecord(raw);
  const extensions = asRecord(e['extensions']);
  const entry = createEntry({
    id: asString(e['id']) || newId('entry'),
    title: asString(e['title']), keys: asStringArray(e['keys']),
    secondaryKeys: asStringArray(e['secondaryKeys']), tags: asStringArray(e['tags']),
    content: asString(e['content']), notes: asString(e['notes']),
    enabled: e['enabled'] !== false, constant: asBool(e['constant']),
    selective: asBool(e['selective']), caseSensitive: asBool(e['caseSensitive']),
    matchWholeWords: asBool(e['matchWholeWords']), order: asNumber(e['order'], 100),
    position: positionOf(e['position']), probability: asNumber(e['probability'], 100),
    useProbability: asNumber(e['probability'], 100) < 100,
    tokenLimit: asNumber(e['tokenLimit']), charLimit: asNumber(e['charLimit']),
    color: asString(e['color']), extensions,
    createdAt: asNumber(e['createdAt'], now()), updatedAt: asNumber(e['updatedAt'], now()),
  });
  return promoteAdvanced(entry, asRecord(extensions['sourceFields']));
}

function migrateV4Book(raw: unknown): LorebookAsset {
  const b = asRecord(raw);
  const entries = Array.isArray(b['entries']) ? b['entries'].map(migrateV4Entry) : [];
  return {
    id: asString(b['id']) || newId('book'), kind: 'lorebook',
    name: asString(b['name'], 'Untitled Lorebook'), description: asString(b['description']),
    tags: asStringArray(b['tags']), tokenBudget: asNumber(b['tokenBudget']),
    entries, extensions: asRecord(b['extensions']),
    createdAt: asNumber(b['createdAt'], now()), updatedAt: asNumber(b['updatedAt'], now()),
  };
}

function migrateV4Card(raw: unknown): CharacterAsset {
  const c = asRecord(raw);
  const dp = asRecord(c['depthPrompt']);
  const bookId = asString(c['bookId']);
  return {
    id: asString(c['id']) || newId('card'), kind: 'character',
    name: asString(c['name'], 'Unnamed character'), description: asString(c['description']),
    tags: asStringArray(c['tags']), nickname: asString(c['nickname']),
    personality: asString(c['personality']), scenario: asString(c['scenario']),
    firstMessage: asString(c['firstMessage']), alternateGreetings: asStringArray(c['alternateGreetings']),
    groupOnlyGreetings: asStringArray(c['groupOnlyGreetings']),
    exampleMessages: asString(c['exampleMessages']), systemPrompt: asString(c['systemPrompt']),
    postHistoryInstructions: asString(c['postHistoryInstructions']), creator: asString(c['creator']),
    creatorNotes: asString(c['creatorNotes']), characterVersion: asString(c['characterVersion']),
    depthPrompt: { prompt: asString(dp['prompt']), depth: asNumber(dp['depth'], 4), role: roleOf(dp['role']) ?? 'system' },
    talkativeness: Math.min(1, Math.max(0, asNumber(c['talkativeness'], 0.5))),
    avatarDataUrl: asString(c['avatarDataUrl']), linkedBookIds: bookId ? [bookId] : [],
    extensions: asRecord(c['extensions']),
    createdAt: asNumber(c['createdAt'], now()), updatedAt: asNumber(c['updatedAt'], now()),
  };
}

/** Loreweaver v4 project / native container (.lwproj, incl. legacy lorebook-studio) -> v5 workspace. */
export function migrateV4Project(input: unknown): ImportResult {
  const root = asRecord(input);
  const warnings: string[] = [];
  const version = asNumber(root['version'], 1);
  if (version > 4) warnings.push(`File declares schema v${version}, newer than Loreweaver v4; imported best-effort.`);
  const books = (Array.isArray(root['books']) ? root['books'] : []).map(migrateV4Book);
  const cards = (Array.isArray(root['cards']) ? root['cards'] : []).map(migrateV4Card);
  const templates: Asset[] = (Array.isArray(root['customTemplates']) ? root['customTemplates'] : [])
    .filter((t) => typeof asRecord(t)['name'] === 'string')
    .map((t) => {
      const r = asRecord(t);
      return { id: asString(r['id']) || newId('template'), kind: 'template' as const,
        name: asString(r['name']), description: '', tags: [], body: '',
        data: asRecord(r['patch']), extensions: {}, createdAt: now(), updatedAt: now() };
    });
  const assets: Asset[] = [...books, ...cards, ...templates];
  const project: Project = {
    id: newId('project'), name: books[0]?.name ?? cards[0]?.name ?? 'Imported project',
    description: 'Imported from Loreweaver.', buildTargets: ['sillytavern', 'native'],
    members: assets.map((a) => ({ assetId: a.id, role: a.kind === 'character' ? 'primaryCharacter' as const : a.kind === 'lorebook' ? 'attachedBook' as const : 'member' as const })),
    createdAt: now(), updatedAt: now(),
  };
  const ws = emptyWorkspace();
  ws.assets = assets; ws.projects = [project]; ws.activeProjectId = project.id;
  return { workspace: ws, format: 'loreweaver-native', warnings,
    counts: { books: books.length, cards: cards.length, entries: books.reduce((n, b) => n + b.entries.length, 0) } };
}

const ST_HANDLED = new Set(['uid','id','key','keys','keysecondary','secondary_keys','comment','name','title','content','disable','enabled','constant','selective','caseSensitive','case_sensitive','matchWholeWords','match_whole_words','order','insertion_order','insertorder','priority','position','probability','useProbability','notes','tags','tokenLimit','charLimit']);

function wireKeys(v: unknown): string[] {
  if (Array.isArray(v)) return asStringArray(v);
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

function importWireEntry(raw: unknown, sourceKey: string): LoreEntry {
  const e = asRecord(raw);
  const sourceFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) {
    if (!ST_HANDLED.has(k) && k !== '__proto__' && k !== 'constructor' && k !== 'prototype') sourceFields[k] = v;
  }
  const keys = wireKeys(e['keys'] ?? e['key']);
  const probability = e['useProbability'] === false ? 100 : asNumber(e['probability'], 100);
  const entry = createEntry({
    id: String(e['uid'] ?? e['id'] ?? sourceKey),
    title: asString(e['title']) || asString(e['name']) || asString(e['comment']) || keys.join(', '),
    keys, secondaryKeys: wireKeys(e['secondaryKeys'] ?? e['secondary_keys'] ?? e['keysecondary']),
    tags: asStringArray(e['tags']), content: asString(e['content']), notes: asString(e['notes']),
    enabled: 'disable' in e ? e['disable'] !== true : e['enabled'] !== false,
    constant: asBool(e['constant']), selective: asBool(e['selective']),
    caseSensitive: asBool(e['caseSensitive'] ?? e['case_sensitive']),
    matchWholeWords: asBool(e['matchWholeWords'] ?? e['match_whole_words']),
    order: asNumber(e['order'] ?? e['insertion_order'] ?? e['insertorder'] ?? e['priority'], 100),
    position: positionOf(e['position']), probability, useProbability: probability < 100,
    tokenLimit: asNumber(e['tokenLimit']), charLimit: asNumber(e['charLimit']),
    extensions: { source: 'sillytavern', sourceId: String(e['uid'] ?? e['id'] ?? sourceKey), sourceFields },
  });
  return promoteAdvanced(entry, sourceFields);
}

/** SillyTavern World Info / Chub / character_book shaped lorebook -> v5 workspace with one book. */
export function importWireLorebook(input: unknown, fallbackName: string): ImportResult {
  const root = asRecord(input);
  const data = asRecord(root['data']);
  const bookRaw = asRecord(data['character_book'] ?? data['lorebook'] ?? root['character_book'] ?? root['lorebook'] ?? root);
  const rawEntries = bookRaw['entries'];
  const list: Array<[string, unknown]> = Array.isArray(rawEntries)
    ? rawEntries.map((e, i) => [String(i), e])
    : Object.entries(asRecord(rawEntries));
  const entries = list.map(([k, e]) => importWireEntry(e, k));
  const book: LorebookAsset = {
    id: newId('book'), kind: 'lorebook',
    name: asString(bookRaw['name']) || fallbackName, description: asString(bookRaw['description']),
    tags: [], tokenBudget: asNumber(bookRaw['token_budget']), entries,
    extensions: { source: 'sillytavern', sourceFields: { scan_depth: bookRaw['scan_depth'], recursive_scanning: bookRaw['recursive_scanning'] } },
    createdAt: now(), updatedAt: now(),
  };
  const project: Project = { id: newId('project'), name: book.name, description: 'Imported lorebook.',
    members: [{ assetId: book.id, role: 'attachedBook' }], buildTargets: ['sillytavern', 'native'],
    createdAt: now(), updatedAt: now() };
  const ws = emptyWorkspace();
  ws.assets = [book]; ws.projects = [project]; ws.activeProjectId = project.id;
  return { workspace: ws, format: 'sillytavern-world-info', warnings: [],
    counts: { books: 1, cards: 0, entries: entries.length } };
}

/** Character card JSON (chara_card_v2/v3 or plain field shape), extracting embedded book. */
export function importCard(input: unknown, fallbackName: string): ImportResult {
  const root = asRecord(input);
  const data = asRecord(root['data'] ?? root);
  const extensions = asRecord(data['extensions']);
  const dp = asRecord(extensions['depth_prompt']);
  const card: CharacterAsset = {
    id: newId('card'), kind: 'character',
    name: asString(data['name']) || fallbackName,
    description: asString(data['description']), tags: asStringArray(data['tags']),
    nickname: asString(data['nickname']), personality: asString(data['personality']),
    scenario: asString(data['scenario']), firstMessage: asString(data['first_mes']),
    alternateGreetings: asStringArray(data['alternate_greetings']),
    groupOnlyGreetings: asStringArray(data['group_only_greetings']),
    exampleMessages: asString(data['mes_example']), systemPrompt: asString(data['system_prompt']),
    postHistoryInstructions: asString(data['post_history_instructions']),
    creator: asString(data['creator']), creatorNotes: asString(data['creator_notes']),
    characterVersion: asString(data['character_version']),
    depthPrompt: { prompt: asString(dp['prompt']), depth: asNumber(dp['depth'], 4), role: roleOf(dp['role']) ?? 'system' },
    talkativeness: Math.min(1, Math.max(0, asNumber(extensions['talkativeness'], 0.5))),
    avatarDataUrl: asString(root['__avatarDataUrl']) || (asString(data['avatar']).startsWith('data:image/') ? asString(data['avatar']) : ''), linkedBookIds: [],
    extensions: { spec: asString(root['spec']), cardExtensions: extensions },
    createdAt: now(), updatedAt: now(),
  };
  const assets: Asset[] = [card];
  let entries = 0;
  if (data['character_book']) {
    const bookResult = importWireLorebook({ data: { character_book: data['character_book'] } }, `${card.name} lorebook`);
    const book = bookResult.workspace.assets[0] as LorebookAsset;
    card.linkedBookIds = [book.id];
    assets.push(book);
    entries = book.entries.length;
  }
  const project: Project = { id: newId('project'), name: card.name, description: 'Imported character.',
    members: assets.map((a) => ({ assetId: a.id, role: a.kind === 'character' ? 'primaryCharacter' as const : 'attachedBook' as const })),
    buildTargets: ['sillytavern', 'charx', 'native'], createdAt: now(), updatedAt: now() };
  const ws = emptyWorkspace();
  ws.assets = assets; ws.projects = [project]; ws.activeProjectId = project.id;
  return { workspace: ws, format: asString(root['spec']) || 'character-card', warnings: [],
    counts: { books: assets.length - 1, cards: 1, entries } };
}

export function detectAndImport(input: unknown, fallbackName: string): ImportResult {
  const root = asRecord(input);
  if (root['app'] === 'loreweaver' || root['app'] === 'lorebook-studio' || Array.isArray(root['books'])) {
    return migrateV4Project(input);
  }
  if (root['version'] === 5 && Array.isArray(root['assets'])) {
    const ws = input as Workspace;
    return { workspace: ws, format: 'loreweaver-ide', warnings: [],
      counts: { books: ws.assets.filter((a) => a.kind === 'lorebook').length,
        cards: ws.assets.filter((a) => a.kind === 'character').length,
        entries: ws.assets.reduce((n, a) => n + (a.kind === 'lorebook' ? a.entries.length : 0), 0) } };
  }
  const data = asRecord(root['data']);
  if (asString(root['spec']).startsWith('chara_card') ||
      (typeof data['first_mes'] === 'string' && typeof data['name'] === 'string') ||
      (typeof root['first_mes'] === 'string' && typeof root['name'] === 'string')) {
    return importCard(input, fallbackName);
  }
  return importWireLorebook(input, fallbackName);
}

/** Append imported assets/projects into an existing workspace, remapping colliding ids. */
export function mergeImport(base: Workspace, incoming: Workspace): Workspace {
  const taken = new Set(base.assets.map((a) => a.id));
  const remap = new Map<string, string>();
  const assets = incoming.assets.map((a) => {
    if (!taken.has(a.id)) { taken.add(a.id); return a; }
    const id = newId(a.kind === 'lorebook' ? 'book' : a.kind === 'character' ? 'card' : 'asset');
    remap.set(a.id, id); taken.add(id);
    return { ...a, id } as Asset;
  });
  const projects = incoming.projects.map((p) => ({ ...p, id: newId('project'),
    members: p.members.map((m) => ({ ...m, assetId: remap.get(m.assetId) ?? m.assetId })) }));
  return { ...base, assets: [...base.assets, ...assets], projects: [...base.projects, ...projects] };
}
