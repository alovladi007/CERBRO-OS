#!/usr/bin/env node
// Stop the pilot first. The authenticated snapshot remains untouched for rollback.
import { constants, promises as fs } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decodeSnapshot, MAX_SNAPSHOT_BYTES } from '../server/sync-store.mjs';
import { PostgresStore } from '../server/sync-postgres.mjs';

export async function readPilot(file, key) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 29 || stat.size > MAX_SNAPSHOT_BYTES) throw Error('Invalid snapshot size or type.');
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) throw Error('Short snapshot read.');
      offset += bytesRead;
    }
    if ((await handle.read(Buffer.alloc(1))).bytesRead) throw Error('Snapshot changed during read.');
    return decodeSnapshot(bytes, key);
  } finally { await handle.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { SYNC_KEY: key, DATABASE_URL: databaseUrl } = process.env, file = process.argv[2];
  if (!key || !databaseUrl || !file || process.argv.length !== 3) {
    console.error('Set SYNC_KEY and DATABASE_URL, and supply a single workspace.enc path.'); process.exit(2);
  }
  let store;
  try {
    const state = await readPilot(file, key);
    store = await PostgresStore.connect({ databaseUrl, key });
    const summary = await store.importState(state);
    console.log(JSON.stringify({ status: 'verified-import', ...summary }));
  } catch {
    // Do not print database errors, URLs, paths, usernames or project text to shared logs.
    console.error('Import failed. Check the snapshot, key and database access, then verify the target is empty before retrying.');
    process.exitCode = 1;
  } finally { await store?.close(); }
}
