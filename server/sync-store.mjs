// Single-process encrypted persistence for the opt-in sync pilot. No data under web/.
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdirSync, realpathSync, openSync, closeSync, readFileSync, writeFileSync, unlinkSync, promises as fs } from 'node:fs';
import path from 'node:path';

const AAD = Buffer.from('cerebro-sync-store-v1');
export const MAX_SNAPSHOT_BYTES = 64 * 1024 * 1024;
export function decodeSnapshot(bytes, key) {
  if (!/^[a-f0-9]{64}$/i.test(key || '')) throw Error('SYNC_KEY must contain exactly 64 hexadecimal characters.');
  if (bytes.length < 29 || bytes.length > MAX_SNAPSHOT_BYTES) throw Error('Invalid sync storage size.');
  try {
    const cipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), bytes.subarray(0, 12));
    cipher.setAAD(AAD); cipher.setAuthTag(bytes.subarray(12, 28));
    const state = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString());
    if (state.version !== 1 || !['users', 'sessions', 'projects', 'audit'].every(k => Array.isArray(state[k]))) throw Error();
    return state;
  } catch { throw Error('Cannot authenticate or decode encrypted sync snapshot.'); }
}
const empty = () => ({ version: 1, users: [], sessions: [], projects: [], audit: [] });
export class SyncStore {
  constructor({ directory, key, webRoot, backupDirectory, backupIntervalMs = 86400000, backupKeep = 7, logger = () => {} }) {
    if (!/^[a-f0-9]{64}$/i.test(key || '')) throw Error('SYNC_KEY must contain exactly 64 hexadecimal characters.');
    this.key = Buffer.from(key, 'hex');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.directory = realpathSync(directory);
    const root = realpathSync(webRoot);
    if (this.directory === root || this.directory.startsWith(root + path.sep)) throw Error('SYNC_DATA_DIR must be outside WEB_ROOT.');
    this.backupStatus = { enabled: !!backupDirectory, lastSuccess: null, failures: 0, intervalMs: backupDirectory ? backupIntervalMs : null };
    this.logger = logger;
    if (backupDirectory) {
      if (!Number.isSafeInteger(backupIntervalMs) || backupIntervalMs < 60000 || backupIntervalMs > 2147483647 ||
          !Number.isSafeInteger(backupKeep) || backupKeep < 1 || backupKeep > 90) throw Error('Backup interval must be 1–35791 minutes and retention 1–90 snapshots.');
      mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
      this.backupDirectory = realpathSync(backupDirectory);
      const within = (a,b) => a === b || a.startsWith(b + path.sep);
      if (within(this.backupDirectory, root) || within(this.backupDirectory, this.directory) || within(this.directory, this.backupDirectory))
        throw Error('SYNC_BACKUP_DIR must be a separate private directory outside WEB_ROOT and SYNC_DATA_DIR.');
      this.backupKeep = backupKeep; this.backupIntervalMs = backupIntervalMs;
    }
    this.file = path.join(this.directory, 'workspace.enc');
    this.lock = path.join(this.directory, 'writer.lock');
    try { this.fd = openSync(this.lock, 'wx', 0o600); }
    catch (e) { if (e.code === 'EEXIST') throw Error('Sync storage is already locked. Run one process; after a crash, confirm no writer is running before removing writer.lock.'); throw e; }
    writeFileSync(this.fd, `${process.pid}\n`);
    try {
      let bytes;
      try { bytes = readFileSync(this.file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      this.hasData = Boolean(bytes);
      if (bytes) {
        this.state = decodeSnapshot(bytes, key);
      } else this.state = empty();
    } catch { closeSync(this.fd); unlinkSync(this.lock); throw Error('Cannot decrypt/read sync storage. Check SYNC_KEY and restore a valid backup; existing data was not replaced.'); }
    this.queue = Promise.resolve(); this.closed = false;
    this.metrics = { writes: 0, failedWrites: 0, rejectedWrites: 0, lastWriteMs: null };
    if (this.backupDirectory) {
      if (this.hasData) this.backupNow().catch(() => {});
      this.backupTimer = setInterval(() => this.backupNow().catch(() => {}), this.backupIntervalMs);
      this.backupTimer.unref();
    }
  }
  async read(fn) { await this.queue; return fn(this.state); }
  transaction(fn) {
    if (this.closed) return Promise.reject(Error('Sync storage is closed.'));
    const task = this.queue.then(async () => {
      const started = performance.now();
      const next = structuredClone(this.state), result = await fn(next);
      const plain = Buffer.from(JSON.stringify(next));
      if (plain.length > MAX_SNAPSHOT_BYTES - 28) throw Error('Sync pilot storage limit reached.');
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
      cipher.setAAD(AAD);
      const data = Buffer.concat([cipher.update(plain), cipher.final()]);
      const target = this.file + '.' + randomBytes(8).toString('hex') + '.tmp';
      try {
        const handle = await fs.open(target, 'wx', 0o600);
        try { await handle.writeFile(Buffer.concat([iv, cipher.getAuthTag(), data])); await handle.sync(); }
        finally { await handle.close(); }
        await fs.rename(target, this.file);
      } catch (e) { await fs.unlink(target).catch(() => {}); throw e; }
      this.state = next; this.hasData = true;
      this.metrics.writes++; this.metrics.lastWriteMs = performance.now() - started;
      if (this.backupDirectory && this.backupStatus.lastSuccess === null && this.backupStatus.failures === 0) await this.writeBackup().catch(() => {});
      return result;
    });
    this.queue = task.catch(error => { if (error.status >= 400 && error.status < 500) this.metrics.rejectedWrites++; else this.metrics.failedWrites++; });
    return task;
  }
  async writeBackup() {
    if (!this.backupDirectory) throw Error('Encrypted backups are not configured.');
    const name = 'workspace-' + new Date().toISOString().replace(/[:.]/g,'-') + '-' + randomBytes(6).toString('hex') + '.enc';
    const destination = path.join(this.backupDirectory, name), temporary = destination + '.tmp';
    try {
      const bytes = await fs.readFile(this.file).catch(e => {
        if (e.code === 'ENOENT' && !this.hasData) return null;
        throw e;
      });
      if (bytes === null) return null; // no committed data yet
      // A corrupt live ciphertext must never displace the last known-good snapshot.
      decodeSnapshot(bytes, this.key.toString('hex'));
      const handle = await fs.open(temporary, 'wx', 0o600);
      try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
      await fs.rename(temporary, destination);
      const files = (await fs.readdir(this.backupDirectory)).filter(n => /^workspace-\d{4}-\d{2}-\d{2}T[\d-]+Z-[a-f0-9]{12}\.enc$/.test(n)).sort();
      for (const old of files.filter(n => n !== name).slice(0, Math.max(0, files.length - this.backupKeep))) await fs.unlink(path.join(this.backupDirectory, old));
      this.backupStatus.lastSuccess = new Date().toISOString();
      this.logger({ msg: 'sync-backup-completed', bytes: bytes.length });
      return destination;
    } catch (e) {
      await fs.unlink(temporary).catch(() => {});
      this.backupStatus.failures++; this.logger({ level: 'error', msg: 'sync-backup-failed', code: e.code || 'unknown' });
      throw e;
    }
  }
  backupNow() {
    if (this.closed) return Promise.reject(Error('Sync storage is closed.'));
    const task = this.queue.then(() => this.writeBackup());
    this.queue = task.catch(() => {});
    return task;
  }
  health() { return { ...this.metrics, hasData: this.hasData, backup: { ...this.backupStatus } }; }
  async close() {
    if (this.closed) return this.queue;
    this.closed = true;
    clearInterval(this.backupTimer);
    await this.queue;
    closeSync(this.fd); unlinkSync(this.lock);
  }
}
