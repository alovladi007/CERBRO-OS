import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createProxyResolver } from '../server/proxy.mjs';
import { syncConfig } from '../server/sync-api.mjs';

const within = (a,b) => a === b || a.startsWith(b + path.sep);
export async function syncPreflight(env = process.env) {
  const gates = [];
  const check = async (name, fn) => {
    try { await fn(); gates.push({ name, ok: true }); }
    catch { gates.push({ name, ok: false }); } // never print configuration, credentials or paths
  };
  await check('explicit-trusted-ingress-cidrs', () => {
    if (!['1','true'].includes(env.TRUST_PROXY)) throw Error();
    createProxyResolver(true, env.TRUSTED_PROXY_CIDRS);
  });
  await check('single-process-https-sync', () => {
    const c = syncConfig(env), u = new URL(c.origin);
    if (env.WORKERS !== '1' || u.protocol !== 'https:' || u.origin !== c.origin ||
        u.username || u.password || !env.SYNC_DATA_DIR) throw Error();
  });
  await check('encryption-key-format', () => {
    if (!/^[a-f0-9]{64}$/i.test(env.SYNC_KEY || '')) throw Error();
  });
  await check('private-separate-volume', async () => {
    if (!env.SYNC_DATA_DIR || !env.SYNC_BACKUP_DIR) throw Error();
    const [data, backup, web] = await Promise.all([env.SYNC_DATA_DIR, env.SYNC_BACKUP_DIR,
      env.WEB_ROOT || fileURLToPath(new URL('../web', import.meta.url))].map(p => realpath(p)));
    if (within(data,backup) || within(backup,data) || within(data,web) || within(backup,web)) throw Error();
    const [a,b] = await Promise.all([stat(data),stat(backup)]);
    // Conservative: different device IDs are necessary for this gate, not proof of durability.
    if (!a.isDirectory() || !b.isDirectory() || (a.mode & 0o077) || (b.mode & 0o077) || a.dev === b.dev) throw Error();
    await Promise.all([access(data,constants.R_OK | constants.W_OK | constants.X_OK),access(backup,constants.R_OK | constants.W_OK | constants.X_OK)]);
  });
  await check('backup-schedule-and-operator-logs', () => {
    const c = syncConfig(env);
    if (!c?.backupDirectory || !Number.isSafeInteger(c.backupIntervalMs) || c.backupIntervalMs < 60000 ||
        c.backupIntervalMs > 2147483647 || !Number.isSafeInteger(c.backupKeep) || c.backupKeep < 1 || c.backupKeep > 90 ||
        ['0','false'].includes(env.LOG)) throw Error();
  });
  return { ok: gates.every(g => g.ok), gates };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await syncPreflight();
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}
