import { useEffect, useMemo, useState } from 'react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { chatCompletion, type HttpPost } from './core/agent';
import { coverageOf, runEvalCase, type EvalCase } from './core/evals';
import { PROVIDERS, fetchCatalog, type CatalogModel } from './core/providers';
import { buildPlaytestPrompt, expandMacros, traceOf, type PlaytestTurn } from './core/playtest';
import { newId, now } from './core/schema';
import type { Asset, CharacterAsset, LorebookAsset, SessionRecord, Workspace } from './core/types';
import { providerKeyName, vaultGet } from './core/vault';

const httpPost: HttpPost = async (url, headers, body) => {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.post({ url, headers, data: body });
    return { status: res.status, data: res.data, headers: res.headers };
  }
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => null) };
};

async function fetchJson(url: string): Promise<unknown> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({ url, headers: { Accept: 'application/json' } });
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function parseTurns(session: SessionRecord): PlaytestTurn[] {
  if (!session.proposalsJson) return [];
  try { return JSON.parse(session.proposalsJson) as PlaytestTurn[]; } catch { return []; }
}

export function PlaytestSessions({ ws, setWs, setNotice, onFlagToFix }: {
  ws: Workspace;
  setWs: (ws: Workspace) => void;
  setNotice: (n: string) => void;
  onFlagToFix: (session: SessionRecord, turn: PlaytestTurn) => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const characters = ws.assets.filter((a): a is CharacterAsset => a.kind === 'character');
  const session = ws.sessions.find((s) => s.id === activeId && s.kind === 'playtest');

  function newPlaytest(card: CharacterAsset) {
    const greeting = card.firstMessage || `*${card.name} looks up.*`;
    const s: SessionRecord = {
      id: newId('session'), kind: 'playtest', title: `Playtest: ${card.name}`,
      assetIds: [card.id, ...card.linkedBookIds], status: 'active',
      summary: 'Playtest chat with activation trace', createdAt: now(), updatedAt: now(),
      providerId: PROVIDERS[0]!.id, model: '',
      proposalsJson: JSON.stringify([{
        id: newId('turn'), role: 'assistant',
        content: expandMacros(greeting, card.name),
        swipes: [expandMacros(greeting, card.name), ...card.alternateGreetings.map((g) => expandMacros(g, card.name))],
        activeSwipe: 0, createdAt: now(),
      } satisfies PlaytestTurn]),
    };
    setWs({ ...ws, sessions: [s, ...ws.sessions] });
    setActiveId(s.id);
  }

  if (session) {
    return (
      <PlaytestView ws={ws} session={session} setWs={setWs} setNotice={setNotice}
        onBack={() => setActiveId(null)} onFlagToFix={onFlagToFix} />
    );
  }

  return (
    <section>
      <h2 className="section-title">Playtest</h2>
      <div className="grid">
        {characters.map((c) => (
          <button key={c.id} className="card" onClick={() => newPlaytest(c)}>
            <span className="card-kind">Playtest</span>
            <strong>{c.name}</strong>
            <span className="card-desc">{c.linkedBookIds.length} attached book(s) · activation trace per turn</span>
          </button>
        ))}
        {characters.length === 0 && <p className="empty">Create or import a character to playtest.</p>}
      </div>
      <ul className="session-rows">
        {ws.sessions.filter((s) => s.kind === 'playtest').map((s) => (
          <li key={s.id}>
            <button className="session-row" onClick={() => setActiveId(s.id)}>
              <span className={`status-dot ${s.status}`} aria-hidden />
              <span className="session-main"><strong>{s.title}</strong>
                <span>{parseTurns(s).length} turns · {s.model || 'no model picked'}</span></span>
              <em>{new Date(s.updatedAt).toLocaleDateString()}</em>
            </button>
          </li>
        ))}
      </ul>
      <EvalsPanel ws={ws} setWs={setWs} />
    </section>
  );
}

function PlaytestView({ ws, session, setWs, setNotice, onBack, onFlagToFix }: {
  ws: Workspace;
  session: SessionRecord;
  setWs: (ws: Workspace) => void;
  setNotice: (n: string) => void;
  onBack: () => void;
  onFlagToFix: (session: SessionRecord, turn: PlaytestTurn) => void;
}) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [models, setModels] = useState<CatalogModel[]>([]);
  const turns = parseTurns(session);
  const card = ws.assets.find((a): a is CharacterAsset => a.id === session.assetIds[0] && a.kind === 'character');
  const books = ws.assets.filter((a): a is LorebookAsset =>
    a.kind === 'lorebook' && session.assetIds.includes(a.id));
  const provider = PROVIDERS.find((p) => p.id === session.providerId) ?? PROVIDERS[0]!;

  useEffect(() => {
    let live = true;
    fetchCatalog(provider, fetchJson).then((m) => { if (live) setModels(m); }).catch(() => setModels([]));
    return () => { live = false; };
  }, [provider]);

  function update(patch: Partial<SessionRecord>, nextTurns?: PlaytestTurn[]) {
    setWs({
      ...ws,
      sessions: ws.sessions.map((s) => (s.id === session.id ? {
        ...s, ...patch, updatedAt: now(),
        ...(nextTurns ? { proposalsJson: JSON.stringify(nextTurns) } : {}),
      } : s)),
    });
  }

  async function generate(history: PlaytestTurn[], replaceLast: boolean) {
    if (!card || busy) return;
    setError('');
    const apiKey = await vaultGet(providerKeyName(provider.id));
    if (!apiKey) { setError(`No ${provider.name} key in the vault. Add one in Settings.`); return; }
    if (!session.model) { setError('Pick a model in the composer pill first.'); return; }
    setBusy(true);
    try {
      const { messages, simulations } = buildPlaytestPrompt(card, books, history);
      const result = await chatCompletion(
        { providerId: provider.id, baseUrl: provider.baseUrl ?? '', apiKey, model: session.model },
        messages, httpPost, { tools: false });
      const trace = traceOf(simulations);
      if (replaceLast && history.length && history[history.length - 1]!.role === 'assistant') {
        const last = history[history.length - 1]!;
        const swipes = [...(last.swipes ?? [last.content]), result.content];
        update({}, [...history.slice(0, -1), {
          ...last, content: result.content, swipes, activeSwipe: swipes.length - 1, trace,
        }]);
      } else {
        update({}, [...history, {
          id: newId('turn'), role: 'assistant', content: result.content,
          swipes: [result.content], activeSwipe: 0, trace, createdAt: now(),
        }]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      update({}, history);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    const history = [...turns, { id: newId('turn'), role: 'user' as const, content: text, createdAt: now() }];
    update({}, history);
    await generate(history, false);
  }

  function forkAt(index: number) {
    const fork: SessionRecord = {
      ...session, id: newId('session'), title: `${session.title} (branch)`,
      createdAt: now(), updatedAt: now(),
      proposalsJson: JSON.stringify(turns.slice(0, index + 1)),
    };
    setWs({ ...ws, sessions: [fork, ...ws.sessions] });
    setNotice('Branched — find it in the playtest list.');
  }

  if (!card) return <p className="empty">Character for this playtest no longer exists.</p>;

  return (
    <section className="editor">
      <div className="editor-head">
        <button onClick={onBack}>← Playtests</button>
        <div><span className="card-kind">Playtest</span><h1>{card.name}</h1></div>
        <span className="card-meta">{books.length} book(s) · trace on every reply</span>
      </div>
      <div className="chat-log">
        {turns.map((t, i) => (
          <article key={t.id} className={`chat-msg ${t.role}`}>
            <span className="card-kind">{t.role === 'user' ? 'You' : card.name}</span>
            <p>{t.content}</p>
            {t.trace && t.trace.length > 0 && (
              <div className="trace">
                fired: {t.trace.map((x) => `${x.title} (${x.reason}${x.matchedKey ? ` "${x.matchedKey}"` : ''}, ~${x.tokens}tok)`).join(' · ')}
              </div>
            )}
            <div className="swipe-row">
              {t.role === 'assistant' && (t.swipes?.length ?? 0) > 1 && (
                <>
                  <button aria-label="Previous swipe" onClick={() => {
                    const idx = Math.max(0, (t.activeSwipe ?? 0) - 1);
                    update({}, turns.map((x, j) => j === i ? { ...x, activeSwipe: idx, content: x.swipes![idx]! } : x));
                  }}>‹</button>
                  <span className="card-meta">{(t.activeSwipe ?? 0) + 1}/{t.swipes!.length}</span>
                  <button aria-label="Next swipe" onClick={() => {
                    const idx = Math.min(t.swipes!.length - 1, (t.activeSwipe ?? 0) + 1);
                    update({}, turns.map((x, j) => j === i ? { ...x, activeSwipe: idx, content: x.swipes![idx]! } : x));
                  }}>›</button>
                </>
              )}
              {t.role === 'assistant' && i === turns.length - 1 && (
                <button disabled={busy} onClick={() => void generate(turns, true)}>↻ Swipe (regenerate)</button>
              )}
              <button onClick={() => forkAt(i)}>Branch here</button>
              <button onClick={() => onFlagToFix(session, t)}>⚑ Flag to fix</button>
            </div>
          </article>
        ))}
        {busy && <p className="hint">{card.name} is typing…</p>}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="composer">
        <textarea rows={3} value={draft} onChange={(e) => setDraft(e.target.value)}
          placeholder={`Message ${card.name}…`}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(); }} />
        <div className="composer-pills">
          <select aria-label="Provider" value={provider.id}
            onChange={(e) => update({ providerId: e.target.value, model: '' })}>
            {PROVIDERS.filter((p) => p.status === 'catalog-live').map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select aria-label="Model" value={session.model ?? ''}
            onChange={(e) => update({ model: e.target.value })}>
            <option value="">{models.length ? 'Pick model…' : 'Loading models…'}</option>
            {models.slice(0, 200).map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
          </select>
          <button className="primary" disabled={busy} onClick={() => void send()}>Send</button>
        </div>
      </div>
    </section>
  );
}

function EvalsPanel({ ws, setWs }: { ws: Workspace; setWs: (ws: Workspace) => void }) {
  const books = ws.assets.filter((a): a is LorebookAsset => a.kind === 'lorebook');
  const [bookId, setBookId] = useState(books[0]?.id ?? '');
  const book = books.find((b) => b.id === bookId) ?? books[0];
  const cases = useMemo<EvalCase[]>(() => {
    const raw = book?.extensions['evalCases'];
    return Array.isArray(raw) ? (raw as EvalCase[]) : [];
  }, [book]);
  const results = useMemo(() => (book ? cases.map((c) => runEvalCase(book, c)) : []), [book, cases]);
  const coverage = useMemo(() => (book ? coverageOf(book, results, cases) : null), [book, results, cases]);

  function saveCases(next: EvalCase[]) {
    if (!book) return;
    setWs({
      ...ws,
      assets: ws.assets.map((a: Asset) => (a.id === book.id
        ? { ...a, extensions: { ...a.extensions, evalCases: next }, updatedAt: now() } : a)),
    });
  }

  return (
    <section>
      <h2 className="section-title">Evals</h2>

      {book && (
        <article className="panel">
          <div className="row">
            <strong>Activation evals</strong>
            <select aria-label="Eval book" value={book.id} onChange={(e) => setBookId(e.target.value)}
              style={{ width: 'auto' }}>
              {books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <p className="card-meta">
            {results.filter((r) => r.passed).length}/{results.length} cases passing
            {coverage ? ` · coverage ${coverage.percent}% of ${coverage.totalEntries} entries` : ''}
          </p>
          {coverage && coverage.neverActivatedTitles.length > 0 && cases.length > 0 && (
            <p className="card-meta">Never activated by evals: {coverage.neverActivatedTitles.slice(0, 12).join(', ')}</p>
          )}
          <ul className="entries">
            {cases.map((c, i) => (
              <li key={c.id}>
                <div className="row">
                  <strong><span className={results[i]?.passed ? 'eval-pass' : 'eval-fail'}>
                    {results[i]?.passed ? '✓' : '✗'}</span> {c.name}</strong>
                  <button className="danger" onClick={() => saveCases(cases.filter((x) => x.id !== c.id))}>Delete</button>
                </div>
                <span className="entry-keys">input: {c.input}</span>
                {results[i] && !results[i]!.passed && (
                  <span className="error">{results[i]!.failures.join('; ')}</span>
                )}
                <span className="card-meta">fired: {results[i]?.activatedTitles.join(', ') || 'nothing'}</span>
              </li>
            ))}
          </ul>
          <EvalCaseForm book={book} onAdd={(c) => saveCases([...cases, c])} />
        </article>
      )}
    </section>
  );
}

function EvalCaseForm({ book, onAdd }: { book: LorebookAsset; onAdd: (c: EvalCase) => void }) {
  const [name, setName] = useState('');
  const [input, setInput] = useState('');
  const [expect, setExpect] = useState('');
  const [silent, setSilent] = useState('');
  const titles = book.entries.map((e) => e.title).join(', ');
  return (
    <div>
      <h3>New eval case</h3>
      <label className="field"><span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Mara mentioned" /></label>
      <label className="field"><span>Chat input</span>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Mara waves from the dock" /></label>
      <label className="field"><span>Must activate (titles, comma-separated)</span>
        <input value={expect} onChange={(e) => setExpect(e.target.value)} placeholder={titles.slice(0, 60)} /></label>
      <label className="field"><span>Must stay silent</span>
        <input value={silent} onChange={(e) => setSilent(e.target.value)} /></label>
      <button className="primary" disabled={!name.trim() || !input.trim()} onClick={() => {
        onAdd({
          id: newId('eval'), name: name.trim(), input: input.trim(),
          expectActivated: expect.split(',').map((s) => s.trim()).filter(Boolean),
          expectSilent: silent.split(',').map((s) => s.trim()).filter(Boolean),
          promptIncludes: [], promptExcludes: [],
        });
        setName(''); setInput(''); setExpect(''); setSilent('');
      }}>Add case</button>
    </div>
  );
}
