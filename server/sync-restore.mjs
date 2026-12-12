// Offline recovery: authenticate the encrypted source, restore into a NEW directory,
// revoke all existing sessions, and never overwrite the source or a live workspace.
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { SyncStore, decodeSnapshot, MAX_SNAPSHOT_BYTES } from './sync-store.mjs';

const within = (a,b) => a === b || a.startsWith(b + path.sep);
export async function restoreSnapshot({ snapshot, destination, key, webRoot, protectedDirectories = [] }) {
  if (!snapshot || !destination) throw Error('Supply a snapshot file and a new destination directory.');
  const root = await fs.realpath(webRoot);
  const parent = await fs.realpath(path.dirname(path.resolve(destination)));
  const dir = path.join(parent, path.basename(path.resolve(destination)));
  const protectedRoots = await Promise.all(protectedDirectories.filter(Boolean).map(p => fs.realpath(p)));
  if (within(dir, root) || protectedRoots.some(p => within(dir,p) || within(p,dir)))
    throw Error('Restore destination overlaps a protected directory.');
  const handle = await fs.open(snapshot, constants.O_RDONLY | constants.O_NOFOLLOW);
  let state;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 29 || stat.size > MAX_SNAPSHOT_BYTES) throw Error('Invalid snapshot size or type.');
    state = decodeSnapshot(await handle.readFile(), key);
  } finally { await handle.close(); }
  // mkdir (not recursive) is deliberately exclusive. A pre-existing directory is refused,
  // even if empty, and concurrent invocations cannot both succeed.
  await fs.mkdir(dir, { mode: 0o700 });
  const db = new SyncStore({ directory: dir, key, webRoot: root });
  try {
    const revoked = state.sessions.length;
    await db.transaction(next => {
      Object.assign(next, state, { sessions: [] });
    });
    return { users: state.users.length, projects: state.projects.length, revokedSessions: revoked };
  } finally { await db.close(); }
}
