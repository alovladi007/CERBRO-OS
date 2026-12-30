// File-mode recovery is checked without opening a SyncStore, creating a writer
// lock or starting the service. Decode a private copy, then apply exactly the
// same revocations as the isolated restore command before comparing rows.
import { lstat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readBounded } from './recovery-files.mjs';
import { decodeSnapshot, MAX_SNAPSHOT_BYTES } from './sync-store.mjs';
import { maxRows, recoveryEvidence, requireCheck, receiptDigest } from './recovery-evidence.mjs';
import { prepareRecovery } from './sync-restore.mjs';

const kinds = ['users', 'teams', 'projects', 'brainvision', 'audit'];
const fields = new Set(['version', 'sessions', ...kinds]);
const validId = x => typeof x === 'string' && x.trim().length > 0;
const record = x => x && typeof x === 'object' && !Array.isArray(x);

async function requireStopped(file) {
  try { await lstat(join(dirname(file), 'writer.lock')); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw Error('Stop the file pilot before checking recovery.');
}

async function inventory({ snapshot, key }, add, commitCiphertext) {
  await requireStopped(snapshot);
  const bytes = await readBounded(snapshot, 29, MAX_SNAPSHOT_BYTES, true);
  const ciphertext = commitCiphertext(receiptDigest(bytes));
  const state = decodeSnapshot(bytes, key);
  await requireStopped(snapshot);
  requireCheck(Object.keys(state).every(k => fields.has(k)));
  let total = 0;
  for (const kind of kinds) {
    // Both groups are optional in pre-team, pre-planner workspaces.
    if (!Object.hasOwn(state, kind) && (kind === 'teams' || kind === 'brainvision')) state[kind] = [];
    requireCheck(Array.isArray(state[kind]) && (total += state[kind].length) <= maxRows);
  }
  const { revokedSessions, revokedInvites } = prepareRecovery(state);
  const exposure = { sessions: revokedSessions, invitations: revokedInvites };
  const users = new Set(state.users.map(u => u.id));
  const names = new Set(), identities = new Set(), rows = {};
  for (const kind of kinds) {
    const entries = new Map();
    for (const item of state[kind]) {
      requireCheck(record(item) && validId(item.id));
      let identity = item.id;
      if (kind === 'users') {
        requireCheck(validId(item.username) && !names.has(item.username));
        names.add(item.username);
        if (Object.hasOwn(item, 'oidc')) {
          requireCheck(validId(item.oidc?.issuer) && validId(item.oidc?.subject));
          const binding = JSON.stringify([item.oidc.issuer, item.oidc.subject]);
          requireCheck(!identities.has(binding));
          identities.add(binding);
        }
      } else if (kind === 'projects') {
        requireCheck(Number.isSafeInteger(item.revision) && item.revision > 0 &&
          record(item.project) && !Object.hasOwn(item, 'releaseId'));
        // The same ID may legitimately exist in personal and team storage.
        identity = [item.userId ?? item.teamId, item.id];
      } else if (kind === 'brainvision' || kind === 'audit') {
        requireCheck(users.has(item.userId));
      }
      add(kind, entries, identity, item);
    }
    rows[kind] = [...entries];
  }
  return { rows, exposure, ciphertext };
}

export const { captureInventory, authenticateInventory, reconcileInventory } = recoveryEvidence({
  schema: 'cerebro-file-restore-inventory-v1', comparison: 'cerebro-file-restore-comparison-v1',
  kinds, exclusions: ['sessions', 'invitations'], inventory, file: true
});
