import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readPilot } from '../scripts/import-sync-to-postgres.mjs';
import { MAX_SNAPSHOT_BYTES, SyncStore } from '../server/sync-store.mjs';

test('pilot import rejects non-regular, oversized, linked and unauthenticated snapshots before connecting', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cerebro-pilot-input-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const key = 'c'.repeat(64), webRoot = new URL('../web', import.meta.url).pathname;
  const db = new SyncStore({ directory: root, key, webRoot });
  try { await db.transaction(state => state.users.push({ id: 'owner', username: 'synthetic' })); }
  finally { await db.close(); }
  const file = path.join(root, 'workspace.enc'), alias = path.join(root, 'linked');
  await symlink(file, alias);
  assert.equal((await readPilot(file, key)).users[0].id, 'owner');
  await assert.rejects(readPilot(alias, key));
  await assert.rejects(readPilot(root, key));
  await assert.rejects(readPilot(file, 'b'.repeat(64)), /authenticate/);
  await writeFile(file, Buffer.alloc(30));
  await assert.rejects(readPilot(file, key), /authenticate/);
  await truncate(file, MAX_SNAPSHOT_BYTES + 1);
  await assert.rejects(readPilot(file, key), /size or type/);
});
