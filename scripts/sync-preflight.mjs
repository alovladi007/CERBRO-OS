import * as fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createProxyResolver } from '../server/proxy.mjs';
import { getMethods } from '../server/replay-methods.mjs';
import { syncConfig } from '../server/sync-api.mjs';

const fileOptions = ['SYNC_DATA_DIR', 'SYNC_BACKUP_DIR', 'SYNC_BACKUP_INTERVAL_MINUTES', 'SYNC_BACKUP_KEEP'];
const within = (a,b) => a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);

async function checkVolumes(env, { realpath, stat, access }) {
  if (!env.SYNC_DATA_DIR || !env.SYNC_BACKUP_DIR) throw Error();
  const [data, backup, web] = await Promise.all([path.resolve(env.SYNC_DATA_DIR), env.SYNC_BACKUP_DIR,
    env.WEB_ROOT ? path.resolve(env.WEB_ROOT) : fileURLToPath(new URL('../web', import.meta.url))].map(p => realpath(p)));
  if (within(data,backup) || within(backup,data) || within(data,web) || within(backup,web)) throw Error();
  const [a,b] = await Promise.all([stat(data),stat(backup)]);
  // Different device IDs are necessary for this gate. Durability needs separate evidence.
  if (!a.isDirectory() || !b.isDirectory() || (a.mode & 0o077) || (b.mode & 0o077) || a.dev === b.dev) throw Error();
  const permissions = constants.R_OK | constants.W_OK | constants.X_OK;
  await Promise.all([access(data,permissions), access(backup,permissions)]);
}

export async function syncPreflight(env = process.env, files = fs) {
  // Match syncConfig's storage choice even for malformed, nonempty DATABASE_URL values.
  const postgres = Boolean(env.DATABASE_URL);
  const mode = postgres ? 'postgresql' : 'file';
  const unusedOptions = postgres ? fileOptions.filter(name => env[name]) : [];
  const gates = [];
  const check = async (name, fn) => {
    try { await fn(); gates.push({ name, ok: true }); }
    catch { gates.push({ name, ok: false }); } // never print configuration, credentials or paths
  };
  await check('explicit-trusted-ingress-cidrs', () => {
    if (!['1','true'].includes(env.TRUST_PROXY)) throw Error();
    createProxyResolver(true, env.TRUSTED_PROXY_CIDRS);
  });
  await check(postgres ? 'postgresql-https-sync' : 'single-process-https-sync', () => {
    const c = syncConfig(env);
    if (!c) throw Error();
    const u = new URL(c.origin);
    if (u.protocol !== 'https:' || u.origin !== c.origin || u.username || u.password) throw Error();
    if (!postgres && (env.WORKERS !== '1' || !env.SYNC_DATA_DIR)) throw Error();
  });
  await check('encryption-key-format', () => {
    if (!/^[a-f0-9]{64}$/i.test(env.SYNC_KEY || '')) throw Error();
  });
  await check('replay-storage-compatibility', () => {
    // Use the same allowlist and duplicate checks as createSyncAPI without starting a store.
    if (getMethods(env.REPLAY_METHODS).length && !postgres) throw Error();
  });
  const logsEnabled = !['0','false'].includes(env.LOG);
  if (postgres) {
    await check('postgresql-url-format', () => {
      // Syntax only. Never ask the driver to resolve hosts, open certificates or authenticate.
      const value = env.DATABASE_URL;
      if (typeof value !== 'string' || !/^postgres(?:ql)?:\/\//i.test(value) || /[\s#]/.test(value)) throw Error();
      decodeURI(value); // Reject broken escapes without printing URL parser errors.
      const u = new URL(value);
      if (!u.hostname && u.pathname.length <= 1 && !u.searchParams.get('host')) throw Error();
    });
    await check('postgresql-workers', () => {
      const n = env.WORKERS;
      if (n && n !== 'auto' && (!/^[1-9]\d*$/.test(n) || !Number.isSafeInteger(Number(n)))) throw Error();
    });
    await check('operator-logs', () => { if (!logsEnabled) throw Error(); });
  } else {
    await check('private-separate-volume', () => checkVolumes(env, files));
    await check('backup-schedule-and-operator-logs', () => {
      const c = syncConfig(env);
      if (!c?.backupDirectory || !Number.isSafeInteger(c.backupIntervalMs) || c.backupIntervalMs < 60000 ||
          c.backupIntervalMs > 2147483647 || !Number.isSafeInteger(c.backupKeep) || c.backupKeep < 1 || c.backupKeep > 90 ||
          !logsEnabled) throw Error();
    });
  }
  const configurationOk = gates.every(g => g.ok);
  // This release gate covers the single-file pilot only. Keep gate-only consumers fail-closed.
  if (postgres) gates.push({ name: 'file-preflight-applicable', ok: false });
  const status = !configurationOk ? 'configuration-rejected' :
    postgres ? 'postgresql-recovery-unverified' : 'file-preflight-passed';
  return { mode, status, ok: !postgres && configurationOk, configurationOk, gates, unusedOptions };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await syncPreflight();
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}
