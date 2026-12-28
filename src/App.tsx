import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { detectAndImport, importCard, mergeImport } from './core/importers';
import {
  embedCardInPng, exportCardJson, exportCharx, exportCharacterBook, exportChubBook,
  exportRisuBook, exportSillyTavernBook, extractCardFromCharx, extractCardFromPng,
} from './core/exporters';
import { PROVIDERS, fetchCatalog, type CatalogModel, type ProviderDefinition } from './core/providers';
import { sampleWorkspace } from './core/sample';
import {
  assetTokenEstimate, createCharacter, createEntry, createGenericAsset, createLorebook, newId, now,
} from './core/schema';
import type {
  Asset, AssetKind, BuildTarget, LoreEntry, Project, ProjectRole, Workspace, WorkspaceSnapshot,
} from './core/types';
import { deleteSnapshot, loadSnapshots, loadWorkspace, saveSnapshot, saveWorkspace } from './storage/idb';
import { providerKeyName, vaultIsNative, vaultList, vaultRemove, vaultSet } from './core/vault';
const LorebookEditor = lazy(() => import('./Editor').then((m) => ({ default: m.LorebookEditor })));
const CharacterEditor = lazy(() => import('./CharacterEditor').then((m) => ({ default: m.CharacterEditor })));
const AgentSessions = lazy(() => import('./Agent').then((m) => ({ default: m.AgentSessions })));
const HomeChat = lazy(() => import('./Home').then((m) => ({ default: m.HomeChat })));
const WorkspacesPage = lazy(() => import('./Workspaces').then((m) => ({ default: m.WorkspacesPage })));
const SourceEditor = lazy(() => import('./SourceEditor').then((m) => ({ default: m.SourceEditor })));

type Page = 'chat' | 'library' | 'projects' | 'sessions' | 'settings' | 'editor';
const KIND_LABEL: Record<AssetKind, string> = {
  lorebook: 'Lorebook', character: 'Character', persona: 'Persona', scenario: 'Scenario',
  promptPreset: 'Preset', regexPack: 'Regex pack', template: 'Template',
  styleGuide: 'Style guide', sourceCorpus: 'Source corpus', collection: 'Collection',
};
const ALL_KINDS = Object.keys(KIND_LABEL) as AssetKind[];
const ROLES: ProjectRole[] = ['primaryCharacter', 'attachedBook', 'persona', 'scenario', 'preset', 'regexPack', 'styleGuide', 'source', 'member'];
const TARGETS: BuildTarget[] = ['sillytavern', 'chub', 'risu', 'charx', 'native'];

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

