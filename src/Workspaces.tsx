import { useRef, useState } from 'react';
import {
  exportCharx, exportChubBook, exportRisuBook, exportSillyTavernBook,
} from './core/exporters';
import { newId, now } from './core/schema';
import type {
  Asset, AssetKind, BuildTarget, Project, ProjectRole, Workspace,
} from './core/types';

const KIND_ICON: Record<AssetKind, string> = {
  lorebook: '▤', character: '◉', persona: '◎', scenario: '⬡', promptPreset: '≡',
  regexPack: '.*', template: '▦', styleGuide: '✎', sourceCorpus: '❧', collection: '▣',
};
const KIND_LABEL: Record<AssetKind, string> = {
  lorebook: 'Lorebooks', character: 'Characters', persona: 'Personas', scenario: 'Scenarios',
  promptPreset: 'Presets', regexPack: 'Regex packs', template: 'Templates',
  styleGuide: 'Style guides', sourceCorpus: 'Sources', collection: 'Collections',
};
const ROLES: ProjectRole[] = ['primaryCharacter', 'attachedBook', 'persona', 'scenario', 'preset', 'regexPack', 'styleGuide', 'source', 'member'];
const TARGETS: BuildTarget[] = ['sillytavern', 'chub', 'risu', 'charx', 'native'];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';

