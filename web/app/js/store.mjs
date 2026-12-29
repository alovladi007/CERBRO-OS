// Cerebro OS — local-first workspace store.
// IndexedDB is the primary store (large quotas, async); localStorage is the fallback.
// Migrates AXON v0.1 workspaces automatically.

const DB = 'cerebro-os', OBJ = 'kv', KEY = 'workspace', LS_KEY = 'cerebro-workspace-v2', LEGACY_KEY = 'axon-workspace-v1';
export const SCHEMA = 'cerebro-workspace-v2';
export const MAX_RUNS = 500;

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
const named = x => typeof x === 'string' && !!x.trim();

// Keep older rows that predate UUIDs and fingerprints. A null row or an
// object in place of a string can make Library and the project header unusable.
export function readableRun(r) {
  return record(r) && named(r.tool) && named(r.at) &&
    ['id','methodVersion','inputSha256','resultSha256','fullResultSha256'].every(k =>
      !Object.hasOwn(r,k) || typeof r[k] === 'string');
}

export class WorkspaceRecordError extends Error {
  constructor(section, index) {
    super('Check the ' + section + ' in project ' + (index + 1) + '.');
    this.section = section;
    this.number = index + 1;
  }
}

// Evidence and Overview display these numeric fields directly. Older saves
// may omit them or represent numbers as decimal strings.
function readableSearch(x) {
  const count=n=>n==null || ((typeof n==='number' || (typeof n==='string' && /^\d+$/.test(n))) &&
    Number.isSafeInteger(Number(n)) && Number(n)>=0);
  return record(x) && typeof x.query==='string' && count(x.lastCount) && count(x.newSinceLast) &&
    (x.opts==null || (record(x.opts) && (x.opts.since==='' || count(x.opts.since)))) &&
    (x.sources==null || (Array.isArray(x.sources) && x.sources.every(s=>typeof s==='string'))) &&
    (x.knownKeys==null || Array.isArray(x.knownKeys));
}

function checkRows(p, index) {
  if (!p.runs.every(readableRun)) throw new WorkspaceRecordError('analysis records',index);
  if (!p.protocols.every(x => record(x) && named(x.id) && typeof x.title === 'string'))
    throw new WorkspaceRecordError('protocols',index);
  if (!p.searches.every(readableSearch))
    throw new WorkspaceRecordError('saved searches',index);
  if (!record(p.screening) || !Object.values(p.screening).every(record))
    throw new WorkspaceRecordError('screening decisions',index);
}

export function newProject(name = 'My first project') {
  return { id: uid(), name, createdAt: now(), updatedAt: now(), papers: [], protocols: [], runs: [], searches: [], screening: {}, identified: {}, notes: '' };
}

function emptyWorkspace() {
  const p = newProject();
  return { schema: SCHEMA, activeProjectId: p.id, projects: [p], settings: { theme: 'system', density: 'comfortable', welcomed: false } };
}

/** Normalize any supported payload (v2 workspace or AXON v1) into a v2 workspace, validating shape. */
export function normalize(data) {
  const https = u => typeof u === 'string' && /^https:\/\//i.test(u);
  if (data?.schema === 'axon-workspace-v1' || (data?.schema === undefined && Array.isArray(data?.papers) && Array.isArray(data?.protocols) && Array.isArray(data?.runs) && !data.projects)) {
    const p = newProject('Imported AXON workspace');
    p.papers = data.papers.filter(x => typeof x.key === 'string' && typeof x.title === 'string' && https(x.url)).map(x => ({ ...x, sources: x.sources || [x.source].filter(Boolean) }));
    p.protocols = data.protocols.filter(x => named(x?.id) && typeof x.title === 'string');
    p.runs = data.runs.filter(readableRun);
    return { schema: SCHEMA, activeProjectId: p.id, projects: [p], settings: { theme: 'system', density: 'comfortable', welcomed: true } };
  }
  if (data?.schema !== SCHEMA || !Array.isArray(data.projects) || !data.projects.length ||
      ['papers','protocols','runs'].some(k => Object.hasOwn(data,k)) ||
      (data.settings !== undefined && !record(data.settings)) ||
      (data.settings?.ncbiKey != null && typeof data.settings.ncbiKey !== 'string'))
    throw Error('This is not a Cerebro OS or AXON workspace export.');
  const projects = data.projects.map((p,index) => {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') throw Error('Invalid project record.');
    const base = newProject(p.name);
    const merged = { ...base, ...p };
    for (const k of ['papers', 'protocols', 'runs', 'searches']) if (!Array.isArray(merged[k])) throw Error('Invalid project ' + k + '.');
    if (merged.papers.some(x => !record(x) || typeof x.key !== 'string' || typeof x.title !== 'string' || !https(x.url)))
      throw new WorkspaceRecordError('publication records',index);
    checkRows(merged,index);
    if (typeof merged.identified !== 'object' || !merged.identified || Array.isArray(merged.identified)) throw Error('Invalid identified records.');

    return merged;
  });
  if (new Set(projects.map(p => p.id)).size !== projects.length) throw Error('Duplicate project IDs.');
  return { schema: SCHEMA, activeProjectId: projects.some(p => p.id === data.activeProjectId) ? data.activeProjectId : projects[0].id, projects, settings: { theme: 'system', density: 'comfortable', welcomed: true, ...(data.settings || {}) } };
}

