import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { createSyncAPI } from '../server/sync-api.mjs';
import { restoreSnapshot } from '../server/sync-restore.mjs';
import { SyncStore, decodeSnapshot } from '../server/sync-store.mjs';
import { newProject } from '../web/app/js/store.mjs';
import { projectForSync } from '../web/app/js/sync-project.mjs';

const webRoot = fileURLToPath(new URL('../web', import.meta.url));
const key = randomBytes(32).toString('hex');
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cerebro-invite-restore-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = path.join(root, 'live'), backupDirectory = path.join(root, 'backup');
  const store = new SyncStore({ directory, backupDirectory, key, webRoot });
  const destination = path.join(root, 'restored');
  return { root, store, options: { destination, key, webRoot, protectedDirectories: [directory, backupDirectory] } };
}

// Exercise the actual file-backed API without an HTTP listener. The same fixed clock applies
// on both sides of recovery, so no expired credential can explain the rejected requests.
function apiFor(store, registration) {
  const origin = 'https://rehearsal.invalid';
  const api = createSyncAPI({ origin, registration, key, store }, {
    webRoot, now: () => 1_900_000_000_000,
    limiterFactory: () => ({ take: () => ({ ok: true }), stop() {} }),
  });
  async function request(method, route, status, auth, data = {}) {
    const req = Readable.from([Buffer.from(JSON.stringify(data))]);
    req.method = method;
    req.headers = { host: new URL(origin).host, origin, 'content-type': 'application/json',
      ...(auth ? { cookie: auth.cookie, 'x-csrf-token': auth.csrf } : {}) };
    let response;
    await api.handle(req, {}, '/api/sync/' + route, '127.0.0.1', (_req, _res, code, body, headers) => {
      response = { code, body, headers };
    });
    assert.equal(response?.code, status);
    return response;
  }
  async function signIn(username) {
    const result = await request('POST', registration ? 'register' : 'login', registration ? 201 : 200, null,
      { username, password: 'Generated restore fixture only' });
    return { cookie: result.headers['Set-Cookie'].split(';')[0], csrf: result.body.csrf };
  }
  return { request, signIn, close: () => api.close() };
}

test('file recovery revokes every pending team invitation and session, then permits fresh access', async t => {
  const { store, options } = await fixture(t);
  const live = apiFor(store, true);
  let owner, visitor, snapshot, before, project, route;
  const stale = [];
  try {
    owner = await live.signIn('fixture-owner');
    visitor = await live.signIn('fixture-visitor');
    for (const role of ['owner', 'editor']) {
      const team = (await live.request('POST', 'teams', 201, owner, { name: 'Generated ' + role })).body;
      route = 'teams/' + team.id + '/invites';
      stale.push((await live.request('POST', route, 201, owner, { role })).body.code);
      project = { teamId: team.id, baseRevision: 0, project: projectForSync(newProject('Generated shared item')) };
    }
    await live.request('PUT', 'projects/shared', 200, owner, project);
    snapshot = await store.backupNow();
    before = await readFile(snapshot);
    // One invitation was cancelled *after* the selected backup. The other is still live.
    await live.request('DELETE', route, 200, owner);
    assert.deepEqual((await live.request('GET', 'teams', 200, owner)).body.teams.map(t => t.openInvites), [1, 0]);
  } finally { await live.close(); }

  const liveBefore = await readFile(store.file);
  const expected = decodeSnapshot(before, key);
  assert.ok(stale.every(Boolean) && expected.teams.every(t => t.invites.length === 1));
  assert.deepEqual(await restoreSnapshot({ ...options, snapshot }),
    { users: 2, projects: 1, revokedSessions: 2, revokedInvites: 2 });
  expected.sessions = [];
  for (const team of expected.teams) team.invites = [];
  const restored = new SyncStore({ directory: options.destination, key, webRoot });
  const clean = apiFor(restored, false);
  try {
    assert.ok(await restored.read(state => isDeepStrictEqual(state, expected)), 'only access grants should change');
    for (const auth of [owner, visitor]) await clean.request('GET', 'projects', 401, auth);
    const freshOwner = await clean.signIn('fixture-owner');
    const freshVisitor = await clean.signIn('fixture-visitor');
    assert.deepEqual((await clean.request('GET', 'teams', 200, freshOwner)).body.teams.map(t => t.openInvites), [0, 0]);
    for (const code of stale) await clean.request('POST', 'teams/join', 404, freshVisitor, { code });
    await clean.request('GET', 'projects/shared', 404, freshVisitor);
    const { code } = (await clean.request('POST', route, 201, freshOwner, { role: 'viewer' })).body;
    const joined = await clean.request('POST', 'teams/join', 200, freshVisitor, { code });
    assert.equal(joined.body.role, 'viewer');
    assert.equal((await clean.request('GET', 'projects/shared', 200, freshVisitor)).body.revision, 1);
    await clean.request('PUT', 'projects/shared', 403, freshVisitor, { ...project, baseRevision: 1 });
  } finally { await clean.close(); }
  assert.ok((await readFile(snapshot)).equals(before));
  assert.ok((await readFile(store.file)).equals(liveBefore));
});

test('file recovery rejects malformed access relationships before creating any destination', async t => {
  const { root, store, options } = await fixture(t);
  const owner = { userId: 'u', role: 'owner' };
  const team = { id: 't', members: [owner], invites: [] };
  const cases = [
    { users: [null] }, { users: [{ id: 'u' }, { id: 'u' }] },
    { teams: null }, { teams: {} }, { teams: [null] }, { teams: [team, team] },
    ...[{ id: '' }, { id: 'u' }, { invites: null }, { invites: {} }, { members: null },
      { members: [owner, null] }, { members: [owner, owner] }, { members: [{ ...owner, role: 'editor' }] },
      { members: [{ ...owner, userId: 'absent' }] }, { members: [owner, { userId: 'v', role: 'other' }] },
    ].map(change => ({ teams: [{ ...team, ...change }] })),
    ...[null, {}, { teamId: 'absent' }, { userId: 'absent' }, { teamId: 't', userId: 'u' }]
      .map(project => ({ projects: [project] })),
  ];
  try {
    for (const change of cases) {
      await store.transaction(s => Object.assign(s, { users: [{ id: 'u' }, { id: 'v' }], teams: [team], projects: [] }, change));
      const before = await readFile(store.file);
      await assert.rejects(restoreSnapshot({ ...options, snapshot: store.file }), /^Error: Invalid /);
      assert.ok(!(await readdir(root)).includes(path.basename(options.destination)));
      assert.ok((await readFile(store.file)).equals(before));
    }
  } finally { await store.close(); }
});

test('revocation counts include expired entries and preserve existing membership and per-owner projects', async t => {
  const { store, options } = await fixture(t);
  const members = [{ userId: 'u', role: 'owner' }, { userId: 'v', role: 'editor' }];
  const projects = [{ id: 'same', userId: 'u' }, { id: 'same', teamId: 't' }];
  try {
    await store.transaction(state => {
      state.users = members.map(m => ({ id: m.userId }));
      state.projects = projects;
      state.teams = [{ id: 't', members, invites: [{ role: 'editor', hash: 'unused', expiresAt: 1 }] }];
    });
  } finally { await store.close(); }
  assert.deepEqual(await restoreSnapshot({ ...options, snapshot: store.file }),
    { users: 2, projects: 2, revokedSessions: 0, revokedInvites: 1 });
  const restored = decodeSnapshot(await readFile(path.join(options.destination, 'workspace.enc')), key);
  assert.deepEqual(restored.teams, [{ id: 't', members, invites: [] }]);
  assert.deepEqual(restored.projects, projects);
});
