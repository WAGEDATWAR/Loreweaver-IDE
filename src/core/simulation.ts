import { estimateTokens, isRegexKey, regexOf } from './analysis';
import type { EntryPosition, LorebookAsset, LoreEntry } from './types';

export interface Activation {
  entry: LoreEntry;
  reason: 'constant' | 'key' | 'recursion';
  matchedKey?: string;
  round: number;
  tokens: number;
}

export interface SimulationResult {
  activations: Activation[];
  skipped: Array<{ entry: LoreEntry; reason: string }>;
  totalTokens: number;
  budget: number;
  overBudget: boolean;
  prompt: Array<{ position: EntryPosition; text: string }>;
}

function keyMatches(entry: LoreEntry, key: string, text: string): boolean {
  if (!key) return false;
  if (isRegexKey(key)) {
    const re = regexOf(key);
    return re ? re.test(text) : false;
  }
  const haystack = entry.caseSensitive ? text : text.toLowerCase();
  const needle = entry.caseSensitive ? key : key.toLowerCase();
  if (entry.matchWholeWords) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}([^\\p{L}\\p{N}_]|$)`, 'u').test(haystack);
  }
  return haystack.includes(needle);
}

function secondaryPasses(entry: LoreEntry, text: string): boolean {
  if (!entry.selective || entry.secondaryKeys.length === 0) return true;
  const hits = entry.secondaryKeys.map((k) => keyMatches(entry, k, text));
  switch (entry.selectiveLogic) {
    case 'and_any': return hits.some(Boolean);
    case 'and_all': return hits.every(Boolean);
    case 'not_any': return !hits.some(Boolean);
    case 'not_all': return !hits.every(Boolean);
  }
}

/**
 * Activation simulation approximating SillyTavern World Info semantics:
 * constant + key match, selective secondary logic, recursion rounds over
 * activated content (honoring prevent/exclude/delay-until-recursion),
 * group scoring (one winner per group), order sort, token budget.
 * Probability is reported, not rolled: entries under 100% are flagged.
 */
export function simulate(book: LorebookAsset, chatText: string, budgetOverride?: number): SimulationResult {
  const budget = budgetOverride ?? (book.tokenBudget > 0 ? book.tokenBudget : 2048);
  const enabled = book.entries.filter((e) => e.enabled);
  const activated = new Map<string, Activation>();
  const skipped: SimulationResult['skipped'] = [];

  const tryActivate = (entry: LoreEntry, text: string, round: number): boolean => {
    if (activated.has(entry.id)) return false;
    if (entry.constant && round === 0) {
      activated.set(entry.id, { entry, reason: 'constant', round, tokens: estimateTokens(entry.content) });
      return true;
    }
    if (round === 0 && (entry.delayUntilRecursion ?? 0) > 0) return false;
    if (round > 0 && entry.excludeRecursion) return false;
    const matched = entry.keys.find((k) => keyMatches(entry, k, text));
    if (!matched) return false;
    if (!secondaryPasses(entry, text)) {
      if (round === 0) skipped.push({ entry, reason: 'secondary keys did not pass selective logic' });
      return false;
    }
    activated.set(entry.id, {
      entry, reason: round === 0 ? 'key' : 'recursion', matchedKey: matched, round,
      tokens: estimateTokens(entry.content),
    });
    return true;
  };

  for (const e of enabled) tryActivate(e, chatText, 0);

  for (let round = 1; round <= 5; round++) {
    const recursionText = [...activated.values()]
      .filter((a) => !a.entry.preventRecursion)
      .map((a) => a.entry.content).join('\n');
    if (!recursionText) break;
    let added = false;
    for (const e of enabled) {
      if ((e.delayUntilRecursion ?? 0) > round) continue;
      if (tryActivate(e, recursionText, round)) added = true;
    }
    if (!added) break;
  }

  // Group scoring: one winner per group (highest groupWeight, then order).
  const groups = new Map<string, Activation[]>();
  for (const a of activated.values()) {
    if (a.entry.group) groups.set(a.entry.group, [...(groups.get(a.entry.group) ?? []), a]);
  }
  for (const [group, members] of groups) {
    if (members.length < 2 || !members.some((m) => m.entry.groupScoring)) continue;
    const winner = [...members].sort((a, b) =>
      (b.entry.groupWeight ?? 100) - (a.entry.groupWeight ?? 100) || a.entry.order - b.entry.order)[0]!;
    for (const m of members) {
      if (m !== winner) {
        activated.delete(m.entry.id);
        skipped.push({ entry: m.entry, reason: `lost group "${group}" scoring to "${winner.entry.title}"` });
      }
    }
  }

  const activations = [...activated.values()].sort((a, b) => a.entry.order - b.entry.order);
  const totalTokens = activations.reduce((n, a) => n + a.tokens, 0);

  const positions: EntryPosition[] = ['before_char', 'after_char', 'before_an', 'after_an', 'at_depth', 'em_top', 'em_bottom', 'outlet'];
  const prompt = positions
    .map((position) => ({
      position,
      text: activations.filter((a) => a.entry.position === position)
        .map((a) => a.entry.content).join('\n'),
    }))
    .filter((p) => p.text.length > 0);

  return { activations, skipped, totalTokens, budget, overBudget: totalTokens > budget, prompt };
}