function download(name: string, data: BlobPart, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'asset';

export default function App() {
  const [ws, setWs] = useState<Workspace | null>(null);
  const [page, setPage] = useState<Page>('chat');
  const [focusSessionId, setFocusSessionId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<AssetKind | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [entryQuery, setEntryQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [snapshots, setSnapshots] = useState<WorkspaceSnapshot[]>([]);
  const [editorBookId, setEditorBookId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadWorkspace().then((loaded) => setWs(loaded ?? sampleWorkspace()));
    void loadSnapshots().then(setSnapshots);
  }, []);
  useEffect(() => {
    if (!ws) return;
    document.documentElement.dataset['theme'] = ws.settings.theme;
    const t = setTimeout(() => { void saveWorkspace(ws); }, 400);
    return () => clearTimeout(t);
  }, [ws]);

  const assets = useMemo(() => {
    if (!ws) return [];
    const q = query.trim().toLowerCase();
    return ws.assets.filter((a) =>
      (kind === 'all' || a.kind === kind) &&
      (!q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q))));
  }, [ws, query, kind]);

  const selected: Asset | undefined = ws?.assets.find((a) => a.id === selectedId);

  function updateAsset(id: string, patch: Partial<Asset>) {
    if (!ws) return;
    setWs({ ...ws, assets: ws.assets.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: now() } as Asset : a)) });
  }

  async function snapshot(label: string) {
    if (!ws) return;
    setSnapshots(await saveSnapshot({ id: newId('snap'), label, createdAt: now(), workspace: ws }));
  }

  async function onImport(file: File) {
    if (!ws) return;
    try {
      await snapshot(`Before import: ${file.name}`);
      const fallback = file.name.replace(/\.[^.]+$/, '');
      let result;
      if (/\.png$/i.test(file.name)) {
        const card = extractCardFromPng(new Uint8Array(await file.arrayBuffer()));
        if (!card) throw new Error('No ccv3/chara card chunk in this PNG.');
        result = importCard(card, fallback);
      } else if (/\.charx$/i.test(file.name)) {
        const card = extractCardFromCharx(new Uint8Array(await file.arrayBuffer()));
        if (!card) throw new Error('No card.json in this CHARX.');
        result = importCard(card, fallback);
      } else {
        result = detectAndImport(JSON.parse(await file.text()), fallback);
      }
      setWs(mergeImport(ws, result.workspace));
      setNotice(`Imported ${result.format}: ${result.counts.books} book(s), ${result.counts.cards} card(s), ${result.counts.entries} entries.` +
        (result.warnings.length ? ` ${result.warnings.join(' ')}` : ''));
      setPage('library');
    } catch (err) {
      setNotice(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function importIntoProject(projectId: string, file: File) {
    if (!ws) return;
    const beforeIds = new Set(ws.assets.map((a) => a.id));
    await snapshot(`Before import: ${file.name}`);
    try {
      const fallback = file.name.replace(/\.[^.]+$/, '');
      let result;
      if (/\.png$/i.test(file.name)) {
        const card = extractCardFromPng(new Uint8Array(await file.arrayBuffer()));
        if (!card) throw new Error('No ccv3/chara card chunk in this PNG.');
        result = importCard(card, fallback);
      } else if (/\.charx$/i.test(file.name)) {
        const card = extractCardFromCharx(new Uint8Array(await file.arrayBuffer()));
        if (!card) throw new Error('No card.json in this CHARX.');
        result = importCard(card, fallback);
      } else {
        result = detectAndImport(JSON.parse(await file.text()), fallback);
      }
      const merged = mergeImport(ws, result.workspace);
      const newAssets = merged.assets.filter((a) => !beforeIds.has(a.id));
      setWs({
        ...merged,
        projects: merged.projects.map((p) => p.id === projectId ? {
          ...p,
          members: [...p.members, ...newAssets
            .filter((a) => !p.members.some((m) => m.assetId === a.id))
            .map((a) => ({
              assetId: a.id,
              role: (a.kind === 'character' ? 'primaryCharacter'
                : a.kind === 'lorebook' ? 'attachedBook' : 'member') as ProjectRole,
            }))],
        } : p),
      });
      setNotice(`Imported ${newAssets.length} file(s) into the workspace.`);
    } catch (err) {
      setNotice(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function createAsset(k: AssetKind) {
    if (!ws) return;
    const asset: Asset = k === 'lorebook' ? createLorebook('Untitled Lorebook')
      : k === 'character' ? createCharacter('Unnamed character')
      : createGenericAsset(k, `Untitled ${KIND_LABEL[k]}`);
    setWs({ ...ws, assets: [asset, ...ws.assets] });
    setSelectedId(asset.id);
  }

  function duplicateAsset(a: Asset) {
    if (!ws) return;
    const copy = JSON.parse(JSON.stringify(a)) as Asset;
    copy.id = newId(a.kind === 'lorebook' ? 'book' : a.kind === 'character' ? 'card' : 'asset');
    copy.name = `${a.name} copy`;
    copy.createdAt = now(); copy.updatedAt = now();
    if (copy.kind === 'lorebook') copy.entries = copy.entries.map((e) => ({ ...e, id: newId('entry') }));
    setWs({ ...ws, assets: [copy, ...ws.assets] });
    setSelectedId(copy.id);
  }

  async function deleteAsset(a: Asset) {
    if (!ws || !window.confirm(`Delete "${a.name}"? A snapshot is taken first.`)) return;
    await snapshot(`Before delete: ${a.name}`);
    setWs({
      ...ws,
      assets: ws.assets.filter((x) => x.id !== a.id),
      projects: ws.projects.map((p) => ({ ...p, members: p.members.filter((m) => m.assetId !== a.id) })),
    });
    setSelectedId(null);
  }

  function exportAsset(a: Asset, format: string) {
    if (!ws) return;
    const linked = a.kind === 'character'
      ? ws.assets.filter((x): x is Extract<Asset, { kind: 'lorebook' }> => x.kind === 'lorebook' && a.linkedBookIds.includes(x.id))
      : [];
    if (a.kind === 'lorebook') {
      if (format === 'st') download(`${slug(a.name)}-worldinfo.json`, JSON.stringify(exportSillyTavernBook(a), null, 2));
      if (format === 'chub') download(`${slug(a.name)}-chub.json`, JSON.stringify(exportChubBook(a), null, 2));
      if (format === 'risu') download(`${slug(a.name)}-risu.json`, JSON.stringify(exportRisuBook(a), null, 2));
      if (format === 'cb') download(`${slug(a.name)}-character-book.json`, JSON.stringify(exportCharacterBook(a), null, 2));
    }
    if (a.kind === 'character') {
      if (format === 'v3') download(`${slug(a.name)}-card-v3.json`, JSON.stringify(exportCardJson(a, linked, 'v3'), null, 2));
      if (format === 'v2') download(`${slug(a.name)}-card-v2.json`, JSON.stringify(exportCardJson(a, linked, 'v2'), null, 2));
      if (format === 'charx') download(`${slug(a.name)}.charx`, exportCharx(a, linked) as BlobPart, 'application/zip');
      if (format === 'png') {
        const blank = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
        download(`${slug(a.name)}-card.png`, embedCardInPng(blank, a, linked) as BlobPart, 'image/png');
      }
    }
  }

  if (!ws) return <div className="boot">Weaving…</div>;
  const savedFilters = ws.settings.savedFilters ?? [];

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">◈</span> Loreweaver <em>IDE</em></div>
        <div className="top-actions">
          <button className="palette-btn" onClick={() => setPaletteOpen(true)}>⌘ Command</button>
          <button onClick={() => fileRef.current?.click()}>Import</button>
          <button onClick={() => download('loreweaver-ide-workspace.json', JSON.stringify(ws, null, 2))}>Export</button>
          <input ref={fileRef} type="file" accept=".json,.lwproj,.png,.charx,application/json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f); e.target.value = ''; }} />
        </div>
      </header>

      {notice && <div className="notice" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}>×</button></div>}

      <main className="main">
        {page === 'library' && (
          <section>
            <div className="page-head"><h1>Library</h1><span>{ws.assets.length} assets · local-first, no account</span></div>
            <input className="search" placeholder="Search assets, tags…" value={query}
              onChange={(e) => setQuery(e.target.value)} aria-label="Search library" />
            <div className="chips">
              {(['all', ...ALL_KINDS] as const).map((k) => (
                <button key={k} className={kind === k ? 'chip active' : 'chip'} onClick={() => setKind(k)}>
                  {k === 'all' ? 'All' : KIND_LABEL[k]}
                </button>
              ))}
            </div>
            <div className="chips">
              {savedFilters.map((f) => (
                <button key={f.id} className="chip saved" onClick={() => { setQuery(f.query); setKind(f.kind); }}>
                  ★ {f.name}
                </button>
              ))}
              <button className="chip" onClick={() => {
                const name = window.prompt('Name this filter');
                if (!name) return;
                setWs({ ...ws, settings: { ...ws.settings, savedFilters: [...savedFilters, { id: newId('filter'), name, query, kind }] } });
              }}>+ Save filter</button>
              <select aria-label="Create asset" defaultValue="" onChange={(e) => { if (e.target.value) createAsset(e.target.value as AssetKind); e.target.value = ''; }}>
                <option value="">+ New asset…</option>
                {ALL_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </div>
            <div className="grid">
              {assets.map((a) => (
                <button key={a.id} className="card" onClick={() => { setSelectedId(a.id); setEntryQuery(''); }}>
                  <span className="card-kind">{KIND_LABEL[a.kind]}</span>
                  <strong>{a.name}</strong>
                  <span className="card-desc">{a.description || 'No description.'}</span>
                  <span className="card-meta">
                    {a.kind === 'lorebook' ? `${a.entries.length} entries · ` : ''}
                    ~{assetTokenEstimate(a).toLocaleString()} tokens
                    {a.tags.length ? ` · ${a.tags.join(', ')}` : ''}
                  </span>
                </button>
              ))}
              {assets.length === 0 && <p className="empty">Nothing matches. Import a .lwproj, World Info JSON, card PNG or CHARX to begin.</p>}
            </div>

            {selected && (
              <AssetDetail
                asset={selected} ws={ws}
                entryQuery={entryQuery} setEntryQuery={setEntryQuery}
                onClose={() => setSelectedId(null)}
                onUpdate={(patch) => updateAsset(selected.id, patch)}
                onDuplicate={() => duplicateAsset(selected)}
                onDelete={() => void deleteAsset(selected)}
                onExport={(f) => exportAsset(selected, f)}
                onSelect={setSelectedId}
                onOpenEditor={() => { setEditorBookId(selected.id); setPage('editor'); }}
              />
            )}
          </section>
        )}

        {page === 'projects' && (
          <Suspense fallback={<p className="boot">Loading workspaces…</p>}>
            <WorkspacesPage ws={ws} setWs={setWs} setNotice={setNotice}
              onImportInto={(id, f) => void importIntoProject(id, f)}
              onOpenAsset={(id) => {
                const a = ws.assets.find((x) => x.id === id);
                if (a && (a.kind === 'lorebook' || a.kind === 'character')) {
                  setEditorBookId(id); setPage('editor');
                } else { setSelectedId(id); setPage('library'); }
              }} />
          </Suspense>
        )}

        {page === 'chat' && (
          <Suspense fallback={<p className="boot">Loading…</p>}>
            <HomeChat ws={ws} setWs={setWs}
              onOpenSession={(id) => { setFocusSessionId(id); setPage('sessions'); }}
              onOpenSettings={() => setPage('settings')} />
          </Suspense>
        )}
        {page === 'sessions' && (
          <Suspense fallback={<p className="boot">Loading sessions…</p>}>
            <AgentSessions ws={ws} setWs={setWs} snapshot={snapshot} setNotice={setNotice}
              focusSessionId={focusSessionId} />
          </Suspense>
        )}

        {page === 'settings' && (
          <section>
            <div className="page-head"><h1>Settings</h1><span>Providers are bring-your-own-key</span></div>
            <div className="panel row">
              <span>Theme</span>
              <button onClick={() => setWs({ ...ws, settings: { ...ws.settings, theme: ws.settings.theme === 'dark' ? 'light' : 'dark' } })}>
                {ws.settings.theme === 'dark' ? 'Dark' : 'Light'}
              </button>
            </div>
            <h2 className="section-title">Backups & snapshots</h2>
            <div className="panel">
              <div className="row">
                <span>{snapshots.length} snapshot(s), kept locally (max 20)</span>
                <button onClick={() => void snapshot('Manual snapshot').then(() => setNotice('Snapshot saved.'))}>Snapshot now</button>
              </div>
              <ul className="members">
                {snapshots.map((s) => (
                  <li key={s.id}>
                    <span>{s.label}<em> · {new Date(s.createdAt).toLocaleString()}</em></span>
                    <span className="inline-actions">
                      <button onClick={async () => { await snapshot('Before restore'); setWs(s.workspace); setNotice(`Restored: ${s.label}`); }}>Restore</button>
                      <button onClick={() => void deleteSnapshot(s.id).then(setSnapshots)}>Delete</button>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="hint">Snapshots are taken automatically before imports and deletes. Export (top bar) is your portable backup file.</p>
            </div>
            <h2 className="section-title">Providers</h2>
            {PROVIDERS.map((p) => <ProviderCard key={p.id} provider={p} />)}
            <p className="hint">API keys live in the Android Keystore vault (AES-GCM, hardware-backed key) — never in project files, exports, or logs. On web preview they are memory-only.</p>
            <div className="panel row">
              <span>Reset to sample workspace</span>
              <button onClick={async () => { await snapshot('Before reset'); setWs(sampleWorkspace()); setSelectedId(null); setNotice('Sample workspace restored.'); }}>Reset</button>
            </div>
          </section>
        )}
        {page === 'editor' && (() => {
          const asset = ws.assets.find((a) => a.id === editorBookId);
          if (!asset || (asset.kind !== 'lorebook' && asset.kind !== 'character')) {
            return <p className="empty">Pick a lorebook or character in the Library and open it in the editor.</p>;
          }
          if (asset.kind === 'character') {
            return <Suspense fallback={<p className="boot">Loading editor…</p>}>
              <CharacterEditor card={asset}
                books={ws.assets.filter((a): a is Extract<Asset, { kind: 'lorebook' }> => a.kind === 'lorebook')}
                onBack={() => setPage('library')}
                onOpenBook={(id) => setEditorBookId(id)}
                onChange={(next) => updateAsset(asset.id, next as Partial<Asset>)} />
            </Suspense>;
          }
          return <Suspense fallback={<p className="boot">Loading editor…</p>}><LorebookEditor book={asset} onBack={() => setPage('library')}
            onChange={(next) => updateAsset(asset.id, next as Partial<Asset>)} /></Suspense>;
        })()}
      </main>

      <footer className="statusbar">
        <span>◈ {ws.assets.length} assets</span>
        <span>{ws.projects.length} workspaces</span>
        <span>{ws.sessions.filter((x) => x.status === 'active').length} active sessions</span>
        <span className="status-right">local-first · no telemetry · v0.7.0</span>
      </footer>
      {paletteOpen && (
        <div className="palette-overlay" onClick={() => setPaletteOpen(false)}>
          <div className="palette" onClick={(e) => e.stopPropagation()}>
            <input autoFocus placeholder="Command Center — jump to asset, page, or action…"
              value={paletteQuery} onChange={(e) => setPaletteQuery(e.target.value)} aria-label="Command Center" />
            <ul>
              {([
                ...(['chat', 'library', 'projects', 'sessions', 'settings'] as Page[]).map((pg) => ({
                  label: `Go to ${pg}`, run: () => setPage(pg) })),
                { label: 'Snapshot workspace now', run: () => void snapshot('Manual snapshot') },
                ...ws.assets.map((a) => ({
                  label: `${a.kind === 'lorebook' || a.kind === 'character' ? 'Edit' : 'Open'}: ${a.name} (${KIND_LABEL[a.kind]})`,
                  run: () => {
                    if (a.kind === 'lorebook' || a.kind === 'character') { setEditorBookId(a.id); setPage('editor'); }
                    else { setSelectedId(a.id); setPage('library'); }
                  } })),
              ].filter((c) => c.label.toLowerCase().includes(paletteQuery.toLowerCase())).slice(0, 14))
                .map((c) => (
                  <li key={c.label}><button onClick={() => { c.run(); setPaletteOpen(false); setPaletteQuery(''); }}>{c.label}</button></li>
                ))}
            </ul>
          </div>
        </div>
      )}
      <nav className="nav" aria-label="Primary">
        {(['chat', 'library', 'projects', 'sessions', 'settings'] as Page[]).map((p) => (
          <button key={p} className={page === p ? 'nav-btn active' : 'nav-btn'} onClick={() => setPage(p)}>
            {p === 'projects' ? 'Workspaces' : p[0]!.toUpperCase() + p.slice(1)}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Field({ label, value, onChange, rows = 1 }: {
  label: string; value: string; onChange: (v: string) => void; rows?: number;
}) {
  return (
    <label className="field"><span>{label}</span>
      {rows > 1
        ? <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
        : <input value={value} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

function AssetDetail({ asset, ws, entryQuery, setEntryQuery, onClose, onUpdate, onDuplicate, onDelete, onExport, onSelect, onOpenEditor }: {
  asset: Asset; ws: Workspace; entryQuery: string; setEntryQuery: (q: string) => void;
  onClose: () => void; onUpdate: (patch: Partial<Asset>) => void;
  onDuplicate: () => void; onDelete: () => void; onExport: (format: string) => void;
  onSelect: (id: string) => void; onOpenEditor: () => void;
}) {
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const memberIds = asset.kind === 'collection' && Array.isArray(asset.data['memberIds'])
    ? (asset.data['memberIds'] as string[]) : [];

  function updateEntry(entryId: string, patch: Partial<LoreEntry>) {
    if (asset.kind !== 'lorebook') return;
    onUpdate({ entries: asset.entries.map((e) => (e.id === entryId ? { ...e, ...patch, updatedAt: now() } : e)) } as Partial<Asset>);
  }

  return (
    <article className="detail">
      <div className="detail-head">
        <div><span className="card-kind">{KIND_LABEL[asset.kind]}</span><h2>{asset.name}</h2></div>
        <button onClick={onClose}>Close</button>
      </div>
      <Field label="Name" value={asset.name} onChange={(v) => onUpdate({ name: v })} />
      <Field label="Description" value={asset.description} rows={2} onChange={(v) => onUpdate({ description: v })} />
      <Field label="Tags (comma-separated)" value={asset.tags.join(', ')}
        onChange={(v) => onUpdate({ tags: v.split(',').map((t) => t.trim()).filter(Boolean) })} />

      {asset.kind === 'character' && (
        <>
          <Field label="Nickname" value={asset.nickname} onChange={(v) => onUpdate({ nickname: v } as Partial<Asset>)} />
          <Field label="Personality" value={asset.personality} rows={3} onChange={(v) => onUpdate({ personality: v } as Partial<Asset>)} />
          <Field label="Scenario" value={asset.scenario} rows={3} onChange={(v) => onUpdate({ scenario: v } as Partial<Asset>)} />
          <Field label="First message" value={asset.firstMessage} rows={4} onChange={(v) => onUpdate({ firstMessage: v } as Partial<Asset>)} />
          <Field label="Example messages" value={asset.exampleMessages} rows={4} onChange={(v) => onUpdate({ exampleMessages: v } as Partial<Asset>)} />
          <Field label="System prompt" value={asset.systemPrompt} rows={3} onChange={(v) => onUpdate({ systemPrompt: v } as Partial<Asset>)} />
          <Field label="Post-history instructions" value={asset.postHistoryInstructions} rows={2} onChange={(v) => onUpdate({ postHistoryInstructions: v } as Partial<Asset>)} />
          <Field label="Creator notes" value={asset.creatorNotes} rows={2} onChange={(v) => onUpdate({ creatorNotes: v } as Partial<Asset>)} />
          <h3>Linked lorebooks</h3>
          <div className="chips">
            {ws.assets.filter((a) => a.kind === 'lorebook').map((b) => (
              <button key={b.id} className={asset.linkedBookIds.includes(b.id) ? 'chip active' : 'chip'}
                onClick={() => onUpdate({
                  linkedBookIds: asset.linkedBookIds.includes(b.id)
                    ? asset.linkedBookIds.filter((id) => id !== b.id)
                    : [...asset.linkedBookIds, b.id],
                } as Partial<Asset>)}>{b.name}</button>
            ))}
            {ws.assets.every((a) => a.kind !== 'lorebook') && <span className="hint">No lorebooks in library.</span>}
          </div>
        </>
      )}

      {asset.kind !== 'lorebook' && asset.kind !== 'character' && (
        <>
          <Field label="Body" value={asset.body} rows={8} onChange={(v) => onUpdate({ body: v } as Partial<Asset>)} />
          {asset.kind === 'collection' && (
            <>
              <h3>Members</h3>
              <div className="chips">
                {ws.assets.filter((a) => a.id !== asset.id).map((a) => (
                  <button key={a.id} className={memberIds.includes(a.id) ? 'chip active' : 'chip'}
                    onClick={() => onUpdate({
                      data: { ...asset.data, memberIds: memberIds.includes(a.id)
                        ? memberIds.filter((id) => id !== a.id) : [...memberIds, a.id] },
                    } as Partial<Asset>)}>{a.name}</button>
                ))}
              </div>
              <ul className="members">
                {memberIds.map((id) => {
                  const m = ws.assets.find((a) => a.id === id);
                  return m ? <li key={id}><button className="linklike" onClick={() => onSelect(id)}>{m.name}</button><em>{KIND_LABEL[m.kind]}</em></li> : null;
                })}
              </ul>
            </>
          )}
        </>
      )}

      {asset.kind === 'lorebook' && (
        <>
          <div className="row">
            <h3>{asset.entries.length} entries</h3>
            <button onClick={() => {
              const entry = createEntry({ title: 'New entry' });
              onUpdate({ entries: [entry, ...asset.entries] } as Partial<Asset>);
              setEditingEntryId(entry.id);
            }}>+ Entry</button>
          </div>
          <input className="search" placeholder="Search entries…" value={entryQuery}
            onChange={(e) => setEntryQuery(e.target.value)} aria-label="Search entries" />
          <EntryList asset={asset} query={entryQuery} editingId={editingEntryId}
            onEdit={setEditingEntryId} onUpdateEntry={updateEntry}
            onDeleteEntry={(id) => onUpdate({ entries: asset.entries.filter((e) => e.id !== id) } as Partial<Asset>)} />
        </>
      )}

      <div className="actions">
        {asset.kind === 'lorebook' && (<>
          <button className="primary" onClick={onOpenEditor}>Open in Editor</button>
          <button onClick={() => onExport('st')}>Export SillyTavern</button>
          <button onClick={() => onExport('chub')}>Chub</button>
          <button onClick={() => onExport('risu')}>Risu</button>
          <button onClick={() => onExport('cb')}>character_book</button>
        </>)}
        {asset.kind === 'character' && (<>
          <button className="primary" onClick={onOpenEditor}>Open in Editor</button>
          <button onClick={() => onExport('v3')}>Card V3 JSON</button>
          <button onClick={() => onExport('v2')}>Card V2 JSON</button>
          <button onClick={() => onExport('charx')}>CHARX</button>
          <button onClick={() => onExport('png')}>PNG card</button>
        </>)}
        <button onClick={() => setShowSource(!showSource)}>{showSource ? 'Hide source' : 'JSON source'}</button>
        <button onClick={onDuplicate}>Duplicate</button>
        <button className="danger" onClick={onDelete}>Delete</button>
      </div>
      {showSource && (
        <Suspense fallback={<p className="boot">Loading source…</p>}>
          <SourceEditor label={asset.name} value={asset}
            onApply={(next) => onUpdate({ ...(next as Asset), id: asset.id, kind: asset.kind } as Partial<Asset>)} />
        </Suspense>
      )}
    </article>
  );
}

function EntryList({ asset, query, editingId, onEdit, onUpdateEntry, onDeleteEntry }: {
  asset: Extract<Asset, { kind: 'lorebook' }>; query: string;
  editingId: string | null; onEdit: (id: string | null) => void;
  onUpdateEntry: (id: string, patch: Partial<LoreEntry>) => void;
  onDeleteEntry: (id: string) => void;
}) {
  const q = query.trim().toLowerCase();
  const filtered = asset.entries.filter((e) => !q ||
    e.title.toLowerCase().includes(q) || e.content.toLowerCase().includes(q) ||
    e.keys.some((k) => k.toLowerCase().includes(q)));
  const shown = filtered.slice(0, 200);
  return (
    <>
      <p className="card-meta">{filtered.length} matching{filtered.length > shown.length ? `, showing first ${shown.length}` : ''}</p>
      <ul className="entries">
        {shown.map((e) => (
          <li key={e.id} className={e.enabled ? '' : 'disabled'}>
            <div className="row">
              <strong>{e.title}</strong>
              <span className="inline-actions">
                <button onClick={() => onUpdateEntry(e.id, { enabled: !e.enabled })}>{e.enabled ? 'Disable' : 'Enable'}</button>
                <button onClick={() => onEdit(editingId === e.id ? null : e.id)}>{editingId === e.id ? 'Done' : 'Edit'}</button>
              </span>
            </div>
            <span className="entry-keys">{e.keys.join(' · ')}{e.constant ? ' · constant' : ''} · order {e.order}</span>
            {editingId === e.id ? (
              <div className="entry-edit">
                <Field label="Title" value={e.title} onChange={(v) => onUpdateEntry(e.id, { title: v })} />
                <Field label="Keys (comma-separated)" value={e.keys.join(', ')}
                  onChange={(v) => onUpdateEntry(e.id, { keys: v.split(',').map((k) => k.trim()).filter(Boolean) })} />
                <Field label="Secondary keys" value={e.secondaryKeys.join(', ')}
                  onChange={(v) => onUpdateEntry(e.id, { secondaryKeys: v.split(',').map((k) => k.trim()).filter(Boolean) })} />
                <Field label="Content" value={e.content} rows={6} onChange={(v) => onUpdateEntry(e.id, { content: v })} />
                <label className="field"><span>Order</span>
                  <input type="number" value={e.order}
                    onChange={(ev) => onUpdateEntry(e.id, { order: Number(ev.target.value) || 100 })} />
                </label>
                <label className="check"><input type="checkbox" checked={e.constant}
                  onChange={(ev) => onUpdateEntry(e.id, { constant: ev.target.checked })} /> Constant</label>
                <label className="check"><input type="checkbox" checked={e.selective}
                  onChange={(ev) => onUpdateEntry(e.id, { selective: ev.target.checked })} /> Selective</label>
                <button className="danger" onClick={() => { if (window.confirm(`Delete entry "${e.title}"?`)) onDeleteEntry(e.id); }}>Delete entry</button>
              </div>
            ) : (
              <span className="entry-content">{e.content.slice(0, 280)}{e.content.length > 280 ? '…' : ''}</span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function ProjectsPage({ ws, setWs, setNotice, onSelect }: {
  ws: Workspace; setWs: (ws: Workspace) => void; setNotice: (n: string) => void; onSelect: (id: string) => void;
}) {
  function updateProject(id: string, patch: Partial<Project>) {
    setWs({ ...ws, projects: ws.projects.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: now() } : p)) });
  }
  function buildProject(p: Project) {
    const members = p.members.map((m) => ws.assets.find((a) => a.id === m.assetId)).filter(Boolean) as Asset[];
    const books = members.filter((a): a is Extract<Asset, { kind: 'lorebook' }> => a.kind === 'lorebook');
    const cards = members.filter((a): a is Extract<Asset, { kind: 'character' }> => a.kind === 'character');
    let built = 0;
    for (const target of p.buildTargets) {
      if (target === 'sillytavern') books.forEach((b) => { download(`${slug(p.name)}-${slug(b.name)}-worldinfo.json`, JSON.stringify(exportSillyTavernBook(b), null, 2)); built++; });
      if (target === 'chub') books.forEach((b) => { download(`${slug(p.name)}-${slug(b.name)}-chub.json`, JSON.stringify(exportChubBook(b), null, 2)); built++; });
      if (target === 'risu') books.forEach((b) => { download(`${slug(p.name)}-${slug(b.name)}-risu.json`, JSON.stringify(exportRisuBook(b), null, 2)); built++; });
      if (target === 'charx') cards.forEach((c) => { download(`${slug(c.name)}.charx`, exportCharx(c, books) as BlobPart, 'application/zip'); built++; });
      if (target === 'native') { download(`${slug(p.name)}-project.json`, JSON.stringify({ project: p, assets: members }, null, 2)); built++; }
    }
    setNotice(built ? `Built ${built} file(s) for ${p.name}.` : 'Nothing to build — add members and targets first.');
  }
  return (
    <section>
      <div className="page-head"><h1>Projects</h1><span>Manifests, not folders</span></div>
      <button onClick={() => {
        const p: Project = { id: newId('project'), name: 'Untitled project', description: '',
          members: [], buildTargets: ['sillytavern', 'native'], createdAt: now(), updatedAt: now() };
        setWs({ ...ws, projects: [p, ...ws.projects], activeProjectId: p.id });
      }}>+ New project</button>
      {ws.projects.map((p) => (
        <article key={p.id} className="panel">
          <Field label="Project name" value={p.name} onChange={(v) => updateProject(p.id, { name: v })} />
          <Field label="Description" value={p.description} rows={2} onChange={(v) => updateProject(p.id, { description: v })} />
          <Field label="Spoiler cutoff" value={p.spoilerCutoff ?? ''} onChange={(v) => updateProject(p.id, { spoilerCutoff: v || undefined })} />
          <h3>Members</h3>
          <ul className="members">
            {p.members.map((m) => {
              const a = ws.assets.find((x) => x.id === m.assetId);
              return (
                <li key={m.assetId}>
                  <button className="linklike" onClick={() => a && onSelect(a.id)}>{a ? a.name : '(missing asset)'}</button>
                  <span className="inline-actions">
                    <select value={m.role} aria-label="Role" onChange={(e) => updateProject(p.id, {
                      members: p.members.map((x) => x.assetId === m.assetId ? { ...x, role: e.target.value as ProjectRole } : x),
                    })}>
                      {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <button onClick={() => updateProject(p.id, { members: p.members.filter((x) => x.assetId !== m.assetId) })}>Remove</button>
                  </span>
                </li>
              );
            })}
          </ul>
          <select aria-label="Add member" defaultValue="" onChange={(e) => {
            const a = ws.assets.find((x) => x.id === e.target.value);
            if (a) updateProject(p.id, { members: [...p.members, {
              assetId: a.id,
              role: a.kind === 'character' ? 'primaryCharacter' : a.kind === 'lorebook' ? 'attachedBook' : 'member',
            }] });
            e.target.value = '';
          }}>
            <option value="">+ Add member…</option>
            {ws.assets.filter((a) => !p.members.some((m) => m.assetId === a.id))
              .map((a) => <option key={a.id} value={a.id}>{a.name} ({KIND_LABEL[a.kind]})</option>)}
          </select>
          <h3>Build targets</h3>
          <div className="chips">
            {TARGETS.map((t) => (
              <button key={t} className={p.buildTargets.includes(t) ? 'chip active' : 'chip'}
                onClick={() => updateProject(p.id, {
                  buildTargets: p.buildTargets.includes(t)
                    ? p.buildTargets.filter((x) => x !== t) : [...p.buildTargets, t],
                })}>{t}</button>
            ))}
          </div>
          <div className="actions">
            <button onClick={() => buildProject(p)}>Build</button>
            <button className="danger" onClick={() => {
              if (window.confirm(`Delete project "${p.name}"? Assets stay in the library.`)) {
                setWs({ ...ws, projects: ws.projects.filter((x) => x.id !== p.id) });
              }
            }}>Delete project</button>
          </div>
        </article>
      ))}
      {ws.projects.length === 0 && <p className="empty">No projects yet.</p>}
    </section>
  );
}

function ProviderCard({ provider }: { provider: ProviderDefinition }) {
  const [keyDraft, setKeyDraft] = useState('');
  const [hasKey, setHasKey] = useState(false);
  useEffect(() => { void vaultList().then((names) => setHasKey(names.includes(providerKeyName(provider.id)))); }, [provider.id]);
  const [models, setModels] = useState<CatalogModel[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setError('');
    try { setModels(await fetchCatalog(provider, fetchJson)); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  return (
    <article className="panel provider">
      <div className="detail-head">
        <div><h2>{provider.name}</h2><p>{provider.tagline}</p></div>
        <span className="card-kind">{provider.status === 'catalog-live' ? 'native' : 'planned'}</span>
      </div>
      {provider.baseUrl && <code className="base-url">{provider.baseUrl}</code>}
      <p className="card-meta">Key: {provider.keyHint}</p>
      <p className="card-meta">{provider.capabilities.join(' · ')}</p>
      {provider.quirks.length > 0 && <ul className="quirks">{provider.quirks.map((q) => <li key={q}>{q}</li>)}</ul>}
      {provider.status === 'catalog-live' && (
        <div className="row key-row">
          <input type="password" autoComplete="off" placeholder={hasKey ? 'Key saved in vault — paste to replace' : 'Paste API key'}
            value={keyDraft} onChange={(e) => setKeyDraft(e.target.value)} aria-label={`${provider.name} API key`} />
          <span className="inline-actions">
            <button disabled={!keyDraft.trim()} onClick={async () => {
              await vaultSet(providerKeyName(provider.id), keyDraft.trim());
              setKeyDraft(''); setHasKey(true);
            }}>Save to vault</button>
            {hasKey && <button className="danger" onClick={async () => {
              await vaultRemove(providerKeyName(provider.id)); setHasKey(false);
            }}>Remove</button>}
          </span>
        </div>
      )}
      {provider.publicCatalogUrl && (
        <button onClick={() => void load()} disabled={busy}>{busy ? 'Fetching…' : 'Fetch live model catalog'}</button>
      )}
      {error && <p className="error">Catalog fetch failed: {error}</p>}
      {models && (
        <>
          <p className="card-meta">{models.length} models</p>
          <ul className="models">
            {models.slice(0, 12).map((m) => (
              <li key={m.id}><code>{m.id}</code>
                {m.contextTokens ? <em>{Math.round(m.contextTokens / 1000)}k ctx</em> : null}
                {m.privacy ? <em>{m.privacy}</em> : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}