// Plain normalize also supports previewing a partial AXON migration. Never
// commit such a preview to storage if a record would disappear in the process.
function durableWorkspace(data) {
  const next = normalize(data);
  if (data.schema !== SCHEMA) {
    if (Object.hasOwn(data,'projects') || ['papers','protocols','runs'].some(k =>
      !Array.isArray(data[k]) || data[k].length !== next.projects[0][k].length))
      throw Error('Legacy migration would discard records. Original retained.');
    checkRows(next.projects[0],0);
  }
  return next;
}

function idb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(OBJ);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error('Workspace database blocked by another connection.'));
  });
}
async function idbGet(key) {
  const db = await idb();
  try { return await new Promise((resolve, reject) => {
    const tx = db.transaction(OBJ), r = tx.objectStore(OBJ).get(key);
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    tx.onabort = () => reject(tx.error || Error('Workspace read aborted.'));
  }); } finally { db.close(); }
}
const serialized = value => value === undefined ? undefined : JSON.stringify(value);
class WorkspaceConflict extends Error {}
async function idbCompareAndSet(key, expected, value, archiveKey) {
  const db = await idb();
  try { return await new Promise((resolve, reject) => {
    const tx = db.transaction(OBJ, 'readwrite'), object = tx.objectStore(OBJ), r = object.get(key);
    let conflict = false;
    r.onsuccess = () => {
      try {
        if (serialized(r.result) !== expected) { conflict = true; tx.abort(); return; }
        if (archiveKey && r.result !== undefined) object.put(r.result, archiveKey);
        object.put(value, key);
      } catch { tx.abort(); }
    };
    tx.oncomplete = () => resolve(true);
    tx.onabort = () => reject(conflict ? new WorkspaceConflict('Another tab changed the workspace.') : tx.error || Error('Workspace write aborted.'));
    tx.onerror = () => {}; // onabort settles the promise
  }); } finally { db.close(); }
}

