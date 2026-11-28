// Single-process encrypted persistence for the opt-in sync pilot. No data under web/.
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdirSync, realpathSync, openSync, closeSync, readFileSync, writeFileSync, unlinkSync, promises as fs } from 'node:fs';
import path from 'node:path';

const AAD = Buffer.from('cerebro-sync-store-v1');
const empty = () => ({ version: 1, users: [], sessions: [], projects: [], audit: [] });
export class SyncStore {
  constructor({ directory, key, webRoot }) {
    if (!/^[a-f0-9]{64}$/i.test(key || '')) throw Error('SYNC_KEY must contain exactly 64 hexadecimal characters.');
    this.key = Buffer.from(key, 'hex');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.directory = realpathSync(directory);
    const root = realpathSync(webRoot);
    if (this.directory === root || this.directory.startsWith(root + path.sep)) throw Error('SYNC_DATA_DIR must be outside WEB_ROOT.');
    this.file = path.join(this.directory, 'workspace.enc');
    this.lock = path.join(this.directory, 'writer.lock');
    try { this.fd = openSync(this.lock, 'wx', 0o600); }
    catch (e) { if (e.code === 'EEXIST') throw Error('Sync storage is already locked. Run one process; after a crash, confirm no writer is running before removing writer.lock.'); throw e; }
    writeFileSync(this.fd, `${process.pid}\n`);
    try {
      let bytes;
      try { bytes = readFileSync(this.file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (bytes) {
        if (bytes.length < 29 || bytes.length > 64 * 1024 * 1024) throw Error('Invalid sync storage size.');
        const cipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
        cipher.setAAD(AAD); cipher.setAuthTag(bytes.subarray(12, 28));
        this.state = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString());
        if (this.state.version !== 1 || !['users', 'sessions', 'projects', 'audit'].every(k => Array.isArray(this.state[k]))) throw Error('Invalid sync storage schema.');
      } else this.state = empty();
    } catch { closeSync(this.fd); unlinkSync(this.lock); throw Error('Cannot decrypt/read sync storage. Check SYNC_KEY and restore a valid backup; existing data was not replaced.'); }
    this.queue = Promise.resolve(); this.closed = false;
  }
  async read(fn) { await this.queue; return fn(this.state); }
  transaction(fn) {
    if (this.closed) return Promise.reject(Error('Sync storage is closed.'));
    const task = this.queue.then(async () => {
      const next = structuredClone(this.state), result = await fn(next);
      const plain = Buffer.from(JSON.stringify(next));
      if (plain.length > 64 * 1024 * 1024 - 28) throw Error('Sync pilot storage limit reached.');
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
      this.state = next;
      return result;
    });
    this.queue = task.catch(() => {});
    return task;
  }
  async close() {
    if (this.closed) return this.queue;
    this.closed = true;
    await this.queue;
    closeSync(this.fd); unlinkSync(this.lock);
  }
}