function download(name: string, data: BlobPart, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/**
 * Projects as workspaces (D-13): a workspace holds the files, context and
 * sessions for what you're working on. Assets join from the library or by
 * direct import, and show in a hierarchical tree. Chat scopes to the active
 * workspace.
 */
export function WorkspacesPage({ ws, setWs, setNotice, onOpenAsset, onImportInto }: {
  ws: Workspace;
  setWs: (ws: Workspace) => void;
  setNotice: (n: string) => void;
  onOpenAsset: (id: string) => void;
  onImportInto: (projectId: string, file: File) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const importRef = useRef<HTMLInputElement>(null);
  const importTarget = useRef<string | null>(null);

  function updateProject(id: string, patch: Partial<Project>) {
    setWs({ ...ws, projects: ws.projects.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: now() } : p)) });
  }

  function toggle(key: string) {
    const next = new Set(expanded);
    if (next.has(key)) next.delete(key); else next.add(key);
    setExpanded(next);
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
      if (target === 'native') { download(`${slug(p.name)}-workspace.json`, JSON.stringify({ project: p, assets: members }, null, 2)); built++; }
    }
    setNotice(built ? `Built ${built} file(s) for ${p.name}.` : 'Nothing to build — add files and targets first.');
  }

  return (
    <section>
      <div className="page-head"><h1>Workspaces</h1><span>Files, context, sessions — one place per project</span></div>
      <div className="actions">
        <button className="primary" onClick={() => {
          const p: Project = {
            id: newId('project'), name: 'Untitled workspace', description: '', context: '',
            members: [], buildTargets: ['sillytavern', 'native'], createdAt: now(), updatedAt: now(),
          };
          setWs({ ...ws, projects: [p, ...ws.projects], activeProjectId: p.id });
        }}>+ New workspace</button>
      </div>
      <input ref={importRef} type="file" accept=".json,.lwproj,.png,.charx,application/json" hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && importTarget.current) onImportInto(importTarget.current, f);
          e.target.value = '';
        }} />

      {ws.projects.map((p) => {
        const members = p.members
          .map((m) => ({ member: m, asset: ws.assets.find((a) => a.id === m.assetId) }))
          .filter((x): x is { member: typeof x.member; asset: Asset } => Boolean(x.asset));
        const byKind = new Map<AssetKind, typeof members>();
        for (const item of members) {
          byKind.set(item.asset.kind, [...(byKind.get(item.asset.kind) ?? []), item]);
        }
        const sessions = ws.sessions.filter((s) =>
          s.projectId === p.id || s.assetIds.some((id) => p.members.some((m) => m.assetId === id)));
        const isActive = ws.activeProjectId === p.id;
        return (
          <article key={p.id} className={`panel workspace ${isActive ? 'active-workspace' : ''}`}>
            <div className="row">
              <input className="workspace-name" value={p.name} aria-label="Workspace name"
                onChange={(e) => updateProject(p.id, { name: e.target.value })} />
              <span className="inline-actions">
                {isActive
                  ? <span className="pending-badge">active workspace</span>
                  : <button onClick={() => setWs({ ...ws, activeProjectId: p.id })}>Set active</button>}
                <button onClick={() => buildProject(p)}>Build</button>
              </span>
            </div>
            <label className="field"><span>Workspace context (given to agents)</span>
              <textarea rows={3} value={p.context ?? ''}
                placeholder="Tone, canon rules, spoiler cutoff, what we're building…"
                onChange={(e) => updateProject(p.id, { context: e.target.value })} />
            </label>
            <div className="field-grid">
              <label className="field"><span>Description</span>
                <input value={p.description} onChange={(e) => updateProject(p.id, { description: e.target.value })} /></label>
              <label className="field"><span>Spoiler cutoff</span>
                <input value={p.spoilerCutoff ?? ''} onChange={(e) => updateProject(p.id, { spoilerCutoff: e.target.value || undefined })} /></label>
            </div>

            <div className="tree" role="tree" aria-label={`${p.name} files`}>
              {[...byKind.entries()].map(([kind, items]) => {
                const groupKey = `${p.id}:${kind}`;
                const open = expanded.has(groupKey) || items.length <= 6;
                return (
                  <div key={kind} className="tree-group">
                    <button className="tree-row group" onClick={() => toggle(groupKey)} aria-expanded={open}>
                      <span>{open ? '▾' : '▸'}</span> {KIND_ICON[kind]} {KIND_LABEL[kind]}
                      <em>{items.length}</em>
                    </button>
                    {open && items.map(({ member, asset }) => (
                      <div key={asset.id}>
                        <div className="tree-row file">
                          {asset.kind === 'lorebook'
                            ? <button className="tree-toggle" aria-label="Toggle entries"
                                onClick={() => toggle(`${p.id}:${asset.id}`)}>
                                {expanded.has(`${p.id}:${asset.id}`) ? '▾' : '▸'}
                              </button>
                            : <span className="tree-toggle" />}
                          <button className="tree-name" onClick={() => onOpenAsset(asset.id)}>
                            {KIND_ICON[asset.kind]} {asset.name}
                            {asset.kind === 'lorebook' && <em>{asset.entries.length} entries</em>}
                          </button>
                          <select aria-label="Role" value={member.role} className="role-select"
                            onChange={(e) => updateProject(p.id, {
                              members: p.members.map((m) => m.assetId === asset.id
                                ? { ...m, role: e.target.value as ProjectRole } : m),
                            })}>
                            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                          </select>
                          <button className="tree-remove" aria-label={`Remove ${asset.name} from workspace`}
                            onClick={() => updateProject(p.id, {
                              members: p.members.filter((m) => m.assetId !== asset.id),
                            })}>×</button>
                        </div>
                        {asset.kind === 'lorebook' && expanded.has(`${p.id}:${asset.id}`) && (
                          <ul className="tree-entries">
                            {asset.entries.slice(0, 100).map((e) => (
                              <li key={e.id} className={e.enabled ? '' : 'disabled-text'}>
                                {e.constant ? '◆' : '·'} {e.title}
                                <em>{e.keys.slice(0, 2).join(', ')}</em>
                              </li>
                            ))}
                            {asset.entries.length > 100 && <li>…{asset.entries.length - 100} more</li>}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
              {members.length === 0 && <p className="hint">No files yet — add from your library or import directly.</p>}
              {sessions.length > 0 && (
                <div className="tree-group">
                  <div className="tree-row group"><span>▾</span> ◈ Sessions<em>{sessions.length}</em></div>
                  {sessions.slice(0, 8).map((s) => (
                    <div key={s.id} className="tree-row file">
                      <span className={`status-dot ${s.status}`} aria-hidden />
                      <span className="tree-name static">{s.title}<em>{s.kind}</em></span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="actions">
              <select aria-label="Add from library" defaultValue="" style={{ width: 'auto', flex: 1 }}
                onChange={(e) => {
                  const a = ws.assets.find((x) => x.id === e.target.value);
                  if (a) updateProject(p.id, { members: [...p.members, {
                    assetId: a.id,
                    role: a.kind === 'character' ? 'primaryCharacter' : a.kind === 'lorebook' ? 'attachedBook' : 'member',
                  }] });
                  e.target.value = '';
                }}>
                <option value="">+ Add from library…</option>
                {ws.assets.filter((a) => !p.members.some((m) => m.assetId === a.id))
                  .map((a) => <option key={a.id} value={a.id}>{KIND_ICON[a.kind]} {a.name}</option>)}
              </select>
              <button onClick={() => { importTarget.current = p.id; importRef.current?.click(); }}>
                Import into workspace
              </button>
            </div>
            <div className="chips">
              <span className="scope-label">Build:</span>
              {TARGETS.map((t) => (
                <button key={t} className={p.buildTargets.includes(t) ? 'chip active' : 'chip'}
                  onClick={() => updateProject(p.id, {
                    buildTargets: p.buildTargets.includes(t)
                      ? p.buildTargets.filter((x) => x !== t) : [...p.buildTargets, t],
                  })}>{t}</button>
              ))}
              <button className="danger" onClick={() => {
                if (window.confirm(`Delete workspace "${p.name}"? Files stay in the library.`)) {
                  setWs({ ...ws, projects: ws.projects.filter((x) => x.id !== p.id) });
                }
              }}>Delete workspace</button>
            </div>
          </article>
        );
      })}
      {ws.projects.length === 0 && <p className="empty">No workspaces yet.</p>}
    </section>
  );
}
