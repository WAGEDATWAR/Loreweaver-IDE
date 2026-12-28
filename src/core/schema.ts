import type { Asset, CharacterAsset, LoreEntry, LorebookAsset, Workspace } from './types';
import { SCHEMA_VERSION } from './types';

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}

export const now = (): number => Date.now();
export const asRecord = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
export const asString = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
export const asNumber = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
export const asBool = (v: unknown, fallback = false): boolean => (typeof v === 'boolean' ? v : fallback);
export const asStringArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export function createEntry(partial: Partial<LoreEntry> = {}): LoreEntry {
  const t = now();
  return {
    id: partial.id ?? newId('entry'), kind: partial.kind ?? 'other',
    title: partial.title ?? 'Untitled entry', keys: partial.keys ?? [],
    secondaryKeys: partial.secondaryKeys ?? [], tags: partial.tags ?? [],
    content: partial.content ?? '', notes: partial.notes ?? '',
    enabled: partial.enabled ?? true, constant: partial.constant ?? false,
    selective: partial.selective ?? false, selectiveLogic: partial.selectiveLogic ?? 'and_any',
    caseSensitive: partial.caseSensitive ?? false, matchWholeWords: partial.matchWholeWords ?? false,
    order: partial.order ?? 100, position: partial.position ?? 'before_char',
    probability: partial.probability ?? 100, useProbability: partial.useProbability ?? false,
    tokenLimit: partial.tokenLimit ?? 0, charLimit: partial.charLimit ?? 0, color: partial.color ?? '',
    relations: partial.relations ?? [], extensions: partial.extensions ?? {},
    createdAt: partial.createdAt ?? t, updatedAt: partial.updatedAt ?? t,
    ...(partial.depth !== undefined ? { depth: partial.depth } : {}),
    ...(partial.role !== undefined ? { role: partial.role } : {}),
    ...(partial.group !== undefined ? { group: partial.group } : {}),
    ...(partial.groupWeight !== undefined ? { groupWeight: partial.groupWeight } : {}),
    ...(partial.provenance !== undefined ? { provenance: partial.provenance } : {}),
  };
}

export function createLorebook(name: string, entries: LoreEntry[] = []): LorebookAsset {
  const t = now();
  return { id: newId('book'), kind: 'lorebook', name, description: '', tags: [],
    tokenBudget: 4096, entries, extensions: {}, createdAt: t, updatedAt: t };
}

export function createCharacter(name: string): CharacterAsset {
  const t = now();
  return { id: newId('card'), kind: 'character', name, description: '', tags: [], nickname: '',
    personality: '', scenario: '', firstMessage: '', alternateGreetings: [], groupOnlyGreetings: [],
    exampleMessages: '', systemPrompt: '', postHistoryInstructions: '', creator: '', creatorNotes: '',
    characterVersion: '', depthPrompt: { prompt: '', depth: 4, role: 'system' }, talkativeness: 0.5,
    avatarDataUrl: '', linkedBookIds: [], extensions: {}, createdAt: t, updatedAt: t };
}

export function emptyWorkspace(): Workspace {
  return { version: SCHEMA_VERSION, assets: [], projects: [], sessions: [],
    settings: { theme: 'dark', providers: {} } };
}

export function assetTokenEstimate(asset: Asset): number {
  const text = asset.kind === 'lorebook'
    ? asset.entries.map((e) => e.content).join('\n')
    : asset.kind === 'character'
      ? [asset.description, asset.personality, asset.scenario, asset.firstMessage].join('\n')
      : asset.body;
  return Math.ceil(text.length / 4);
}

export function createGenericAsset(kind: Exclude<Asset['kind'], 'lorebook' | 'character'>, name: string) {
  const t = now();
  return { id: newId('asset'), kind, name, description: '', tags: [], body: '',
    data: kind === 'collection' ? { memberIds: [] as string[] } : {},
    extensions: {}, createdAt: t, updatedAt: t };
}
