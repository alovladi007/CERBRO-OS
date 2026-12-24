#!/usr/bin/env node
// Copy accounts and projects from the single-file pilot into an empty PostgreSQL database.
// Stop the server first. The file is only read, so it stays as your fallback.
//   SYNC_KEY=… DATABASE_URL=… npm run sync:import -- /srv/cerebro-sync/workspace.enc
import { readFileSync } from 'node:fs';
import { decodeSnapshot } from '../server/sync-store.mjs';
import { PostgresStore } from '../server/sync-postgres.mjs';

const { SYNC_KEY: key, DATABASE_URL: databaseUrl } = process.env, file = process.argv[2];
if (!key || !databaseUrl || !file) { console.error('Set SYNC_KEY and DATABASE_URL, and give the path to workspace.enc.'); process.exit(2); }
let store;
try {
  const state = decodeSnapshot(readFileSync(file), key);
  store = await PostgresStore.connect({ databaseUrl, key });
  await store.importState(state);
  console.log(`Imported ${state.users.length} accounts and ${state.projects.length} projects. The original file was not changed.`);
} catch (e) { console.error(`Import failed, database unchanged: ${e.message}`); process.exitCode = 1; } finally { await store?.close(); }
