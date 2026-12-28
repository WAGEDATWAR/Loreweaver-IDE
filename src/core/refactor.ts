import { createEntry, newId, now } from './schema';
import type { LorebookAsset, LoreEntry } from './types';

export interface ReplaceResult { book: LorebookAsset; replacements: number }

/** Bulk find/replace across titles, keys and content. */
export function bulkReplace(
  book: LorebookAsset, find: string, replace: string,
  scope: { titles: boolean; keys: boolean; content: boolean },
): ReplaceResult {
  if (!find) return { book, replacements: 0 };
  let replacements = 0;
  const sub = (text: string): string => {
    const parts = text.split(find);
    replacements += parts.length - 1;
    return parts.join(replace);
  };
  const entries = book.entries.map((e) => ({
    ...e,
    title: scope.titles ? sub(e.title) : e.title,
    keys: scope.keys ? e.keys.map(sub) : e.keys,
    secondaryKeys: scope.keys ? e.secondaryKeys.map(sub) : e.secondaryKeys,
    content: scope.content ? sub(e.content) : e.content,
    updatedAt: now(),
  }));
  return { book: { ...book, entries }, replacements };
}

/** Merge several entries into the first, concatenating content and unioning keys. */
export function mergeEntries(book: LorebookAsset, ids: string[]): LorebookAsset {
  const targets = book.entries.filter((e) => ids.includes(e.id));
  if (targets.length < 2) return book;
  const [first, ...rest] = targets as [LoreEntry, ...LoreEntry[]];
  const merged: LoreEntry = {
    ...first,
    keys: [...new Set(targets.flatMap((e) => e.keys))],
    secondaryKeys: [...new Set(targets.flatMap((e) => e.secondaryKeys))],
    tags: [...new Set(targets.flatMap((e) => e.tags))],
    content: targets.map((e) => e.content).filter(Boolean).join('\n\n'),
    notes: targets.map((e) => e.notes).filter(Boolean).join('\n'),
    updatedAt: now(),
  };
  return {
    ...book,
    entries: book.entries
      .filter((e) => !rest.some((r) => r.id === e.id))
      .map((e) => (e.id === first.id ? merged : e)),
  };
}

/** Split an entry at markdown headings (or blank-line paragraphs) into siblings. */
export function splitEntry(book: LorebookAsset, id: string): { book: LorebookAsset; created: number } {
  const entry = book.entries.find((e) => e.id === id);
  if (!entry) return { book, created: 0 };
  const headingParts = entry.content.split(/\n(?=#{1,3}\s)/).map((s) => s.trim()).filter(Boolean);
  const parts = headingParts.length > 1
    ? headingParts
    : entry.content.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return { book, created: 0 };
  const siblings = parts.map((part, i) => {
    const heading = part.match(/^#{1,3}\s+(.+)/)?.[1]?.trim();
    return createEntry({
      ...entry,
      id: i === 0 ? entry.id : newId('entry'),
      title: heading ?? (i === 0 ? entry.title : `${entry.title} (${i + 1})`),
      content: part.replace(/^#{1,3}\s+.+\n?/, '').trim(),
      order: entry.order + i,
    });
  });
  const index = book.entries.findIndex((e) => e.id === id);
  const entries = [...book.entries.slice(0, index), ...siblings, ...book.entries.slice(index + 1)];
  return { book: { ...book, entries }, created: siblings.length - 1 };
}

/** Rename a key everywhere it appears (primary and secondary). */
export function renameKey(book: LorebookAsset, from: string, to: string): ReplaceResult {
  let replacements = 0;
  const rename = (keys: string[]) => keys.map((k) => {
    if (k === from) { replacements += 1; return to; }
    return k;
  });
  const entries = book.entries.map((e) => ({
    ...e, keys: rename(e.keys), secondaryKeys: rename(e.secondaryKeys), updatedAt: now(),
  }));
  return { book: { ...book, entries }, replacements };
}
