import type { LorebookAsset, LoreEntry } from './types';

export type ProblemKind =
  | 'dead-entry' | 'empty-content' | 'invalid-regex' | 'key-collision'
  | 'order-collision' | 'duplicate-title' | 'over-budget' | 'long-entry';

export interface Problem {
  kind: ProblemKind;
  severity: 'error' | 'warning' | 'info';
  entryIds: string[];
  message: string;
  fix?: { label: string; apply: (book: LorebookAsset) => LorebookAsset };
}

export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);
export const isRegexKey = (key: string): boolean => key.length > 2 && key.startsWith('/') && key.lastIndexOf('/') > 0;

export function regexOf(key: string): RegExp | null {
  const last = key.lastIndexOf('/');
  if (last <= 0) return null;
  try {
    return new RegExp(key.slice(1, last), key.slice(last + 1) || 'i');
  } catch {
    return null;
  }
}

export function analyzeBook(book: LorebookAsset): Problem[] {
  const problems: Problem[] = [];
  const enabled = book.entries.filter((e) => e.enabled);

  for (const e of book.entries) {
    if (e.enabled && !e.constant && e.keys.length === 0) {
      problems.push({ kind: 'dead-entry', severity: 'warning', entryIds: [e.id],
        message: `"${e.title}" can never activate: no keys and not constant.`,
        fix: { label: 'Make constant', apply: (b) => mapEntry(b, e.id, { constant: true }) } });
    }
    if (e.enabled && !e.content.trim()) {
      problems.push({ kind: 'empty-content', severity: 'warning', entryIds: [e.id],
        message: `"${e.title}" has empty content.` });
    }
    for (const key of [...e.keys, ...e.secondaryKeys]) {
      if (isRegexKey(key) && !regexOf(key)) {
        problems.push({ kind: 'invalid-regex', severity: 'error', entryIds: [e.id],
          message: `"${e.title}" has an invalid regex key: ${key}` });
      }
    }
    const tokens = estimateTokens(e.content);
    if (tokens > 1000) {
      problems.push({ kind: 'long-entry', severity: 'info', entryIds: [e.id],
        message: `"${e.title}" is ~${tokens.toLocaleString()} tokens; consider splitting.` });
    }
  }

  const keyOwners = new Map<string, LoreEntry[]>();
  for (const e of enabled) {
    for (const key of e.keys) {
      const norm = e.caseSensitive ? key : key.toLowerCase();
      keyOwners.set(norm, [...(keyOwners.get(norm) ?? []), e]);
    }
  }
  for (const [key, owners] of keyOwners) {
    if (owners.length > 1) {
      problems.push({ kind: 'key-collision', severity: 'info', entryIds: owners.map((o) => o.id),
        message: `Key "${key}" activates ${owners.length} entries: ${owners.map((o) => o.title).join(', ')}.` });
    }
  }

  const orderOwners = new Map<string, LoreEntry[]>();
  for (const e of enabled) {
    const k = `${e.position}:${e.order}`;
    orderOwners.set(k, [...(orderOwners.get(k) ?? []), e]);
  }
  for (const [k, owners] of orderOwners) {
    if (owners.length > 1) {
      problems.push({ kind: 'order-collision', severity: 'info', entryIds: owners.map((o) => o.id),
        message: `${owners.length} entries share position/order ${k}; insertion order decides.`,
        fix: { label: 'Stagger orders', apply: (b) => stagger(b, owners.map((o) => o.id)) } });
    }
  }

  const titles = new Map<string, LoreEntry[]>();
  for (const e of book.entries) {
    const t = e.title.trim().toLowerCase();
    if (t) titles.set(t, [...(titles.get(t) ?? []), e]);
  }
  for (const [, owners] of titles) {
    if (owners.length > 1) {
      problems.push({ kind: 'duplicate-title', severity: 'warning', entryIds: owners.map((o) => o.id),
        message: `Duplicate title "${owners[0]!.title}" (${owners.length} entries).` });
    }
  }

  const constantTokens = enabled.filter((e) => e.constant)
    .reduce((n, e) => n + estimateTokens(e.content), 0);
  if (book.tokenBudget > 0 && constantTokens > book.tokenBudget) {
    problems.push({ kind: 'over-budget', severity: 'error', entryIds: [],
      message: `Constant entries alone use ~${constantTokens.toLocaleString()} tokens, over the ${book.tokenBudget.toLocaleString()} budget.` });
  }

  const rank = { error: 0, warning: 1, info: 2 } as const;
  return problems.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

function mapEntry(book: LorebookAsset, id: string, patch: Partial<LoreEntry>): LorebookAsset {
  return { ...book, entries: book.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
}

function stagger(book: LorebookAsset, ids: string[]): LorebookAsset {
  let offset = 0;
  return { ...book, entries: book.entries.map((e) => {
    if (!ids.includes(e.id)) return e;
    const order = e.order + offset;
    offset += 1;
    return { ...e, order };
  }) };
}

/** Entries whose content/keys mention this entry's title or keys (backlinks). */
export function backlinks(book: LorebookAsset, entry: LoreEntry): LoreEntry[] {
  const needles = [entry.title, ...entry.keys].filter((n) => n.length > 2).map((n) => n.toLowerCase());
  return book.entries.filter((e) => e.id !== entry.id &&
    needles.some((n) => e.content.toLowerCase().includes(n) ||
      e.keys.some((k) => k.toLowerCase() === n)));
}
