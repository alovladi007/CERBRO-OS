// Offline recovery: authenticate the encrypted source, restore into a NEW directory,
// revoke all sessions and team invitations, and never overwrite the source or a live workspace.
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { SyncStore, decodeSnapshot, MAX_SNAPSHOT_BYTES } from './sync-store.mjs';

const within = (a,b) => a === b || a.startsWith(b + path.sep);
const roles = new Set(['owner', 'editor', 'viewer']);
const validId = id => typeof id === 'string' && id.trim().length > 0;

// Operate only on the freshly decoded copy. A pre-teams v1 workspace has no teams key.
// Reject ambiguous access relationships before creating even an empty destination.
function prepareRecovery(state) {
  const users = new Set(), teamIds = new Set();
  const teams = Object.hasOwn(state, 'teams') ? state.teams : [];
  if (!Array.isArray(teams) || Object.hasOwn(state, '__proto__')) throw Error('Invalid snapshot structure.');
  for (const user of state.users) {
    if (!validId(user?.id) || users.has(user.id)) throw Error('Invalid account ID in snapshot.');
    users.add(user.id);
  }
  let revokedInvites = 0;
  for (const team of teams) {
    if (!validId(team?.id) || users.has(team.id) || teamIds.has(team.id) || !Array.isArray(team.members))
      throw Error('Invalid team in snapshot.');
    teamIds.add(team.id);
    const members = new Set();
    for (const member of team.members) {
      if (!users.has(member?.userId) || members.has(member.userId) || !roles.has(member.role))
        throw Error('Invalid team membership in snapshot.');
      members.add(member.userId);
    }
    if (!team.members.some(m => m.role === 'owner')) throw Error('Invalid team ownership in snapshot.');
    if (!Array.isArray(team.invites)) throw Error('Invalid team invites in snapshot.');
    // Like sessions, discard every entry regardless of its age or contents.
    revokedInvites += team.invites.length;
    team.invites = [];
  }
  for (const project of state.projects) {
    if (!project || Object.hasOwn(project, 'teamId') === Object.hasOwn(project, 'userId') ||
        !(Object.hasOwn(project, 'teamId') ? teamIds.has(project.teamId) : users.has(project.userId)))
      throw Error('Invalid project owner in snapshot.');
  }
  const revokedSessions = state.sessions.length;
  state.sessions = [];
  return { users: users.size, projects: state.projects.length, revokedSessions, revokedInvites };
}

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
  const result = prepareRecovery(state);
  // mkdir (not recursive) is deliberately exclusive. A pre-existing directory is refused,
  // even if empty, and concurrent invocations cannot both succeed.
  await fs.mkdir(dir, { mode: 0o700 });
  const db = new SyncStore({ directory: dir, key, webRoot: root });
  try {
    await db.transaction(next => { Object.assign(next, state); });
    return result;
  } finally { await db.close(); }
}