export function createWorkspaceStore() {
  const listeners = new Set();
  return {
  state: emptyWorkspace(),
  backend: 'memory',
  target: null,
  expected: undefined,
  recovery: null,
  dirty: false,
  get project() { return this.state.projects.find(p => p.id === this.state.activeProjectId) || this.state.projects[0]; },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  notify() { listeners.forEach(fn => fn(this.state)); },
  protect(raw, source, reason, { clear = true, recoverable = false } = {}) {
    this.recovery = { raw, source, reason, recoverable };
    if (clear) this.state = emptyWorkspace();
    this.backend = 'memory';
    this.notify();
    return { migrated: false, recovery: true };
  },
  async load() {
    await this.writeQueue;
    this.recovery = null; this.target = null; this.expected = undefined; this.dirty = false;
    this.state = emptyWorkspace(); this.backend = 'memory';
    let raw, source = 'IndexedDB', data, migrated = false, readableInvalid = false;
    try {
      if (globalThis.indexedDB) {
        this.target = 'IndexedDB';
        data = await idbGet(KEY);
        raw = data; this.expected = serialized(data);
        if (data !== undefined) {
          raw = data; readableInvalid = true;
          this.state = durableWorkspace(data);
          this.backend = this.target;
          return { migrated: false, recovery: false };
        }
      }
      source = 'localStorage'; readableInvalid = false; raw = undefined;
      const ls = globalThis.localStorage;
      if (ls) {
        raw = ls.getItem(LS_KEY);
        if (raw !== null) {
          // Stay on the backend that owns the current workspace, never switch silently.
          this.target = 'localStorage'; this.expected = raw; readableInvalid = true;
          this.state = durableWorkspace(JSON.parse(raw)); this.backend = this.target;
          return { migrated: false, recovery: false };
        }
        if (!this.target) { this.target = 'localStorage'; this.expected = null; }
        source = 'AXON legacy localStorage'; raw = undefined; readableInvalid = false;
        raw = ls.getItem(LEGACY_KEY);
        if (raw !== null) {
          readableInvalid = true; data = JSON.parse(raw);
          this.state = durableWorkspace(data); migrated = true;
        }
      }
    } catch (error) {
      // A parser error can include snippets of the original private JSON.
      const reason = error instanceof WorkspaceRecordError ? error.message :
        readableInvalid ? 'The saved workspace failed validation.' : 'Browser storage could not be read.';
      return this.protect(raw, source, reason, {recoverable:readableInvalid});
    }
    // Save only a new/migrated workspace. The original AXON key is never deleted.
    const saved = await this.save();
    return { migrated: migrated && saved, recovery: !!this.recovery };
  },

  saveTimer: null,
  saveResolvers: [],
  writeQueue: Promise.resolve(),
  /** Debounce and compare against the last durable snapshot inside a write transaction. */
  save() {
    this.dirty = true;
    if (this.recovery) return Promise.resolve(false);
    clearTimeout(this.saveTimer);
    return new Promise(resolve => {
      this.saveResolvers.push(resolve);
      this.saveTimer = setTimeout(() => {
        const pending = this.saveResolvers.splice(0);
        let snapshot;
        try { snapshot = JSON.parse(JSON.stringify(this.state)); }
        catch { this.protect(undefined, this.target, 'Workspace cannot be serialized.', { clear: false }); pending.forEach(done => done(false)); return; }
        this.writeQueue = this.writeQueue.catch(() => {}).then(async () => {
          let saved = false;
          try {
            if (this.recovery) return;
            if (this.target === 'IndexedDB') {
              await idbCompareAndSet(KEY, this.expected, snapshot);
              this.expected = serialized(snapshot);
            } else if (this.target === 'localStorage') {
              const locks = globalThis.navigator?.locks;
              if (!locks) throw Error('Safe localStorage writes require Web Locks support.');
              await locks.request('cerebro-workspace-write-v2', () => {
                if (localStorage.getItem(LS_KEY) !== this.expected) throw new WorkspaceConflict('Another tab changed the workspace.');
                const next = serialized(snapshot);
                localStorage.setItem(LS_KEY, next); this.expected = next;
              });
            } else throw Error('No persistent workspace storage is available.');
            this.backend = this.target;
            this.dirty = serialized(this.state) !== serialized(snapshot);
            saved = true;
          } catch (error) {
            this.protect(undefined, this.target, error instanceof WorkspaceConflict ? 'Another tab saved changes. Export this tab’s work before reloading.' : 'Workspace write failed: ' + error.message, { clear: false });
          } finally { pending.forEach(done => done(saved)); this.notify(); }
        });
      }, 120);
    });
  },

  update(mutator) {
    mutator(this.project, this.state);
    this.project.updatedAt = now();
    const p = this.save();
    listeners.forEach(fn => fn(this.state));
    return p;
  },

  switchProject(id) { if (this.state.projects.some(p => p.id === id)) { this.state.activeProjectId = id; this.save(); listeners.forEach(fn => fn(this.state)); } },
  createProject(name) { const p = newProject(name); this.state.projects.push(p); this.state.activeProjectId = p.id; this.save(); listeners.forEach(fn => fn(this.state)); return p; },
  deleteProject(id) {
    if (this.state.projects.length < 2) throw Error('Keep at least one project.');
    this.state.projects = this.state.projects.filter(p => p.id !== id);
    if (this.state.activeProjectId === id) this.state.activeProjectId = this.state.projects[0].id;
    this.save(); listeners.forEach(fn => fn(this.state));
  },
  replace(data) { if (this.recovery) return Promise.resolve(false); this.state = durableWorkspace(data); const result = this.save(); this.notify(); return result; },
  /** User-confirmed recovery only; preserve the original and require unchanged durable storage. */
  async restore(data) {
    if (!this.recovery) return this.replace(data);
    const recovery = this.recovery;
    if (!recovery.recoverable || recovery.raw === undefined || !this.target) return false;
    const next = durableWorkspace(data), archive = 'cerebro-recovery-' + uid();
    try {
      if (this.target === 'IndexedDB') {
        await idbCompareAndSet(KEY, this.expected, next, archive);
        this.expected = serialized(next);
      } else {
        if (!globalThis.navigator?.locks) return false;
        await navigator.locks.request('cerebro-workspace-write-v2', () => {
          if (localStorage.getItem(LS_KEY) !== this.expected) throw new WorkspaceConflict('Another tab changed the workspace.');
          if (recovery.source === 'localStorage') localStorage.setItem(archive, recovery.raw);
          localStorage.setItem(LS_KEY, serialized(next));
          this.expected = serialized(next);
        });
      }
      this.state = next; this.recovery = null; this.backend = this.target; this.dirty = false; this.notify();
      return true;
    } catch { return false; }
  },
  exportRecovery() { return this.recovery?.raw !== undefined ? (typeof this.recovery.raw === 'string' ? this.recovery.raw : JSON.stringify(this.recovery.raw)) : null; },
  exportJSON() { return JSON.stringify({ ...this.state, exportedAt: now(), app: 'Cerebro OS' }); },
  async estimate() { try { return await navigator.storage?.estimate?.(); } catch { return null; } },
  };
}
export const store = createWorkspaceStore();
