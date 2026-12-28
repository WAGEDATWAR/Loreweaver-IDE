import { createEntry, newId, now } from './schema';
import type { Asset, CharacterAsset, LorebookAsset, LoreEntry } from './types';

/**
 * Agent core (M4): OpenAI-compatible chat with tool calling for Anonrouter,
 * Venice, and generic endpoints. Agents never write directly — every mutation
 * is a PatchProposal reviewed hunk-by-hunk in the Changes pane (D-5, D-10).
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolCalls?: Array<{ id: string; name: string; arguments: string }>;
}

export interface AgentToolCall { id: string; name: string; args: Record<string, unknown> }

export interface ChatResult {
  content: string;
  toolCalls: AgentToolCall[];
  usage?: { promptTokens?: number; completionTokens?: number };
  warnings: string[];
}

export type HttpPost = (url: string, headers: Record<string, string>, body: unknown) =>
  Promise<{ status: number; data: unknown; headers?: Record<string, string> }>;

export const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'propose_entry_create',
      description: 'Propose a new lorebook entry. The user reviews before it is added.',
      parameters: {
        type: 'object',
        properties: {
          bookId: { type: 'string' }, title: { type: 'string' },
          keys: { type: 'array', items: { type: 'string' } },
          content: { type: 'string' }, constant: { type: 'boolean' },
          order: { type: 'number' }, rationale: { type: 'string' },
        },
        required: ['bookId', 'title', 'keys', 'content', 'rationale'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_entry_update',
      description: 'Propose changes to an existing lorebook entry (title, keys, content, enabled, constant, order).',
      parameters: {
        type: 'object',
        properties: {
          bookId: { type: 'string' }, entryId: { type: 'string' },
          title: { type: 'string' }, keys: { type: 'array', items: { type: 'string' } },
          content: { type: 'string' }, enabled: { type: 'boolean' },
          constant: { type: 'boolean' }, order: { type: 'number' },
          rationale: { type: 'string' },
        },
        required: ['bookId', 'entryId', 'rationale'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_entry_delete',
      description: 'Propose deleting a lorebook entry.',
      parameters: {
        type: 'object',
        properties: {
          bookId: { type: 'string' }, entryId: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['bookId', 'entryId', 'rationale'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_card_update',
      description: 'Propose changes to character card text fields.',
      parameters: {
        type: 'object',
        properties: {
          cardId: { type: 'string' },
          description: { type: 'string' }, personality: { type: 'string' },
          scenario: { type: 'string' }, firstMessage: { type: 'string' },
          exampleMessages: { type: 'string' }, systemPrompt: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['cardId', 'rationale'],
      },
    },
  },
] as const;

export interface PatchHunk {
  id: string;
  kind: 'entry-create' | 'entry-update' | 'entry-delete' | 'card-update';
  assetId: string;
  assetName: string;
  entryId?: string;
  title: string;
  rationale: string;
  /** Human-readable before/after lines for the Changes pane. */
  before: string;
  after: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface PatchProposal {
  id: string;
  sessionId: string;
  createdAt: number;
  hunks: PatchHunk[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strArray = (v: unknown): string[] =>
  (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Turn model tool calls into reviewable hunks against the current workspace. */
export function toolCallsToProposal(
  sessionId: string, calls: AgentToolCall[], assets: Asset[],
): PatchProposal {
  const hunks: PatchHunk[] = [];
  for (const call of calls) {
    const a = call.args;
    if (call.name === 'propose_entry_create') {
      const book = assets.find((x): x is LorebookAsset => x.id === a['bookId'] && x.kind === 'lorebook');
      if (!book) continue;
      hunks.push({
        id: newId('hunk'), kind: 'entry-create', assetId: book.id, assetName: book.name,
        title: `New entry "${str(a['title'])}"`, rationale: str(a['rationale']),
        before: '(does not exist)',
        after: `keys: ${strArray(a['keys']).join(', ')}\n${str(a['content'])}`,
        payload: a, status: 'pending',
      });
    } else if (call.name === 'propose_entry_update' || call.name === 'propose_entry_delete') {
      const book = assets.find((x): x is LorebookAsset => x.id === a['bookId'] && x.kind === 'lorebook');
      const entry = book?.entries.find((e) => e.id === a['entryId']);
      if (!book || !entry) continue;
      const isDelete = call.name === 'propose_entry_delete';
      hunks.push({
        id: newId('hunk'), kind: isDelete ? 'entry-delete' : 'entry-update',
        assetId: book.id, assetName: book.name, entryId: entry.id,
        title: `${isDelete ? 'Delete' : 'Update'} entry "${entry.title}"`,
        rationale: str(a['rationale']),
        before: `keys: ${entry.keys.join(', ')}\n${entry.content}`,
        after: isDelete ? '(deleted)' :
          `keys: ${(a['keys'] ? strArray(a['keys']) : entry.keys).join(', ')}\n${str(a['content']) || entry.content}`,
        payload: a, status: 'pending',
      });
    } else if (call.name === 'propose_card_update') {
      const card = assets.find((x): x is CharacterAsset => x.id === a['cardId'] && x.kind === 'character');
      if (!card) continue;
      const fields = ['description', 'personality', 'scenario', 'firstMessage', 'exampleMessages', 'systemPrompt']
        .filter((f) => typeof a[f] === 'string');
      hunks.push({
        id: newId('hunk'), kind: 'card-update', assetId: card.id, assetName: card.name,
        title: `Update card "${card.name}" (${fields.join(', ')})`,
        rationale: str(a['rationale']),
        before: fields.map((f) => `${f}: ${String(card[f as keyof CharacterAsset] ?? '')}`).join('\n'),
        after: fields.map((f) => `${f}: ${str(a[f])}`).join('\n'),
        payload: a, status: 'pending',
      });
    }
  }
  return { id: newId('patch'), sessionId, createdAt: now(), hunks };
}

/** Apply accepted hunks. Returns new assets array; rejected/pending untouched. */
export function applyProposal(assets: Asset[], proposal: PatchProposal): Asset[] {
  let next = assets;
  for (const hunk of proposal.hunks) {
    if (hunk.status !== 'accepted') continue;
    const a = hunk.payload;
    next = next.map((asset) => {
      if (asset.id !== hunk.assetId) return asset;
      if (asset.kind === 'lorebook' && hunk.kind === 'entry-create') {
        const entry = createEntry({
          title: str(a['title']) || 'Untitled entry',
          keys: strArray(a['keys']),
          content: str(a['content']),
          constant: Boolean(a['constant']),
          order: typeof a['order'] === 'number' ? a['order'] : 100,
        });
        return { ...asset, entries: [...asset.entries, entry], updatedAt: now() };
      }
      if (asset.kind === 'lorebook' && hunk.kind === 'entry-delete') {
        return { ...asset, entries: asset.entries.filter((e) => e.id !== hunk.entryId), updatedAt: now() };
      }
      if (asset.kind === 'lorebook' && hunk.kind === 'entry-update') {
        return {
          ...asset, updatedAt: now(),
          entries: asset.entries.map((e): LoreEntry => {
            if (e.id !== hunk.entryId) return e;
            return {
              ...e,
              title: str(a['title']) || e.title,
              keys: a['keys'] ? strArray(a['keys']) : e.keys,
              content: str(a['content']) || e.content,
              enabled: typeof a['enabled'] === 'boolean' ? a['enabled'] : e.enabled,
              constant: typeof a['constant'] === 'boolean' ? a['constant'] : e.constant,
              order: typeof a['order'] === 'number' ? a['order'] : e.order,
              updatedAt: now(),
            };
          }),
        };
      }
      if (asset.kind === 'character' && hunk.kind === 'card-update') {
        const patch: Partial<CharacterAsset> = {};
        for (const f of ['description', 'personality', 'scenario', 'firstMessage', 'exampleMessages', 'systemPrompt'] as const) {
          if (typeof a[f] === 'string') patch[f] = str(a[f]);
        }
        return { ...asset, ...patch, updatedAt: now() };
      }
      return asset;
    });
  }
  return next;
}

/** Compact context block describing the assets an agent session may touch. */
export function assetContext(assets: Asset[], maxEntriesPerBook = 60): string {
  const lines: string[] = [];
  for (const asset of assets) {
    if (asset.kind === 'lorebook') {
      lines.push(`LOREBOOK id=${asset.id} name="${asset.name}" entries=${asset.entries.length}`);
      for (const e of asset.entries.slice(0, maxEntriesPerBook)) {
        lines.push(`  ENTRY id=${e.id} title="${e.title}" keys=[${e.keys.join(', ')}]${e.constant ? ' constant' : ''}${e.enabled ? '' : ' disabled'}`);
        lines.push(`    ${e.content.slice(0, 400).replace(/\n/g, ' ')}`);
      }
      if (asset.entries.length > maxEntriesPerBook) {
        lines.push(`  …and ${asset.entries.length - maxEntriesPerBook} more entries (not shown)`);
      }
    } else if (asset.kind === 'character') {
      lines.push(`CHARACTER id=${asset.id} name="${asset.name}"`);
      lines.push(`  description: ${asset.description.slice(0, 600)}`);
      lines.push(`  personality: ${asset.personality.slice(0, 300)}`);
      lines.push(`  scenario: ${asset.scenario.slice(0, 300)}`);
      lines.push(`  firstMessage: ${asset.firstMessage.slice(0, 300)}`);
    } else {
      lines.push(`${asset.kind.toUpperCase()} id=${asset.id} name="${asset.name}": ${asset.body.slice(0, 400)}`);
    }
  }
  return lines.join('\n');
}

export interface ProviderChatConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** One chat completion. No automatic retries (Anonrouter rule; good practice everywhere). */
export async function chatCompletion(
  config: ProviderChatConfig,
  messages: ChatMessage[],
  post: HttpPost,
  options: { tools?: boolean; veniceDisableSystemPrompt?: boolean } = {},
): Promise<ChatResult> {
  const body: Record<string, unknown> = {
    model: config.model,
    messages: messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.toolCallId ? { tool_call_id: m.toolCallId } : {}),
      ...(m.toolCalls ? {
        tool_calls: m.toolCalls.map((t) => ({
          id: t.id, type: 'function', function: { name: t.name, arguments: t.arguments },
        })),
      } : {}),
    })),
  };
  if (options.tools !== false) body['tools'] = AGENT_TOOLS;
  if (config.providerId === 'venice') {
    body['venice_parameters'] = {
      include_venice_system_prompt: !options.veniceDisableSystemPrompt,
    };
  }
  const res = await post(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    Authorization: `Bearer ${config.apiKey}`,
    'Content-Type': 'application/json',
  }, body);
  const data = (typeof res.data === 'string' ? safeParse(res.data) : res.data) as Record<string, unknown> | null;
  if (res.status >= 400 || !data) {
    const detail = data ? JSON.stringify(data).slice(0, 300) : 'empty response';
    throw new Error(`Provider error HTTP ${res.status}: ${detail}`);
  }
  const warnings: string[] = [];
  const ignored = res.headers?.['x-venice-ignored-parameters'] ?? res.headers?.['X-Venice-Ignored-Parameters'];
  if (ignored) warnings.push(`Venice ignored parameters: ${ignored}`);
  const choices = data['choices'] as Array<Record<string, unknown>> | undefined;
  const message = (choices?.[0]?.['message'] ?? {}) as Record<string, unknown>;
  const rawCalls = (message['tool_calls'] as Array<Record<string, unknown>> | undefined) ?? [];
  const toolCalls: AgentToolCall[] = rawCalls.map((c, i) => {
    const fn = (c['function'] ?? {}) as Record<string, unknown>;
    let args: Record<string, unknown> = {};
    try { args = JSON.parse(str(fn['arguments']) || '{}') as Record<string, unknown>; } catch { args = {}; }
    return { id: str(c['id']) || `call-${i}`, name: str(fn['name']), args };
  });
  const usage = data['usage'] as Record<string, unknown> | undefined;
  return {
    content: str(message['content']),
    toolCalls,
    usage: usage ? {
      promptTokens: typeof usage['prompt_tokens'] === 'number' ? usage['prompt_tokens'] : undefined,
      completionTokens: typeof usage['completion_tokens'] === 'number' ? usage['completion_tokens'] : undefined,
    } : undefined,
    warnings,
  };
}

