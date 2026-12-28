import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { analyzeBook, backlinks, estimateTokens } from './core/analysis';
import { bulkReplace, mergeEntries, renameKey, splitEntry } from './core/refactor';
import { simulate } from './core/simulation';
import { createEntry, now } from './core/schema';
import type { EntryPosition, InjectionRole, LorebookAsset, LoreEntry, SelectiveLogic } from './core/types';

function CodeEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!hostRef.current) return;
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), highlightActiveLine(), history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown(), EditorView.lineWrapping,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
          }),
          EditorView.theme({
            '&': { fontSize: '14px', backgroundColor: 'var(--surface-2)', color: 'var(--text)',
              borderRadius: '10px', border: '1px solid var(--border)' },
            '.cm-content': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', padding: '12px 0' },
            '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted)', border: 'none' },
            '.cm-activeLine': { backgroundColor: 'rgba(201,167,255,0.08)' },
            '.cm-cursor': { borderLeftColor: 'var(--accent)' },
            '&.cm-focused': { outline: '1px solid var(--accent)' },
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => { view.destroy(); viewRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (view && view.state.doc.toString() !== value) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div ref={hostRef} className="code-editor" />;
}

type Tab = 'edit' | 'problems' | 'simulate' | 'graph' | 'refactor' | 'source';
import { SourceEditor } from './SourceEditor';

export function LorebookEditor({ book, onChange, onBack }: {
  book: LorebookAsset;
  onChange: (book: LorebookAsset) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<Tab>('edit');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(book.entries[0]?.id ?? null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [chatText, setChatText] = useState('');
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [notice, setNotice] = useState('');

  const entry = book.entries.find((e) => e.id === selectedId) ?? book.entries[0];
  const problems = useMemo(() => analyzeBook(book), [book]);
  const simulation = useMemo(() => simulate(book, chatText), [book, chatText]);
  const q = query.trim().toLowerCase();
  const listed = book.entries.filter((e) => !q ||
    e.title.toLowerCase().includes(q) || e.keys.some((k) => k.toLowerCase().includes(q)));
  const shown = listed.slice(0, 300);

  function updateEntry(id: string, patch: Partial<LoreEntry>) {
    onChange({ ...book, updatedAt: now(),
      entries: book.entries.map((e) => (e.id === id ? { ...e, ...patch, updatedAt: now() } : e)) });
  }

  return (
    <section className="editor">
      <div className="editor-head">
        <button onClick={onBack}>← Library</button>
        <div>
          <span className="card-kind">Lorebook IDE</span>
          <h1>{book.name}</h1>
        </div>
        <span className="card-meta">{book.entries.length} entries · ~{book.entries.reduce((n, e) => n + estimateTokens(e.content), 0).toLocaleString()} tokens</span>
      </div>
      {notice && <div className="notice" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}>×</button></div>}
      <div className="chips" role="tablist">
        {(['edit', 'problems', 'simulate', 'graph', 'refactor', 'source'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t}
            className={tab === t ? 'chip active' : 'chip'} onClick={() => setTab(t)}>
            {t}{t === 'problems' && problems.length ? ` (${problems.length})` : ''}
          </button>
        ))}
      </div>

      {tab === 'edit' && (
        <div className="editor-grid">
          <aside className="entry-pane">
            <div className="row">
              <input className="search" placeholder="Filter entries…" value={query}
                onChange={(e) => setQuery(e.target.value)} aria-label="Filter entries" />
              <button onClick={() => {
                const e = createEntry({ title: 'New entry' });
                onChange({ ...book, entries: [e, ...book.entries] });
                setSelectedId(e.id);
              }}>+</button>
            </div>
            <p className="card-meta">{listed.length} entries{listed.length > shown.length ? `, showing ${shown.length}` : ''}</p>
            <ul className="entry-nav">
              {shown.map((e) => (
                <li key={e.id} className={entry?.id === e.id ? 'active' : ''}>
                  <input type="checkbox" aria-label={`Select ${e.title}`} checked={checked.has(e.id)}
                    onChange={(ev) => {
                      const next = new Set(checked);
                      if (ev.target.checked) next.add(e.id); else next.delete(e.id);
                      setChecked(next);
                    }} />
                  <button className="entry-nav-btn" onClick={() => setSelectedId(e.id)}>
                    <strong className={e.enabled ? '' : 'disabled-text'}>{e.title}</strong>
                    <span>{e.keys.slice(0, 3).join(' · ') || (e.constant ? 'constant' : 'no keys')} · {e.order}</span>
                  </button>
                </li>
              ))}
            </ul>
            {checked.size >= 2 && (
              <button onClick={() => {
                onChange(mergeEntries(book, [...checked]));
                setNotice(`Merged ${checked.size} entries.`);
                setChecked(new Set());
              }}>Merge {checked.size} checked</button>
            )}
          </aside>

          {entry ? (
            <article className="entry-editor">
              <label className="field"><span>Title</span>
                <input value={entry.title} onChange={(e) => updateEntry(entry.id, { title: e.target.value })} />
              </label>
              <label className="field"><span>Keys (comma-separated, /regex/ supported)</span>
                <input value={entry.keys.join(', ')}
                  onChange={(e) => updateEntry(entry.id, { keys: e.target.value.split(',').map((k) => k.trim()).filter(Boolean) })} />
              </label>
              <label className="field"><span>Secondary keys</span>
                <input value={entry.secondaryKeys.join(', ')}
                  onChange={(e) => updateEntry(entry.id, { secondaryKeys: e.target.value.split(',').map((k) => k.trim()).filter(Boolean) })} />
              </label>
              <span className="field-label">Content · ~{estimateTokens(entry.content)} tokens</span>
              <CodeEditor key={entry.id} value={entry.content}
                onChange={(v) => updateEntry(entry.id, { content: v })} />
              <div className="field-grid">
                <label className="field"><span>Order</span>
                  <input type="number" value={entry.order}
                    onChange={(e) => updateEntry(entry.id, { order: Number(e.target.value) || 100 })} /></label>
                <label className="field"><span>Position</span>
                  <select value={entry.position}
                    onChange={(e) => updateEntry(entry.id, { position: e.target.value as EntryPosition })}>
                    {(['before_char', 'after_char', 'before_an', 'after_an', 'at_depth', 'em_top', 'em_bottom', 'outlet'] as EntryPosition[])
                      .map((p) => <option key={p} value={p}>{p}</option>)}
                  </select></label>
                <label className="field"><span>Depth</span>
                  <input type="number" value={entry.depth ?? 4}
                    onChange={(e) => updateEntry(entry.id, { depth: Number(e.target.value) })} /></label>
                <label className="field"><span>Role</span>
                  <select value={entry.role ?? 'system'}
                    onChange={(e) => updateEntry(entry.id, { role: e.target.value as InjectionRole })}>
                    {(['system', 'user', 'assistant'] as InjectionRole[]).map((r) => <option key={r} value={r}>{r}</option>)}
                  </select></label>
                <label className="field"><span>Selective logic</span>
                  <select value={entry.selectiveLogic}
                    onChange={(e) => updateEntry(entry.id, { selectiveLogic: e.target.value as SelectiveLogic })}>
                    {(['and_any', 'and_all', 'not_any', 'not_all'] as SelectiveLogic[]).map((r) => <option key={r} value={r}>{r}</option>)}
                  </select></label>
                <label className="field"><span>Probability %</span>
                  <input type="number" min={0} max={100} value={entry.probability}
                    onChange={(e) => { const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                      updateEntry(entry.id, { probability: v, useProbability: v < 100 }); }} /></label>
                <label className="field"><span>Group</span>
                  <input value={entry.group ?? ''} onChange={(e) => updateEntry(entry.id, { group: e.target.value || undefined })} /></label>
                <label className="field"><span>Group weight</span>
                  <input type="number" value={entry.groupWeight ?? 100}
                    onChange={(e) => updateEntry(entry.id, { groupWeight: Number(e.target.value) })} /></label>
                <label className="field"><span>Sticky</span>
                  <input type="number" value={entry.sticky ?? 0}
                    onChange={(e) => updateEntry(entry.id, { sticky: Number(e.target.value) })} /></label>
                <label className="field"><span>Cooldown</span>
                  <input type="number" value={entry.cooldown ?? 0}
                    onChange={(e) => updateEntry(entry.id, { cooldown: Number(e.target.value) })} /></label>
                <label className="field"><span>Delay</span>
                  <input type="number" value={entry.delay ?? 0}
                    onChange={(e) => updateEntry(entry.id, { delay: Number(e.target.value) })} /></label>
                <label className="field"><span>Scan depth</span>
                  <input type="number" value={entry.scanDepth ?? ''}
                    onChange={(e) => updateEntry(entry.id, { scanDepth: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
              </div>
              <div className="checks">
                {([
                  ['enabled', 'Enabled'], ['constant', 'Constant'], ['selective', 'Selective'],
                  ['caseSensitive', 'Case sensitive'], ['matchWholeWords', 'Whole words'],
                  ['groupScoring', 'Group scoring'], ['excludeRecursion', 'Exclude recursion'],
                  ['preventRecursion', 'Prevent recursion'],
                ] as Array<[keyof LoreEntry, string]>).map(([key, label]) => (
                  <label key={key} className="check">
                    <input type="checkbox" checked={Boolean(entry[key])}
                      onChange={(e) => updateEntry(entry.id, { [key]: e.target.checked } as Partial<LoreEntry>)} />
                    {label}
                  </label>
                ))}
              </div>
              <label className="field"><span>Notes (never exported)</span>
                <textarea rows={2} value={entry.notes} onChange={(e) => updateEntry(entry.id, { notes: e.target.value })} />
              </label>
              <div className="actions">
                <button onClick={() => {
                  const { book: next, created } = splitEntry(book, entry.id);
                  onChange(next);
                  setNotice(created ? `Split into ${created + 1} entries.` : 'Nothing to split (needs headings or paragraphs).');
                }}>Split entry</button>
                <button className="danger" onClick={() => {
                  if (window.confirm(`Delete entry "${entry.title}"?`)) {
                    onChange({ ...book, entries: book.entries.filter((e) => e.id !== entry.id) });
                    setSelectedId(null);
                  }
                }}>Delete entry</button>
              </div>
              <h3>Backlinks</h3>
              <ul className="members">
                {backlinks(book, entry).map((b) => (
                  <li key={b.id}><button className="linklike" onClick={() => setSelectedId(b.id)}>{b.title}</button>
                    <em>mentions this entry</em></li>
                ))}
                {backlinks(book, entry).length === 0 && <li className="hint">No other entry mentions this one.</li>}
              </ul>
            </article>
          ) : <p className="empty">No entries yet. Add one with +.</p>}
        </div>
      )}

      {tab === 'source' && (
        <SourceEditor label={book.name} value={book}
          onApply={(next) => onChange({ ...next, id: book.id, kind: 'lorebook' })} />
      )}
      {tab === 'problems' && (
        <section>
          {problems.length === 0 && <p className="empty">No problems found. Clean book.</p>}
          <ul className="entries">
            {problems.map((p, i) => (
              <li key={i}>
                <div className="row">
                  <strong className={`severity-${p.severity}`}>{p.severity}</strong>
                  {p.fix && <button onClick={() => { onChange(p.fix!.apply(book)); setNotice(`Fixed: ${p.fix!.label}`); }}>{p.fix.label}</button>}
                </div>
                <span>{p.message}</span>
                {p.entryIds.length > 0 && (
                  <span className="inline-actions">
                    {p.entryIds.slice(0, 6).map((id) => {
                      const e = book.entries.find((x) => x.id === id);
                      return e ? <button key={id} className="linklike"
                        onClick={() => { setSelectedId(id); setTab('edit'); }}>{e.title}</button> : null;
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === 'simulate' && (
        <section>
          <label className="field"><span>Chat text to scan</span>
            <textarea rows={5} value={chatText} onChange={(e) => setChatText(e.target.value)}
              placeholder="Paste recent chat messages; constant entries always fire, keys match, recursion scans activated content." />
          </label>
          <p className={simulation.overBudget ? 'error' : 'card-meta'}>
            {simulation.activations.length} activated · ~{simulation.totalTokens.toLocaleString()} / {simulation.budget.toLocaleString()} tokens
            {simulation.overBudget ? ' — over budget' : ''}
          </p>
          <ul className="entries">
            {simulation.activations.map((a) => (
              <li key={a.entry.id}>
                <div className="row"><strong>{a.entry.title}</strong>
                  <em>{a.reason}{a.matchedKey ? ` · "${a.matchedKey}"` : ''} · round {a.round} · ~{a.tokens} tok
                    {a.entry.probability < 100 ? ` · ${a.entry.probability}% chance` : ''}</em></div>
                <span className="entry-content">{a.entry.content.slice(0, 200)}</span>
              </li>
            ))}
          </ul>
          {simulation.skipped.length > 0 && (<>
            <h3>Skipped</h3>
            <ul className="members">
              {simulation.skipped.map((s, i) => <li key={i}><span>{s.entry.title}</span><em>{s.reason}</em></li>)}
            </ul>
          </>)}
          <h3>Prompt inspector</h3>
          {simulation.prompt.map((p) => (
            <article key={p.position} className="panel">
              <span className="card-kind">{p.position}</span>
              <pre className="prompt-text">{p.text}</pre>
            </article>
          ))}
          {simulation.prompt.length === 0 && <p className="empty">Nothing would be injected.</p>}
        </section>
      )}

      {tab === 'graph' && (
        <section>
          <p className="hint">Mention graph: each entry and the entries that mention it. Tap to open.</p>
          <ul className="entries">
            {book.entries.slice(0, 200).map((e) => {
              const links = backlinks(book, e);
              return (
                <li key={e.id}>
                  <button className="linklike" onClick={() => { setSelectedId(e.id); setTab('edit'); }}>{e.title}</button>
                  <span className="entry-keys">
                    {links.length ? `← mentioned by ${links.map((l) => l.title).join(', ')}` : 'no inbound mentions'}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {tab === 'refactor' && (
        <section className="panel">
          <h2>Bulk replace</h2>
          <label className="field"><span>Find</span><input value={find} onChange={(e) => setFind(e.target.value)} /></label>
          <label className="field"><span>Replace with</span><input value={replace} onChange={(e) => setReplace(e.target.value)} /></label>
          <div className="actions">
            <button onClick={() => {
              const r = bulkReplace(book, find, replace, { titles: true, keys: true, content: true });
              onChange(r.book); setNotice(`${r.replacements} replacement(s) across titles, keys and content.`);
            }}>Replace everywhere</button>
            <button onClick={() => {
              const r = bulkReplace(book, find, replace, { titles: false, keys: false, content: true });
              onChange(r.book); setNotice(`${r.replacements} replacement(s) in content.`);
            }}>Content only</button>
            <button onClick={() => {
              const r = renameKey(book, find, replace);
              onChange(r.book); setNotice(`Renamed key on ${r.replacements} entr${r.replacements === 1 ? 'y' : 'ies'}.`);
            }}>Rename key exactly</button>
          </div>
          <p className="hint">Tip: take a snapshot in Settings before large refactors. Merge lives in the Edit tab (check entries), split lives on each entry.</p>
        </section>
      )}
    </section>
  );
}
