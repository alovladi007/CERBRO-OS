#!/usr/bin/env node
import { constants, promises as fs } from 'node:fs';
import { dirname, basename, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { captureInventory, maxReceipt, reconcileInventory } from '../server/restore-inventory.mjs';

async function receiptPath(filename) {
  const root = await fs.realpath(fileURLToPath(new URL('../', import.meta.url)));
  const full = resolve(filename);
  const parent = await fs.realpath(dirname(full));
  const stat = await fs.stat(parent);
  if (parent === root || parent.startsWith(root + sep) || !stat.isDirectory() ||
      (stat.mode & 0o077) || stat.uid !== process.getuid()) throw Error('Unsafe evidence directory.');
  return join(parent, basename(full));
}

export async function run(argv, env) {
  const [action, filename, digest] = argv;
  if (!filename || !(action === 'capture' && argv.length === 2 ||
      action === 'check' && argv.length === 3 && /^[a-f0-9]{64}$/.test(digest)))
    throw Error('Usage error.');
  const config = { databaseUrl: env.RECOVERY_DATABASE_URL, key: env.SYNC_KEY,
    evidenceKey: env.RECOVERY_EVIDENCE_KEY };
  const path = await receiptPath(filename);
  if (action === 'capture') {
    const { bytes, ...result } = await captureInventory(config);
    const file = await fs.open(path, 'wx', 0o600);
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
    const parent = await fs.open(dirname(path), 'r');
    try { await parent.sync(); } finally { await parent.close(); }
    return result;
  }
  const file = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let bytes;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid() ||
        (stat.mode & 0o077) || !stat.size || stat.size > maxReceipt) throw Error('Unsafe inventory file.');
    bytes = await file.readFile();
  } finally { await file.close(); }
  return reconcileInventory(config, bytes, digest);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  try {
    const result = await run(process.argv.slice(2), process.env);
    console.log(JSON.stringify(result, null, 2));
    if (result.matches === false) process.exitCode = 2;
  } catch {
    // Database or filesystem diagnostics can include connection details and identifiers.
    console.error('Recovery check failed. Verify arguments, isolated database, keys and private inventory.');
    process.exitCode = 1;
  }
}
