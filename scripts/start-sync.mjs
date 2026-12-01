#!/usr/bin/env node
// Explicit local pilot launcher; the regular npm start remains stateless by default.
import { mkdirSync, existsSync, readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = path.resolve(process.env.SYNC_DATA_DIR || path.join(root, '.cerebro-sync'));
mkdirSync(directory, { recursive: true, mode: 0o700 });
const webRoot = realpathSync(process.env.WEB_ROOT || path.join(root, 'web'));
const actual = realpathSync(directory);
if (actual === webRoot || actual.startsWith(webRoot + path.sep)) throw Error('SYNC_DATA_DIR must be outside WEB_ROOT.');
const keyFile = path.join(directory, 'local.key');
let key = process.env.SYNC_KEY;
if (!key) {
  if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  key = readFileSync(keyFile, 'utf8').trim();
}
const port = process.env.PORT || '4700';
if (!['4700', '4701'].includes(port)) throw Error('Use PORT=4700 or PORT=4701 for the local sync pilot.');
console.log(`Cerebro sync pilot: http://127.0.0.1:${port}/app/#account`);
console.log('Registration is open locally. Back up the encrypted database and local.key together; keep both private.');
const child = spawn(process.execPath, [path.join(root, 'server/server.mjs')], {
  stdio: 'inherit', cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: port, WORKERS: '1', SYNC_ENABLED: '1', SYNC_REGISTRATION: '1', SYNC_DATA_DIR: directory, SYNC_KEY: key, SYNC_ORIGIN: `http://127.0.0.1:${port}` },
});
child.on('exit', code => process.exit(code || 0));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