function safeParse(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

export interface Recipe { id: string; name: string; tagline: string; systemPrompt: string }

export const RECIPES: Recipe[] = [
  {
    id: 'lore-architect', name: 'Lore Architect',
    tagline: 'Design and expand lorebook coverage',
    systemPrompt: 'You are the Lore Architect inside Loreweaver IDE, an expert at SillyTavern lorebooks. ' +
      'Write detailed, prose-rich, roleplay-feeding entries — never bland note sheets. Keys should be the ' +
      'names, aliases and phrases a chat will actually mention. Prefer propose_entry_create/update tools ' +
      'for every change; explain briefly in chat, put the real work in tool calls with a rationale.',
  },
  {
    id: 'character-smith', name: 'Character Smith',
    tagline: 'Forge and refine character cards',
    systemPrompt: 'You are the Character Smith inside Loreweaver IDE. You write vivid, playable character ' +
      'cards: concrete voice, wants, flaws, and hooks. Use {{char}} and {{user}} macros. Propose card ' +
      'changes with propose_card_update; keep permanent-token cost in mind and say what you trimmed.',
  },
  {
    id: 'continuity-auditor', name: 'Continuity Auditor',
    tagline: 'Find contradictions, dead keys, gaps',
    systemPrompt: 'You are the Continuity Auditor inside Loreweaver IDE. Audit the provided assets for ' +
      'contradictions, dead entries (no keys, not constant), key collisions, missing coverage and ' +
      'spoiler leaks. Report findings first; propose fixes as tool calls only for clear-cut issues.',
  },
  {
    id: 'key-tuner', name: 'Key Tuner',
    tagline: 'Tune activation keys and orders',
    systemPrompt: 'You are the Key Tuner inside Loreweaver IDE. Optimize lorebook activation: keys a chat ' +
      'will really produce, secondary keys for disambiguation, sensible orders, constant only for true ' +
      'premise material. Propose changes with propose_entry_update and justify each key change.',
  },
];
