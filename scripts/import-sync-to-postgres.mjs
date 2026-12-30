#!/usr/bin/env node
// Stop the pilot first. The authenticated snapshot remains untouched for rollback.
import { pathToFileURL } from 'node:url';
import { readPilot } from '../server/recovery-files.mjs';
import { PostgresStore } from '../server/sync-postgres.mjs';

export { readPilot };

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
