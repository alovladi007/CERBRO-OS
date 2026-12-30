// Disposable cluster. Prefer a private Unix socket. In restricted runners opt into
// loopback TCP with a new random SCRAM password for each test cluster.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, chownSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const versions = '/usr/lib/postgresql';
const bin = process.env.POSTGRES_TEST_BIN || (existsSync(versions) ? readdirSync(versions).sort((a, b) => b - a).map(v => path.join(versions, v, 'bin')).find(d => existsSync(path.join(d, 'initdb'))) : null);
const driver = await import('pg').then(m => m.default, () => null);
export const unavailable = !bin ? 'PostgreSQL is not installed' : !driver ? 'run npm install for the pg driver' : false;

// Only archives produced by this fixture can enter a new disposable cluster.
const archives = new WeakMap();

export function startPostgres() {
  const root = mkdtempSync(path.join(tmpdir(), 'cpg-')), data = path.join(root, 'data');
  const tcp = process.env.POSTGRES_TEST_TCP === '1', password = randomBytes(32).toString('hex');
  const host = tcp ? '127.0.0.1' : root, port = tcp ? 4703 : 5432;
  const pwFile = path.join(root, 'secret');
  // PostgreSQL refuses to run as root, so use the unprivileged "nobody" account there.
  const user = process.getuid() === 0 ? { uid: 65534, gid: 65534 } : {};
  if (user.uid) chownSync(root, user.uid, user.gid);
  chmodSync(root, 0o700);
  const run = (name, args, extraEnv = {}) => {
    const r = spawnSync(path.join(bin, name), args, { ...user, cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, LC_ALL: 'C', LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH, ...extraEnv } });
    if (r.status !== 0) throw Error(`${name}: ${r.stderr}`);
  };
  try {
    if (tcp) {
      writeFileSync(pwFile, password + '\n', { mode: 0o600, flag: 'wx' });
      if (user.uid) chownSync(pwFile, user.uid, user.gid);
    }
    const auth = tcp ? ['-A', 'scram-sha-256', '--pwfile', pwFile] : ['-A', 'trust'];
    run('initdb', ['-D', data, '-U', 'cerebro', ...auth, '-E', 'UTF8', '--no-sync']);
    if (tcp) rmSync(pwFile);
    const binding = tcp ? `-h 127.0.0.1 -p ${port} -c unix_socket_directories=''` : `-c listen_addresses='' -k ${root}`;
    run('pg_ctl', ['-D', data, '-w', '-l', path.join(root, 'log'), '-o', `${binding} -c fsync=off`, 'start']);
  } catch (error) { rmSync(root, { recursive: true, force: true }); throw error; }
  let n = 0;
  const databases = new Map();
  const file = path.join(root, 'rehearsal.dump');
  const args = ['-h', host, '-p', String(port), '-U', 'cerebro', '--no-owner', '--no-privileges', '--no-password'];
  function backup(source) {
    if (!databases.has(source)) throw Error('Expected a disposable source.');
    try {
      run('pg_dump', [...args, '-Fc', '--exclude-table-data=cerebro_sessions', '-f', file, databases.get(source)], { PGPASSWORD: password });
      const handle = Object.freeze({});
      archives.set(handle, readFileSync(file));
      return handle;
    } finally { rmSync(file, { force: true }); }
  }
  function restore(handle, target) {
    if (!archives.has(handle) || !databases.has(target)) throw Error('Expected a fixture backup and disposable target.');
    try {
      writeFileSync(file, archives.get(handle), { mode: 0o600, flag: 'wx' });
      if (user.uid) chownSync(file, user.uid, user.gid);
      run('pg_restore', [...args, '--single-transaction', '--exit-on-error', '-d', databases.get(target), file], { PGPASSWORD: password });
    } finally { rmSync(file, { force: true }); }
  }
  return {
    async database() {
      const name = `t${++n}`, client = new driver.Client({ host, port, password, user: 'cerebro', database: 'postgres' });
      await client.connect();
      try { await client.query(`CREATE DATABASE ${name}`); } finally { await client.end(); }
      const url = tcp ? `postgresql://cerebro:${password}@${host}:${port}/${name}` :
        `postgresql://cerebro@/${name}?host=${encodeURIComponent(root)}&port=${port}`;
      databases.set(url, name);
      return url;
    },
    async query(url, sql) { const c = new driver.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql)).rows; } finally { await c.end(); } },
    backup, restore,
    dumpRestore(source, target) {
      if (source === target || !databases.has(source) || !databases.has(target)) throw Error('Use separate disposable databases.');
      restore(backup(source), target);
    },
    stop() { try { run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); } finally { rmSync(root, { recursive: true, force: true }); } },
  };
}
