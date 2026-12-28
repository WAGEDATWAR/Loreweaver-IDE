import type { Workspace, WorkspaceSnapshot } from '../core/types';

const DB_NAME = 'loreweaver-ide';
const STORE = 'kv';
const KEY = 'workspace-v5';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadWorkspace(): Promise<Workspace | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve((req.result as Workspace | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch { return null; }
}

export async function saveWorkspace(ws: Workspace): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(ws, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const SNAPSHOT_KEY = 'snapshots-v5';
const MAX_SNAPSHOTS = 20;

export async function loadSnapshots(): Promise<WorkspaceSnapshot[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve((req.result as WorkspaceSnapshot[] | undefined) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch { return []; }
}

export async function saveSnapshot(snapshot: WorkspaceSnapshot): Promise<WorkspaceSnapshot[]> {
  const existing = await loadSnapshots();
  const next = [snapshot, ...existing].slice(0, MAX_SNAPSHOTS);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(next, SNAPSHOT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return next;
}

export async function deleteSnapshot(id: string): Promise<WorkspaceSnapshot[]> {
  const next = (await loadSnapshots()).filter((s) => s.id !== id);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(next, SNAPSHOT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return next;
}
