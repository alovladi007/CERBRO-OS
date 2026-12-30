// Shared, bounded receipt I/O for the two offline recovery commands.
import { promises as fs } from 'node:fs';
import { dirname, basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBounded } from '../server/recovery-files.mjs';
import { maxReceipt, validDigest } from '../server/recovery-evidence.mjs';

export async function privatePath(filename, webRoot, { snapshot = false } = {}) {
  // The launcher reads a private .cerebro-sync directory inside the checkout.
  // Inventories stay outside the checkout. Neither file may be web-served.
  const root = fileURLToPath(new URL(snapshot ? '../web' : '../', import.meta.url));
  const roots = [await fs.realpath(root)];
  if (webRoot) roots.push(await fs.realpath(webRoot));
  const full = resolve(filename);
  const parent = await fs.realpath(dirname(full));
  const stat = await fs.stat(parent);
  if (roots.some(root => parent === root || parent.startsWith(root.endsWith(sep) ? root : root + sep)) ||
      !stat.isDirectory() || (stat.mode & 0o077) || stat.uid !== process.getuid())
    throw Error('Unsafe evidence directory.');
  return join(parent, basename(full));
}

export async function runInventory(argv, config, { captureInventory, reconcileInventory }) {
  const [action, filename, digest] = argv;
  if (!filename || !(action === 'capture' && argv.length === 2 ||
      action === 'check' && argv.length === 3 && validDigest(digest)))
    throw Error('Usage error.');
  const path = await privatePath(filename, config.webRoot);
  if (action === 'capture') {
    const { bytes, ...result } = await captureInventory(config);
    const file = await fs.open(path, 'wx', 0o600);
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
    const parent = await fs.open(dirname(path), 'r');
    try { await parent.sync(); } finally { await parent.close(); }
    return result;
  }
  const bytes = await readBounded(path, 1, maxReceipt, true);
  return reconcileInventory(config, bytes, digest);
}

export async function main(run, failed) {
  process.umask(0o077);
  try {
    const result = await run(process.argv.slice(2), process.env);
    console.log(JSON.stringify(result, null, 2));
    if (result.matches === false) process.exitCode = 2;
  } catch {
    // Database or filesystem diagnostics can include connection details and identifiers.
    console.error(failed);
    process.exitCode = 1;
  }
}
