import { simulate, type SimulationResult } from './simulation';
import type { CharacterAsset, LorebookAsset } from './types';
import type { ChatMessage } from './agent';

export interface PlaytestTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Alternate generations for assistant turns (swipes). */
  swipes?: string[];
  activeSwipe?: number;
  /** Activation trace captured when this turn was generated. */
  trace?: Array<{ entryId: string; title: string; reason: string; matchedKey?: string; tokens: number }>;
  createdAt: number;
}

export function expandMacros(text: string, charName: string, userName = 'User'): string {
  return text
    .split('{{char}}').join(charName)
    .split('{{user}}').join(userName)
    .split('<BOT>').join(charName)
    .split('<USER>').join(userName);
}

/**
 * Assemble a playtest prompt: card fields + lorebook activations for the
 * recent chat, honoring entry positions. Returns messages + trace so the UI
 * can show exactly what fired and why.
 */
export function buildPlaytestPrompt(
  card: CharacterAsset,
  books: LorebookAsset[],
  history: PlaytestTurn[],
  userName = 'User',
): { messages: ChatMessage[]; simulations: SimulationResult[] } {
  const scanText = history.slice(-6).map((t) => t.content).join('\n');
  const simulations = books.map((b) => simulate(b, scanText));
  const byPosition = (position: string): string =>
    simulations.flatMap((s) => s.prompt.filter((p) => p.position === position).map((p) => p.text)).join('\n');

  const systemParts = [
    card.systemPrompt,
    byPosition('before_char'),
    card.description && `Description: ${card.description}`,
    card.personality && `Personality: ${card.personality}`,
    card.scenario && `Scenario: ${card.scenario}`,
    byPosition('after_char'),
    card.exampleMessages && `Example dialogue:\n${card.exampleMessages}`,
  ].filter(Boolean) as string[];

  const messages: ChatMessage[] = [
    { role: 'system', content: expandMacros(systemParts.join('\n\n'), card.name, userName) },
    ...history.map((t) => ({
      role: t.role,
      content: expandMacros(t.content, card.name, userName),
    }) as ChatMessage),
  ];

  const tail = [byPosition('before_an'), byPosition('after_an'), card.postHistoryInstructions]
    .filter(Boolean).join('\n');
  if (tail) messages.push({ role: 'system', content: expandMacros(tail, card.name, userName) });
  const atDepth = byPosition('at_depth');
  if (atDepth) {
    const insertAt = Math.max(1, messages.length - 4);
    messages.splice(insertAt, 0, { role: 'system', content: expandMacros(atDepth, card.name, userName) });
  }
  return { messages, simulations };
}

export function traceOf(simulations: SimulationResult[]): PlaytestTurn['trace'] {
  return simulations.flatMap((s) => s.activations.map((a) => ({
    entryId: a.entry.id,
    title: a.entry.title,
    reason: a.reason,
    matchedKey: a.matchedKey,
    tokens: a.tokens,
  })));
}
