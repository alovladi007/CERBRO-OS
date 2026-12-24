// A throwaway PostgreSQL cluster on a private Unix socket: no TCP port is opened.
import { spawnSync } from 'node:child_process';
import { chmodSync, chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const versions = '/usr/lib/postgresql';
const bin = existsSync(versions) ? readdirSync(versions).sort((a, b) => b - a).map(v => path.join(versions, v, 'bin')).find(d => existsSync(path.join(d, 'initdb'))) : null;
const driver = await import('pg').then(m => m.default, () => null);
export const unavailable = !bin ? 'PostgreSQL is not installed' : !driver ? 'run npm install for the pg driver' : false;

export function startPostgres() {
  const root = mkdtempSync(path.join(tmpdir(), 'cpg-')), data = path.join(root, 'data');
  // PostgreSQL refuses to run as root, so use the unprivileged "nobody" account there.
  const user = process.getuid() === 0 ? { uid: 65534, gid: 65534 } : {};
  if (user.uid) chownSync(root, user.uid, user.gid);
  chmodSync(root, 0o700);
  const run = (name, args) => {
    const r = spawnSync(path.join(bin, name), args, { ...user, cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, LC_ALL: 'C' } });
    if (r.status !== 0) throw Error(`${name}: ${r.stderr}`);
  };
  run('initdb', ['-D', data, '-U', 'cerebro', '-A', 'trust', '-E', 'UTF8', '--no-sync']);
  run('pg_ctl', ['-D', data, '-w', '-l', path.join(root, 'log'), '-o', `-c listen_addresses='' -k ${root} -c fsync=off`, 'start']);
  let n = 0;
  return {
    async database() {
      const name = `t${++n}`, client = new driver.Client({ host: root, user: 'cerebro', database: 'postgres' });
      await client.connect(); await client.query(`CREATE DATABASE ${name}`); await client.end();
      return `postgresql://cerebro@/${name}?host=${encodeURIComponent(root)}`;
    },
    async query(url, sql) { const c = new driver.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql)).rows; } finally { await c.end(); } },
    stop() { try { run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); } finally { rmSync(root, { recursive: true, force: true }); } },
  };
}
