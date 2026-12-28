import { describe, expect, it } from 'vitest';
import { applyProposal, assetContext, chatCompletion, toolCallsToProposal } from './agent';
import { createCharacter, createEntry, createLorebook } from './schema';

const book = () => createLorebook('Aurora', [
  createEntry({ title: 'Mara', keys: ['Mara'], content: 'Old.' }),
]);

describe('patch proposals', () => {
  it('tool calls become hunks; only accepted apply', () => {
    const b = book();
    const proposal = toolCallsToProposal('s1', [
      { id: '1', name: 'propose_entry_create', args: { bookId: b.id, title: 'Tidebinding', keys: ['Tidebinding'], content: 'Sea magic.', rationale: 'gap' } },
      { id: '2', name: 'propose_entry_update', args: { bookId: b.id, entryId: b.entries[0]!.id, content: 'New.', rationale: 'richer' } },
      { id: '3', name: 'propose_entry_delete', args: { bookId: b.id, entryId: b.entries[0]!.id, rationale: 'no' } },
    ], [b]);
    expect(proposal.hunks).toHaveLength(3);
    proposal.hunks[0]!.status = 'accepted';
    proposal.hunks[1]!.status = 'accepted';
    const next = applyProposal([b], proposal)[0]!;
    expect(next.kind === 'lorebook' && next.entries).toHaveLength(2);
    expect(next.kind === 'lorebook' && next.entries[0]!.content).toBe('New.');
  });
  it('unknown ids are dropped, not crashed', () => {
    const proposal = toolCallsToProposal('s1', [
      { id: '1', name: 'propose_entry_create', args: { bookId: 'nope', title: 'X', keys: [], content: '', rationale: '' } },
    ], [book()]);
    expect(proposal.hunks).toHaveLength(0);
  });
  it('context includes ids the model needs', () => {
    const b = book();
    const ctx = assetContext([b, createCharacter('Mara')]);
    expect(ctx).toContain(b.id);
    expect(ctx).toContain(b.entries[0]!.id);
  });
});

describe('chat client', () => {
  it('parses tool calls and venice warnings, sends venice_parameters', async () => {
    let seenBody: Record<string, unknown> = {};
    const result = await chatCompletion(
      { providerId: 'venice', baseUrl: 'https://api.venice.ai/api/v1', apiKey: 'k', model: 'm' },
      [{ role: 'user', content: 'hi' }],
      async (_url, _headers, body) => {
        seenBody = body as Record<string, unknown>;
        return {
          status: 200,
          headers: { 'x-venice-ignored-parameters': 'temperature' },
          data: { choices: [{ message: { content: 'ok', tool_calls: [
            { id: 'c1', function: { name: 'propose_entry_create', arguments: '{"bookId":"b"}' } },
          ] } }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
        };
      });
    expect(seenBody['venice_parameters']).toBeTruthy();
    expect(result.toolCalls[0]!.name).toBe('propose_entry_create');
    expect(result.warnings[0]).toContain('temperature');
    expect(result.usage?.promptTokens).toBe(10);
  });
  it('provider errors throw with status, no retry', async () => {
    let calls = 0;
    await expect(chatCompletion(
      { providerId: 'anonrouter', baseUrl: 'https://api.anonrouter.ai/v1', apiKey: 'k', model: 'm' },
      [{ role: 'user', content: 'hi' }],
      async () => { calls += 1; return { status: 429, data: { error: 'rate' } }; },
    )).rejects.toThrow('429');
    expect(calls).toBe(1);
  });
});
