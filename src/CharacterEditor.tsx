import { useMemo, useRef, useState } from 'react';
import { estimateTokens } from './core/analysis';
import {
  embedCardInPng, exportCardJson, exportCharx,
} from './core/exporters';
import { PLACEMENT_LABEL, parseRegexScripts, runRegexScripts, type RegexScript } from './core/regexScripts';
import { newId, now } from './core/schema';
import type { CharacterAsset, InjectionRole, LorebookAsset } from './core/types';

function download(name: string, data: BlobPart, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'character';

function TextField({ label, value, onChange, rows = 3 }: {
  label: string; value: string; onChange: (v: string) => void; rows?: number;
}) {
  return (
    <label className="field">
      <span>{label} · ~{estimateTokens(value)} tok</span>
      <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

type Tab = 'card' | 'greetings' | 'regex' | 'builds' | 'source';
import { SourceEditor } from './SourceEditor';

export function CharacterEditor({ card, books, onChange, onBack, onOpenBook }: {
  card: CharacterAsset;
  books: LorebookAsset[];
  onChange: (card: CharacterAsset) => void;
  onBack: () => void;
  onOpenBook: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('card');
  const [notice, setNotice] = useState('');
  const [sample, setSample] = useState('*She smiles.* "Welcome to Aurora Vale, {{user}}."');
  const [placement, setPlacement] = useState(1);
  const avatarRef = useRef<HTMLInputElement>(null);

  const patch = (p: Partial<CharacterAsset>) => onChange({ ...card, ...p, updatedAt: now() });
  const linked = books.filter((b) => card.linkedBookIds.includes(b.id));
  const cardExtensions = (card.extensions['cardExtensions'] as Record<string, unknown> | undefined) ?? {};
  const scripts = useMemo(() => parseRegexScripts(cardExtensions['regex_scripts']), [cardExtensions]);
  const bench = useMemo(
    () => runRegexScripts(scripts, sample, placement, { char: card.name, user: 'User' }),
    [scripts, sample, placement, card.name]);

  function saveScripts(next: RegexScript[]) {
    patch({ extensions: { ...card.extensions, cardExtensions: { ...cardExtensions, regex_scripts: next } } });
  }

  function buildPng() {
    const match = card.avatarDataUrl.match(/^data:image\/png;base64,(.+)$/s);
    const base = match
      ? Uint8Array.from(atob(match[1]!), (c) => c.charCodeAt(0))
      : Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
    download(`${slug(card.name)}-card.png`, embedCardInPng(base, card, linked) as BlobPart, 'image/png');
    setNotice(match ? 'PNG card built on your avatar.' : 'PNG card built (blank avatar — set a PNG avatar for art).');
  }

  const totalTokens = [card.description, card.personality, card.scenario, card.firstMessage,
    card.exampleMessages, card.systemPrompt, card.postHistoryInstructions]
    .reduce((n, t) => n + estimateTokens(t), 0);

  return (
    <section className="editor">
      <div className="editor-head">
        <button onClick={onBack}>← Library</button>
        <div>
          <span className="card-kind">Character IDE</span>
          <h1>{card.name}</h1>
        </div>
        <span className="card-meta">~{totalTokens.toLocaleString()} permanent tokens · {linked.length} book(s) attached</span>
      </div>
      {notice && <div className="notice" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}>×</button></div>}
      <div className="chips" role="tablist">
        {(['card', 'greetings', 'regex', 'builds', 'source'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t}
            className={tab === t ? 'chip active' : 'chip'} onClick={() => setTab(t)}>
            {t === 'regex' ? `regex bench (${scripts.length})` : t}
          </button>
        ))}
      </div>

      {tab === 'card' && (
        <article className="entry-editor">
          <div className="avatar-row">
            {card.avatarDataUrl
              ? <img className="avatar" src={card.avatarDataUrl} alt={`${card.name} avatar`} />
              : <div className="avatar placeholder">◈</div>}
            <div className="actions">
              <button onClick={() => avatarRef.current?.click()}>Set avatar</button>
              {card.avatarDataUrl && <button onClick={() => patch({ avatarDataUrl: '' })}>Remove</button>}
              <input ref={avatarRef} type="file" accept="image/png,image/jpeg,image/webp" hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const reader = new FileReader();
                  reader.onload = () => patch({ avatarDataUrl: String(reader.result) });
                  reader.readAsDataURL(f);
                  e.target.value = '';
                }} />
            </div>
          </div>
          <div className="field-grid">
            <label className="field"><span>Name</span>
              <input value={card.name} onChange={(e) => patch({ name: e.target.value })} /></label>
            <label className="field"><span>Nickname</span>
              <input value={card.nickname} onChange={(e) => patch({ nickname: e.target.value })} /></label>
            <label className="field"><span>Creator</span>
              <input value={card.creator} onChange={(e) => patch({ creator: e.target.value })} /></label>
            <label className="field"><span>Character version</span>
              <input value={card.characterVersion} onChange={(e) => patch({ characterVersion: e.target.value })} /></label>
            <label className="field"><span>Tags (comma-separated)</span>
              <input value={card.tags.join(', ')}
                onChange={(e) => patch({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} /></label>
            <label className="field"><span>Talkativeness {card.talkativeness.toFixed(2)}</span>
              <input type="range" min={0} max={1} step={0.05} value={card.talkativeness}
                onChange={(e) => patch({ talkativeness: Number(e.target.value) })} /></label>
          </div>
          <TextField label="Description" value={card.description} rows={5} onChange={(v) => patch({ description: v })} />
          <TextField label="Personality" value={card.personality} onChange={(v) => patch({ personality: v })} />
          <TextField label="Scenario" value={card.scenario} onChange={(v) => patch({ scenario: v })} />
          <TextField label="Example messages" value={card.exampleMessages} rows={5} onChange={(v) => patch({ exampleMessages: v })} />
          <TextField label="System prompt" value={card.systemPrompt} onChange={(v) => patch({ systemPrompt: v })} />
          <TextField label="Post-history instructions" value={card.postHistoryInstructions} rows={2}
            onChange={(v) => patch({ postHistoryInstructions: v })} />
          <TextField label="Creator notes" value={card.creatorNotes} rows={2} onChange={(v) => patch({ creatorNotes: v })} />
          <h3>Depth prompt</h3>
          <TextField label="Prompt" value={card.depthPrompt.prompt} rows={2}
            onChange={(v) => patch({ depthPrompt: { ...card.depthPrompt, prompt: v } })} />
          <div className="field-grid">
            <label className="field"><span>Depth</span>
              <input type="number" value={card.depthPrompt.depth}
                onChange={(e) => patch({ depthPrompt: { ...card.depthPrompt, depth: Number(e.target.value) } })} /></label>
            <label className="field"><span>Role</span>
              <select value={card.depthPrompt.role}
                onChange={(e) => patch({ depthPrompt: { ...card.depthPrompt, role: e.target.value as InjectionRole } })}>
                {(['system', 'user', 'assistant'] as InjectionRole[]).map((r) => <option key={r} value={r}>{r}</option>)}
              </select></label>
          </div>
        </article>
      )}

      {tab === 'greetings' && (
        <article className="entry-editor">
          <TextField label="First message" value={card.firstMessage} rows={6} onChange={(v) => patch({ firstMessage: v })} />
          <h3>Alternate greetings</h3>
          {card.alternateGreetings.map((g, i) => (
            <div key={i}>
              <TextField label={`Alternate ${i + 1}`} value={g} rows={4}
                onChange={(v) => patch({ alternateGreetings: card.alternateGreetings.map((x, j) => (j === i ? v : x)) })} />
              <button className="danger" onClick={() => patch({
                alternateGreetings: card.alternateGreetings.filter((_, j) => j !== i) })}>Delete greeting</button>
            </div>
          ))}
          <div className="actions">
            <button onClick={() => patch({ alternateGreetings: [...card.alternateGreetings, ''] })}>+ Alternate greeting</button>
          </div>
          <h3>Group-only greetings</h3>
          {card.groupOnlyGreetings.map((g, i) => (
            <div key={i}>
              <TextField label={`Group ${i + 1}`} value={g} rows={4}
                onChange={(v) => patch({ groupOnlyGreetings: card.groupOnlyGreetings.map((x, j) => (j === i ? v : x)) })} />
              <button className="danger" onClick={() => patch({
                groupOnlyGreetings: card.groupOnlyGreetings.filter((_, j) => j !== i) })}>Delete greeting</button>
            </div>
          ))}
          <div className="actions">
            <button onClick={() => patch({ groupOnlyGreetings: [...card.groupOnlyGreetings, ''] })}>+ Group greeting</button>
          </div>
        </article>
      )}

      {tab === 'regex' && (
        <article className="entry-editor">
          {scripts.map((s, i) => (
            <div key={s.id} className="panel">
              <div className="row">
                <strong>{s.scriptName}</strong>
                <span className="inline-actions">
                  <label className="check"><input type="checkbox" checked={!s.disabled}
                    onChange={(e) => saveScripts(scripts.map((x, j) => j === i ? { ...x, disabled: !e.target.checked } : x))} /> Enabled</label>
                  <button className="danger" onClick={() => saveScripts(scripts.filter((_, j) => j !== i))}>Delete</button>
                </span>
              </div>
              <label className="field"><span>Name</span>
                <input value={s.scriptName}
                  onChange={(e) => saveScripts(scripts.map((x, j) => j === i ? { ...x, scriptName: e.target.value } : x))} /></label>
              <label className="field"><span>Find regex</span>
                <input value={s.findRegex}
                  onChange={(e) => saveScripts(scripts.map((x, j) => j === i ? { ...x, findRegex: e.target.value } : x))} /></label>
              <label className="field"><span>Replace ($1… groups)</span>
                <input value={s.replaceString}
                  onChange={(e) => saveScripts(scripts.map((x, j) => j === i ? { ...x, replaceString: e.target.value } : x))} /></label>
              <div className="chips">
                {Object.entries(PLACEMENT_LABEL).map(([n, label]) => (
                  <button key={n} className={s.placement.includes(Number(n)) ? 'chip active' : 'chip'}
                    onClick={() => saveScripts(scripts.map((x, j) => j === i ? {
                      ...x, placement: x.placement.includes(Number(n))
                        ? x.placement.filter((p) => p !== Number(n)) : [...x.placement, Number(n)],
                    } : x))}>{label}</button>
                ))}
              </div>
            </div>
          ))}
          <div className="actions">
            <button onClick={() => saveScripts([...scripts, {
              id: newId('regex'), scriptName: 'New script', findRegex: '', replaceString: '',
              trimStrings: [], placement: [1], disabled: false, markdownOnly: false,
              promptOnly: false, runOnEdit: true, substituteRegex: 0,
            }])}>+ Regex script</button>
          </div>
          <h3>Bench</h3>
          <label className="field"><span>Sample text</span>
            <textarea rows={3} value={sample} onChange={(e) => setSample(e.target.value)} /></label>
          <div className="chips">
            {Object.entries(PLACEMENT_LABEL).map(([n, label]) => (
              <button key={n} className={placement === Number(n) ? 'chip active' : 'chip'}
                onClick={() => setPlacement(Number(n))}>{label}</button>
            ))}
          </div>
          <pre className="prompt-text">{bench.output}</pre>
          <p className="card-meta">
            {bench.applied.map((a) => `${a.scriptName}: ${a.replacements} replacement(s)`).join(' · ') || 'No scripts applied.'}
          </p>
          {bench.errors.map((e) => <p key={e.scriptName} className="error">{e.scriptName}: {e.message}</p>)}
        </article>
      )}

      {tab === 'source' && (
        <article className="entry-editor">
          <SourceEditor label={card.name} value={card}
            onApply={(next) => onChange({ ...next, id: card.id, kind: 'character', updatedAt: now() })} />
        </article>
      )}
      {tab === 'builds' && (
        <article className="entry-editor">
          <h3>Attached lorebooks</h3>
          <div className="chips">
            {books.map((b) => (
              <button key={b.id} className={card.linkedBookIds.includes(b.id) ? 'chip active' : 'chip'}
                onClick={() => patch({
                  linkedBookIds: card.linkedBookIds.includes(b.id)
                    ? card.linkedBookIds.filter((id) => id !== b.id)
                    : [...card.linkedBookIds, b.id],
                })}>{b.name} ({b.entries.length})</button>
            ))}
            {books.length === 0 && <span className="hint">No lorebooks in library.</span>}
          </div>
          <ul className="members">
            {linked.map((b) => (
              <li key={b.id}>
                <button className="linklike" onClick={() => onOpenBook(b.id)}>{b.name}</button>
                <em>{b.entries.length} entries — first attached book embeds into card builds</em>
              </li>
            ))}
          </ul>
          <h3>Build</h3>
          <div className="actions">
            <button className="primary" onClick={buildPng}>PNG card (ccv3+chara)</button>
            <button onClick={() => download(`${slug(card.name)}.charx`, exportCharx(card, linked) as BlobPart, 'application/zip')}>CHARX</button>
            <button onClick={() => download(`${slug(card.name)}-card-v3.json`, JSON.stringify(exportCardJson(card, linked, 'v3'), null, 2))}>Card V3 JSON</button>
            <button onClick={() => download(`${slug(card.name)}-card-v2.json`, JSON.stringify(exportCardJson(card, linked, 'v2'), null, 2))}>Card V2 JSON</button>
          </div>
          <p className="hint">Regex scripts, talkativeness and depth prompt ride along in card extensions; attached book embeds as character_book.</p>
        </article>
      )}
    </section>
  );
}
