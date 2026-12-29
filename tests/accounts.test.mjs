// Accounts, recovery, teams and organisation sign-in, run against both storage back ends.
import { test, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { syncConfig } from '../server/sync-api.mjs';
import { decodeSnapshot } from '../server/sync-store.mjs';
import { PostgresStore } from '../server/sync-postgres.mjs';
import { createOIDC } from '../server/oidc.mjs';
import { projectForSync } from '../web/app/js/sync-project.mjs';
import { newProject } from '../web/app/js/store.mjs';
import { startPostgres, unavailable } from './postgres-fixture.mjs';

const origin = 'http://127.0.0.1:4700', key = 'b'.repeat(64), password = 'synthetic test password 5791', next = 'another synthetic password 22';
const webRoot = new URL('../web', import.meta.url).pathname;
const pg = unavailable ? null : startPostgres();
after(() => pg?.stop());
const project = (name = 'Synthetic review') => projectForSync(newProject(name));

function send(port, route, { method = 'GET', data, auth, headers = {} } = {}) {
  const body = data === undefined ? undefined : JSON.stringify(data);
  return new Promise((resolve, reject) => {
    const req = http.request({ port, host: '127.0.0.1', path: '/api/sync/' + route, method, headers: { Host: '127.0.0.1:4700', Origin: origin, 'Content-Type': 'application/json',
      ...(auth ? { Cookie: auth.cookie, 'X-CSRF-Token': auth.csrf } : {}), ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}), ...headers } }, res => {
      const chunks = []; res.on('data', b => chunks.push(b));
      res.on('end', () => { const text = Buffer.concat(chunks).toString(); resolve({ status: res.statusCode, headers: res.headers, body: text ? JSON.parse(text) : null }); });
    });
    req.on('error', reject); req.end(body);
  });
}
const signedIn = r => ({ ...r.body, cookie: r.headers['set-cookie'].find(c => /session=[a-f0-9]/.test(c)).split(';')[0] });

async function start(t, kind, config = {}, databaseUrl) {
  const directory = await mkdtemp(path.join(tmpdir(), 'cerebro-accounts-'));
  const store = kind === 'PostgreSQL' ? await PostgresStore.connect({ databaseUrl: databaseUrl ?? await pg.database(), key }) : undefined;
  let clock = Date.now();
  const server = createServer({ log: false, rateLimit: 0, syncNow: () => clock += 13000, // moves on so the sign-in limiter does not interfere
    sync: { directory, key, origin, registration: true, store, ...config } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { await server.drain(); await rm(directory, { recursive: true, force: true }); });
  const port = server.address().port, request = (route, options) => send(port, route, options);
  const register = async username => { const r = await request('register', { method: 'POST', data: { username, password } }); assert.equal(r.status, 201, JSON.stringify(r.body)); return signedIn(r); };
  const post = (route, auth, data = {}, method = 'POST') => request(route, { method, auth, data });
  return { request, register, post, port, store, now: () => clock };
}

for (const kind of ['File', 'PostgreSQL']) describe(`${kind} storage`, { skip: kind === 'PostgreSQL' && unavailable }, () => {
  test('a recovery code resets the password once and signs out every device', async t => {
    const s = await start(t, kind), alice = await s.register('alice'), [first, second] = alice.recoveryCodes;
    assert.equal(alice.recoveryCodes.length, 8); assert.match(first, /^([0-9A-Z]{5}-){3}[0-9A-Z]{5}$/);
    const recover = (username, code) => s.post('recover', null, { username, code, password: next });
    assert.equal((await recover('alice', 'AAAAA-AAAAA-AAAAA-AAAAA')).status, 401);
    assert.equal((await recover('nobody', first)).status, 401);
    const bob = await s.register('bob');
    assert.equal((await recover('bob', first)).status, 401);
    const done = await recover('alice', first.toLowerCase().replaceAll('-', ' '));
    assert.equal(done.status, 200); assert.equal(done.body.user.recoveryCodes, 7);
    assert.equal((await s.request('projects', { auth: alice })).status, 401);
    assert.equal((await s.request('projects', { auth: bob })).status, 200);
    assert.equal((await recover('alice', first)).status, 401);
    assert.equal((await s.post('login', null, { username: 'alice', password })).status, 401);
    assert.equal((await s.post('login', null, { username: 'alice', password: next })).status, 200);
    assert.equal((await recover('alice', second)).status, 200);
  });

  test('changing the password needs the current one and signs out other devices only', async t => {
    const s = await start(t, kind), here = await s.register('alice');
    const there = signedIn(await s.post('login', null, { username: 'alice', password }));
    assert.equal((await s.post('password', here, { password: next, newPassword: next })).status, 403);
    assert.equal((await s.post('password', here, { password, newPassword: 'short' })).status, 400);
    assert.equal((await s.post('password', here, { password, newPassword: next })).status, 200);
    assert.equal((await s.request('projects', { auth: here })).status, 200);
    assert.equal((await s.request('projects', { auth: there })).status, 401);
    const codes = await s.post('recovery-codes', here, { password: next });
    assert.equal(codes.body.recoveryCodes.length, 8);
    assert.equal((await s.post('recover', null, { username: 'alice', code: here.recoveryCodes[0], password })).status, 401);
    assert.equal((await s.post('recovery-codes', { ...here, csrf: 'x' }, { password: next })).status, 403);
  });

  test('teams share projects by role, and outsiders see nothing', async t => {
    const s = await start(t, kind);
    const [owner, editor, viewer, outsider] = [await s.register('owner'), await s.register('editor'), await s.register('viewer'), await s.register('outsider')];
    const team = (await s.post('teams', owner, { name: ' Tau lab ' })).body, at = 'teams/' + team.id;
    assert.equal(team.name, 'Tau lab'); assert.equal(team.role, 'owner');
    const join = async (person, role) => {
      const invite = await s.post(at + '/invites', owner, { role }); assert.equal(invite.status, 201);
      assert.equal((await s.post('teams/join', person, { code: invite.body.code })).body.role, role);
      assert.equal((await s.post('teams/join', outsider, { code: invite.body.code })).status, 404); // one use
    };
    await join(editor, 'editor'); await join(viewer, 'viewer');
    const put = (who, baseRevision, extra = {}) => s.post('projects/shared', who, { baseRevision, project: project(), ...extra }, 'PUT');
    assert.equal((await put(viewer, 0, { teamId: team.id })).status, 403);
    assert.equal((await put(outsider, 0, { teamId: team.id })).status, 404);
    assert.equal((await put(editor, 0, { teamId: team.id })).body.teamId, team.id);
    assert.equal((await put(owner, 1)).body.revision, 2);
    assert.equal((await put(editor, 1)).status, 409);
    assert.equal((await put(viewer, 2)).status, 403);
    assert.equal((await s.request('projects/shared', { auth: viewer })).body.revision, 2);
    assert.equal((await s.request('projects/shared', { auth: outsider })).status, 404);
    assert.deepEqual((await s.request('projects', { auth: outsider })).body.projects, []);
    assert.equal((await s.request('quota', { auth: editor })).body.projectCount, 0); // counts against the team
    // The same id in a personal account is a separate project.
    assert.equal((await put(outsider, 0)).body.revision, 1);
    assert.equal((await s.request('projects/shared', { auth: owner })).body.revision, 2);
    // Only owners manage people; a team always keeps an owner.
    assert.equal((await s.post(at + '/invites', editor, { role: 'owner' })).status, 403);
    assert.equal((await s.post(at + '/invites', outsider, { role: 'viewer' })).status, 404);
    assert.equal((await s.post(`${at}/members/${viewer.user.id}`, editor, { role: 'owner' }, 'PATCH')).status, 403);
    assert.equal((await s.post(`${at}/members/${viewer.user.id}`, editor, {}, 'DELETE')).status, 403);
    assert.equal((await s.post(`${at}/members/${owner.user.id}`, owner, {}, 'DELETE')).status, 409);
    assert.equal((await s.post('account', owner, { confirmUsername: 'owner' }, 'DELETE')).status, 409);
    assert.equal((await s.post(`${at}/members/${editor.user.id}`, owner, { role: 'owner' }, 'PATCH')).status, 200);
    // The team keeps its work after the person who published it leaves.
    assert.equal((await s.post('account', owner, { confirmUsername: 'owner' }, 'DELETE')).status, 200);
    assert.equal((await s.request('projects/shared', { auth: viewer })).body.revision, 2);
    assert.equal((await s.post(`${at}/members/${viewer.user.id}`, viewer, {}, 'DELETE')).status, 200);
    assert.equal((await s.request('projects/shared', { auth: viewer })).status, 404);
    assert.equal((await s.request('account/export', { auth: editor })).body.teams[0].name, 'Tau lab');
    assert.equal((await s.post(at, editor, { confirmName: 'wrong' }, 'DELETE')).status, 400);
    assert.equal((await s.post(at, editor, { confirmName: 'Tau lab' }, 'DELETE')).status, 200);
    assert.deepEqual((await s.request('projects', { auth: editor })).body.projects, []);
  });

  test('simultaneous saves cannot overwrite each other, and bursts of sign-ins wait their turn', async t => {
    const s = await start(t, kind), alice = await s.register('alice');
    const saves = await Promise.all(Array.from({ length: 8 }, (_, i) => s.post('projects/race', alice, { baseRevision: 0, project: project('Copy ' + i) }, 'PUT')));
    assert.deepEqual(saves.map(r => r.status).sort(), [200, ...Array(7).fill(409)]);
    const logins = await Promise.all(Array.from({ length: 5 }, () => s.post('login', null, { username: 'alice', password })));
    assert.deepEqual(logins.map(r => r.status), Array(5).fill(200));
    const names = await Promise.all(Array.from({ length: 4 }, () => s.post('register', null, { username: 'same-name', password })));
    assert.deepEqual(names.map(r => r.status).sort(), [201, 409, 409, 409]);
  });
});

test('PostgreSQL keeps project text encrypted, survives restarts, serves two instances and imports the pilot file', { skip: unavailable }, async t => {
  const url = await pg.database(), one = await start(t, 'PostgreSQL', {}, url), two = await start(t, 'PostgreSQL', {}, url);
  const alice = await one.register('alice');
  await one.post('projects/p', alice, { baseRevision: 0, project: project('Confidential title') }, 'PUT');
  assert.equal((await two.request('projects', { auth: alice })).body.projects[0].name, 'Confidential title');
  const [row] = await pg.query(url, 'SELECT body FROM cerebro_projects');
  assert.ok(!row.body.includes('Confidential') && !row.body.includes('schema'));
  await one.post('projects/q', alice, { baseRevision: 0, project: project('Second') }, 'PUT');
  await pg.query(url, "UPDATE cerebro_projects SET body = (SELECT body FROM cerebro_projects WHERE id = 'p') WHERE id = 'q'");
  assert.equal((await two.request('projects/q', { auth: alice })).status, 500); // moved ciphertext is rejected

  const directory = await mkdtemp(path.join(tmpdir(), 'cerebro-import-'));
  const file = await start(t, 'File', { directory });
  t.after(() => rm(directory, { recursive: true, force: true }));
  const bob = await file.register('bob');
  await file.post('projects/old', bob, { baseRevision: 0, project: project('From the pilot') }, 'PUT');
  const state = decodeSnapshot(readFileSync(path.join(directory, 'workspace.enc')), key);
  const target = await start(t, 'PostgreSQL'); await target.store.importState(state);
  assert.equal((await target.request('projects/old', { auth: bob })).status, 401);
  const fresh = signedIn(await target.post('login', null, { username: 'bob', password }));
  assert.equal((await target.request('projects/old', { auth: fresh })).body.project.name, 'From the pilot');
  await assert.rejects(target.store.importState(state), /already holds accounts/);
  await target.store.purgeExpiredSessions(Date.now() + 30 * 86400000);
  assert.equal((await target.request('projects', { auth: fresh })).status, 401);
});

test('configuration refuses unsafe combinations', () => {
  const env = { SYNC_ENABLED: '1', SYNC_KEY: key, SYNC_ORIGIN: origin };
  assert.throws(() => syncConfig({ ...env, WORKERS: '4' }), /WORKERS=1/);
  assert.equal(syncConfig({ ...env, WORKERS: '4', DATABASE_URL: 'postgresql://x' }).databaseUrl, 'postgresql://x');
  assert.throws(() => syncConfig({ ...env, OIDC_ISSUER: 'https://id.example.org' }), /OIDC_CLIENT_ID/);
  const make = issuer => createOIDC({ issuer, clientId: 'c', clientSecret: 's' }, { origin, key });
  assert.throws(() => make('http://id.example.org')); assert.throws(() => make('https://auth.openai.com'));
});

// A minimal identity provider with real signatures.
function provider() {
  const issuer = 'https://id.example.org', pair = generateKeyPairSync('rsa', { modulusLength: 2048 }), other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const state = { claims: {}, forge: false, challenge: null, nonce: null };
  const encode = v => Buffer.from(JSON.stringify(v)).toString('base64url');
  const json = v => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
  state.fetch = async (input, options = {}) => {
    const url = new URL(input);
    if (url.pathname === '/.well-known/openid-configuration') return json({ issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', jwks_uri: issuer + '/keys' });
    if (url.pathname === '/keys') return json({ keys: [{ ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig' }] });
    const form = new URLSearchParams(options.body);
    assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), state.challenge);
    const seconds = Math.floor(state.now() / 1000);
    const body = `${encode({ alg: 'RS256', kid: 'k1' })}.${encode({ iss: issuer, aud: 'cerebro', sub: 'person-1', exp: seconds + 300, iat: seconds, nonce: state.nonce, preferred_username: 'Dr.Ada@example.org', ...state.claims })}`;
    return json({ id_token: `${body}.${sign('sha256', Buffer.from(body), (state.forge ? other : pair).privateKey).toString('base64url')}` });
  };
  state.config = { oidc: { issuer, clientId: 'cerebro', clientSecret: 'secret', label: 'Example University' }, fetchImpl: state.fetch };
  return state;
}

for (const kind of ['File', 'PostgreSQL']) test(`organisation sign-in verifies the provider and creates one account (${kind})`, { skip: kind === 'PostgreSQL' && unavailable }, async t => {
  const idp = provider(), s = await start(t, kind, idp.config);
  idp.now = s.now;
  assert.equal((await s.request('status')).body.organisation, 'Example University');
  const flow = async (tamper = {}) => {
    const begin = await s.request('oidc/start'), to = new URL(begin.headers.location);
    assert.equal(begin.status, 303); assert.equal(to.origin, 'https://id.example.org');
    assert.match(begin.headers['set-cookie'][0], /HttpOnly; SameSite=Lax/);
    idp.challenge = to.searchParams.get('code_challenge'); idp.nonce = to.searchParams.get('nonce');
    return s.request(`oidc/callback?code=abc&state=${tamper.state ?? to.searchParams.get('state')}`, { headers: { 'Sec-Fetch-Site': 'cross-site', Cookie: tamper.cookie ?? begin.headers['set-cookie'][0].split(';')[0] } });
  };
  const refused = async (result, why) => { const r = await result; assert.equal(r.headers.location, '/app/#account/failed', why); assert.ok(!r.headers['set-cookie'].some(c => /session=[a-f0-9]/.test(c)), why); };
  const done = await flow(); assert.equal(done.headers.location, '/app/#account');
  const who = async r => (await s.request('session', { headers: { Cookie: r.headers['set-cookie'].find(c => c.includes('session=')).split(';')[0] } })).body;
  const first = await who(done); assert.match(first.user.username, /^dr\.ada-[0-9a-f]{8}$/); assert.equal(first.user.signIn, 'organisation');
  assert.equal((await who(await flow())).user.id, first.user.id);
  assert.equal((await s.post('login', null, { username: first.user.username, password })).status, 401);
  await refused(flow({ state: 'other' }), 'state'); await refused(flow({ cookie: '' }), 'cookie');
  idp.forge = true; await refused(flow(), 'signature'); idp.forge = false;
  for (const claims of [{ aud: 'another-app' }, { iss: 'https://evil.example' }, { exp: 1 }, { nonce: 'replayed' }, { sub: '' }]) { idp.claims = claims; await refused(flow(), JSON.stringify(claims)); }
});

test('PostgreSQL verifies the key at startup and before adopting an existing project database', { skip: unavailable }, async t => {
  const databaseUrl = await pg.database();
  const connect = key => PostgresStore.connect({ databaseUrl, key });
  const correct = await connect(key);
  t.after(() => correct.close());
  await assert.rejects(connect('7'.repeat(64)), /authenticate the PostgreSQL key check/);
  await correct.importState({ version: 1, users: [{ id: 'person', username: 'pilot' }], sessions: [], audit: [],
    projects: [{ id: 'initial', userId: 'person', project: { name: 'Synthetic study' } }] });
  await correct.close();
  // Simulate a database created by the pre-marker implementation.
  await pg.query(databaseUrl, 'DROP TABLE cerebro_key_check');
  await assert.rejects(connect('7'.repeat(64)), /Existing project authentication failed/);
  const upgraded = await connect(key);
  t.after(() => upgraded.close());
  assert.equal((await pg.query(databaseUrl, 'SELECT * FROM cerebro_key_check')).length, 1);
  await assert.rejects(connect('7'.repeat(64)), /authenticate the PostgreSQL key check/);
});

test('PostgreSQL rolls back incomplete imports and serializes competing migrations', { skip: unavailable }, async t => {
  const databaseUrl = await pg.database();
  const stores = await Promise.all([1, 2].map(() => PostgresStore.connect({ databaseUrl, key })));
  t.after(() => Promise.all(stores.map(store => store.close())));
  const state = { version: 1, users: [{ id: 'person', username: 'synthetic' }], sessions: [], audit: [],
    projects: [{ id: 'same', userId: 'person', project: { name: 'First' } }] };
  await assert.rejects(stores[0].importState({ ...state, projects: [{ ...state.projects[0], userId: 'missing' }] }), /Invalid project owner/);
  await assert.rejects(stores[0].importState({ ...state, teams: [{ id: 't', members: [{ userId: 'person', role: 'viewer' }], invites: [] }] }), /Invalid team membership/);
  await assert.rejects(stores[0].importState({ ...state, projects: [...state.projects, ...state.projects] }), /Import count mismatch/);
  assert.deepEqual(await pg.query(databaseUrl, 'SELECT id FROM cerebro_users'), []);
  assert.deepEqual(await pg.query(databaseUrl, 'SELECT id FROM cerebro_projects'), []);
  const attempts = await Promise.allSettled(stores.map(store => store.importState(state)));
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
  const failed = attempts.find(a => a.status === 'rejected').reason;
  assert.ok(failed.code === '55P03' || /already holds accounts/.test(failed.message));
  assert.deepEqual(await pg.query(databaseUrl, 'SELECT id FROM cerebro_projects'), [{ id: 'same' }]);
});

test('PostgreSQL CLI migrates a real encrypted pilot then two workers race and a fresh database restores the winner', { skip: unavailable }, async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'cerebro-restore-db-'));
  const file = await start(t, 'File', { directory });
  t.after(() => rm(directory, { recursive: true, force: true }));
  const user = await file.register('owner'), team = (await file.post('teams', user, { name: 'Restore team' })).body;
  const code = (await file.post('teams/' + team.id + '/invites', user, { role: 'editor' })).body.code;
  const projectTitle = 'Synthetic restore';
  assert.equal((await file.post('projects/same', user, { baseRevision: 0, project: project(projectTitle) }, 'PUT')).status, 200);
  assert.equal((await file.post('projects/same', user, { baseRevision: 0, teamId: team.id, project: project('Team copy') }, 'PUT')).status, 200);
  const snapshot = path.join(directory, 'workspace.enc'), before = readFileSync(snapshot);
  const databaseUrl = await pg.database(), target = await pg.database();
  const migrate = () => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/import-sync-to-postgres.mjs', import.meta.url)), snapshot],
    { encoding: 'utf8', env: { ...process.env, SYNC_KEY: key, DATABASE_URL: databaseUrl } });
  const result = migrate();
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.status, 'verified-import');
  assert.equal(summary.projects, 2);
  assert.equal(summary.revokedSessions, 1);
  assert.equal(summary.revokedInvites, 1);
  assert.deepEqual(readFileSync(snapshot), before);
  const retry = migrate();
  assert.equal(retry.status, 1);
  for (const secret of [databaseUrl, key, snapshot, projectTitle]) assert.ok(!retry.stderr.includes(secret));
  const [one, two] = await Promise.all([1, 2].map(() => start(t, 'PostgreSQL', {}, databaseUrl)));
  assert.equal((await one.request('projects', { auth: user })).status, 401);
  const current = signedIn(await one.post('login', null, { username: 'owner', password }));
  assert.equal((await one.post('teams/join', await one.register('visitor'), { code })).status, 404);
  const responses = await Promise.all([one, two].map((s, i) => s.post('projects/same', current, { baseRevision: 1, project: project('Winner ' + i) }, 'PUT')));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const name = 'Winner ' + responses.findIndex(r => r.status === 200);
  assert.equal((await one.request('projects/same', { auth: current })).body.name, name);
  assert.ok((await pg.query(databaseUrl, 'SELECT hash FROM cerebro_sessions')).length > 0);
  pg.dumpRestore(databaseUrl, target);
  const restored = await start(t, 'PostgreSQL', {}, target);
  assert.equal((await restored.request('projects', { auth: current })).status, 401);
  const fresh = signedIn(await restored.post('login', null, { username: 'owner', password }));
  const copies = (await restored.request('projects', { auth: fresh })).body.projects;
  assert.equal(copies.length, 2);
  assert.deepEqual(copies.map(p => p.name).sort(), ['Team copy', name]);
  assert.equal(copies.find(p => p.name === name).revision, 2);
  assert.equal((await restored.request('teams', { auth: fresh })).body.teams[0].role, 'owner');
});

test('PostgreSQL public replays isolate teams, fence stale workers and require a separate reviewer', { skip: unavailable }, async t => {
  const { claimReplay, finishReplay, renewReplay } = await import('../server/replay-queue.mjs');
  const { getMethods } = await import('../server/replay-methods.mjs');
  const { pollOne, workerConfig } = await import('../scripts/replay-worker.mjs');
  const databaseUrl = await pg.database(), replayMethods = 'chb-annotations';
  const s = await start(t,'PostgreSQL',{ databaseUrl, replayMethods },databaseUrl);
  const { pool } = s.store;
  const [owner, second, viewer, other] = await Promise.all(['owner','reviewer','viewer','other'].map(s.register));
  const teamId = (await s.post('teams',owner,{ name:'Independent reviews' })).body.id;
  for (const [user,role] of [[second,'editor'],[viewer,'viewer']]) {
    const invite = await s.post('teams/'+teamId+'/invites',owner,{role});
    assert.equal((await s.post('teams/join',user,{code:invite.body.code})).body.role,role);
  }
  const route = 'replays/'+teamId;
  const list = auth => s.request(route,{auth});
  const post = (who,action,data) => s.post(route+'/'+action,who,data);
  const put = (baseRevision,method='PUT') => s.post('projects/shared', owner,
    { teamId,baseRevision,project:project('Project record must stay encrypted') },method);
  assert.equal((await put(0)).status,200);
  const methods = getMethods(replayMethods), [method] = methods;
  const data = { method:method.kind, projectId:'shared', revision:1 };
  assert.equal((await s.request('status')).body.replays,true);
  assert.equal((await list()).status,401);
  assert.equal((await list(other)).status,404);
  assert.equal((await post(other,'request',data)).status,404);
  assert.equal((await post(viewer,'request',data)).status,403);
  assert.equal((await post(owner,'request',{...data,argv:['bad']})).status,400);
  assert.equal((await post(owner,'request',{...data,revision:2})).status,409);
  assert.equal((await post(owner,'request',{...data,method:'other'})).status,400);
  const [a,b] = await Promise.all([post(owner,'request',data),post(owner,'request',data)]);
  assert.equal(a.status,200,JSON.stringify(a.body));
  assert.equal(a.body.id,b.body.id);
  const { id } = a.body;
  assert.equal((await list(viewer)).body.jobs[0].canWrite,false);
  const claims = (await Promise.all([claimReplay(pool,methods),claimReplay(pool,methods)])).filter(Boolean);
  assert.equal(claims.length,1);
  const [lost] = claims;
  assert.equal(await renewReplay(pool,lost),true);
  const expire = () => pool.query("UPDATE cerebro_replays SET deadline=now()-interval '1 second' WHERE state='running'");
  await expire();
  assert.equal(await renewReplay(pool,lost),false);
  assert.equal(await finishReplay(pool,lost,method,{failure:'worker'}),false);
  const current = await claimReplay(pool,methods);
  assert.equal(current.attempts,2);
  assert.notEqual(current.lease,lost.lease);
  assert.equal(await finishReplay(pool,lost,method,{failure:'interrupted'}),false);
  assert.equal((await post(second,'cancel',{id})).body.state,'cancelled');
  assert.equal(await finishReplay(pool,current,method,{failure:'worker'}),false);
  assert.equal((await post(second,'remove',{id})).status,403);
  assert.equal((await post(owner,'remove',{id})).status,200);

  const submitted = (await post(owner,'request',data)).body;
  const receipt = { fingerprint:method.expected, cpuMillis:10, wallMillis:11, peakKiB:1234, python:'3.12.1' };
  if (process.env.CHB_ANNOTATIONS_DIR) {
    const config = workerConfig({REPLAY_PYTHON:process.env.REPLAY_PYTHON, REPLAY_METHODS:replayMethods,
      REPLAY_CHB_DIR:process.env.CHB_ANNOTATIONS_DIR});
    const result = await pollOne(pool,config);
    assert.equal(result.outcome,'verified',JSON.stringify(result));
    t.diagnostic('Verified published CHB-MIT counts using the isolated Python worker.');
  } else {
    const job = await claimReplay(pool,methods);
    await assert.rejects(finishReplay(pool,job,method,{...receipt,fingerprint:'0'.repeat(64)}),/Invalid/);
    assert.equal(await finishReplay(pool,job,method,receipt),true);
  }
  const job = (await list(viewer)).body.jobs[0];
  assert.equal(job.state,'verified');
  assert.equal(job.result.fingerprint,method.expected);
  for (const secret of ['Project record must stay encrypted',owner.user.id,'lease','requester'])
    assert.ok(!JSON.stringify(job).includes(secret));
  const review = {id:submitted.id,verdict:'accepted'};
  assert.equal((await post(owner,'review',review)).status,403);
  assert.equal((await post(viewer,'review',review)).status,403);
  assert.equal((await post(second,'review',review)).body.review.verdict,'accepted');
  assert.equal((await post(second,'review',review)).status,409);
  const again = (await post(owner,'request',data)).body;
  assert.equal(await finishReplay(pool,await claimReplay(pool,methods),method,receipt),true);
  assert.equal((await put(1)).status,200);
  assert.equal((await post(second,'review',{...review,id:again.id})).status,409);
  assert.ok((await list(viewer)).body.jobs.every(j => !j.current));
  assert.equal((await post(owner,'request',{...data,revision:2})).body.state,'queued');
  for (let i=0; i<3; i++) {
    assert.equal((await claimReplay(pool,methods)).attempts,i+1);
    await expire();
  }
  assert.equal(await claimReplay(pool,methods),null);
  assert.equal((await list(owner)).body.jobs[0].failure,'interrupted');
  const copy = await pg.database();
  pg.dumpRestore(databaseUrl,copy);
  const restored = await pg.query(copy,"SELECT state, verdict, result FROM cerebro_replays ORDER BY created");
  assert.equal(restored[0].verdict,'accepted');
  assert.equal(restored[0].result.fingerprint,method.expected);
  assert.equal(restored.length,3);
  assert.equal((await put(2,'DELETE')).status,200);
  assert.equal((await list(viewer)).body.jobs.length,0);
});

test('File sync has no team discussion storage or endpoints', async t=>{
  const s=await start(t,'File'), owner=await s.register('owner');
  const teamId=(await s.post('teams',owner,{name:'File pilot'})).body.id;
  assert.equal((await s.request('status')).body.comments,undefined);
  assert.equal((await s.request('status')).body.publications,undefined);
  assert.equal((await s.post('publications/'+teamId+'/p/publish',owner,{baseRevision:0,project:project(),reviewerId:'other'})).status,404);
  assert.equal((await s.request('publications/'+teamId+'/p',{auth:owner})).status,404);
  assert.equal((await s.request('account/export',{auth:owner})).body.publications,undefined);
  assert.equal((await s.request('comments/'+teamId+'/p',{auth:owner})).status,404);
  assert.equal((await s.request('account/export',{auth:owner})).body.comments,undefined);
});

test('PostgreSQL team discussions preserve exact publications, authorship, permissions and deletion boundaries',
  {skip:unavailable},async t=>{
  const databaseUrl=await pg.database(),s=await start(t,'PostgreSQL',{databaseUrl},databaseUrl);
  const owner=await s.register('owner'), editor=await s.register('editor'),
    viewer=await s.register('viewer'), other=await s.register('other');
  const teamId=(await s.post('teams',owner,{name:'Shared group'})).body.id;
  const publish=async(baseRevision,method='PUT')=>{
    const copy=project('Study '+(baseRevision+1));
    copy.protocols=[{id:'abc',title:'Analysis plan '+baseRevision,template:'generic',version:3,selection:'Hidden older selection'}];
    return s.post('projects/shared',owner,{teamId,baseRevision,project:copy},method);
  };
  for (const [person,role] of [[editor,'editor'],[viewer,'viewer']]) {
    const invite=await s.post('teams/'+teamId+'/invites',owner,{role});
    assert.equal((await s.post('teams/join',person,{code:invite.body.code})).body.role,role);
  }
  const route='comments/'+teamId+'/shared', list=auth=>s.request(route,{auth});
  const account=async auth=>(await s.request('account/export',{auth})).body;
  assert.equal((await s.request('status')).body.comments,true);
  assert.equal((await list()).status,401);
  assert.equal((await list(owner)).status,404);
  assert.equal((await publish(0)).status,200);
  assert.equal((await list(other)).status,404);
  const seen=(await list(editor)).body;
  assert.equal(seen.canWrite,true);
  assert.deepEqual(seen.targets,[{index:0,title:'Analysis plan 0',version:3}]);
  assert.deepEqual(seen.comments,[]);
  const stamp={revision:seen.project.revision,hash:seen.project.hash};
  const post=(who,action,data)=>s.post(route+'/'+action,who,{...stamp,...data});
  const first={parentId:null,protocolIndex:0,text:'<b>Team discussion only</b>'};
  assert.equal((await s.request(route+'/post',{auth:owner,method:'POST',data:{...stamp,...first},headers:{'X-CSRF-Token':'wrong'}})).status,403);
  assert.equal((await post(viewer,'post',first)).status,403);
  assert.equal((await post(other,'post',first)).status,404);
  for(const patch of [{text:' '},{text:'a'.repeat(2001)},{text:'a\x00b'},{text:[]},
    {author:owner.user.id},{protocolIndex:1},{protocolIndex:'0'},{protocol:{title:'ignored'}}])
    assert.equal((await post(owner,'post',{...first,...patch})).status,400);
  assert.equal((await post(owner,'post',{...first,hash:'0'.repeat(64)})).status,409);
  assert.equal((await post(owner,'post',{...first,revision:2})).status,409);
  assert.deepEqual((await post(owner,'post',first)).body,{ok:true});
  const viewerResult=(await list(viewer)).body, [root]=viewerResult.comments;
  assert.equal(viewerResult.canWrite,false);
  assert.equal(root.text,first.text);
  assert.equal(root.author,'owner');
  assert.equal(root.current,true);
  assert.deepEqual(root.protocol,{title:'Analysis plan 0',version:3});
  assert.equal(root.canDelete||root.canReply||root.canResolve||root.mine,false);
  const {id}=root;
  assert.equal((await post(editor,'resolve',{id})).status,403);
  assert.equal((await post(editor,'remove',{id})).status,403);
  const reply={parentId:id,protocolIndex:null,text:'Editor reply'};
  assert.equal((await post(editor,'post',{...reply,protocolIndex:0})).status,400);
  assert.equal((await post(editor,'post',reply)).status,200);
  const comments=(await list(editor)).body.comments;
  const child=comments.find(c=>c.parentId===id);
  assert.deepEqual(child.protocol,root.protocol);
  assert.equal(child.canDelete && child.mine,true);
  assert.equal(child.canResolve||child.canReply,false);
  assert.equal((await post(editor,'post',{...reply,parentId:child.id})).status,409);
  assert.equal((await post(owner,'resolve',{id:child.id})).status,409);
  const races=await Promise.all([post(owner,'resolve',{id}),post(owner,'resolve',{id})]);
  assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);
  assert.ok((await list(owner)).body.comments.find(c=>c.id===id).resolvedAt);
  assert.equal((await post(editor,'post',reply)).status,409);
  assert.equal((await post(owner,'reopen',{id})).status,200);
  const download=JSON.stringify((await s.request('projects/shared',{auth:viewer})).body);
  assert.ok(!download.includes(first.text) && !download.includes('Hidden older selection') && !download.includes(reply.text));
  const own=await account(editor);
  assert.deepEqual(own.comments.map(c=>c.text),[reply.text]);
  assert.ok(!JSON.stringify(own).includes(first.text));
  assert.ok(!JSON.stringify(own).includes('Analysis plan'));
  assert.ok(own.audit.some(e=>e.action==='comment.post' && e.projectId==='shared'));
  assert.ok(!JSON.stringify(own.audit).includes(reply.text));
  assert.deepEqual((await account(other)).comments,[]);
  const pool=s.store.pool;
  const {rows}=await pool.query('SELECT * FROM cerebro_comments');
  for(const r of rows) for(const v of [first.text,reply.text,root.protocol.title,stamp.hash])
    assert.ok(!r.body.includes(Buffer.from(v)));
  const raw=rows.find(r=>r.id===id);
  await pool.query('UPDATE cerebro_comments SET body=$1 WHERE id=$2',[rows.find(r=>r.id!==id).body,id]);
  assert.equal((await list(owner)).status,500);
  await pool.query('UPDATE cerebro_comments SET body=$1,author=$2 WHERE id=$3',[raw.body,editor.user.id,id]);
  assert.equal((await list(editor)).status,500);
  await pool.query('UPDATE cerebro_comments SET author=$1 WHERE id=$2',[owner.user.id,id]);
  assert.equal((await publish(1)).status,200);
  assert.equal((await post(editor,'post',first)).status,409);
  const latest=(await list(owner)).body;
  assert.ok(latest.comments.every(c=>!c.current && !c.canReply && !c.canResolve && c.canDelete));
  assert.deepEqual(latest.comments[0].protocol,root.protocol);
  Object.assign(stamp,{revision:latest.project.revision,hash:latest.project.hash});
  assert.equal((await post(owner,'resolve',{id})).status,409);
  assert.equal((await post(editor,'post',reply)).status,409);
  assert.equal((await post(owner,'remove',{id})).status,200);
  assert.equal((await list(editor)).body.comments[0].parentId,id);
  assert.equal((await post(owner,'post',{...first,protocolIndex:null})).status,200);
  assert.equal((await s.post('teams/'+teamId+'/members/'+editor.user.id,owner,{},'DELETE')).status,200);
  assert.equal((await list(editor)).status,404);
  assert.equal((await post(editor,'remove',{id:child.id})).status,404);
  assert.equal((await list(owner)).body.comments.find(c=>c.id===child.id).author,'Former member');
  assert.deepEqual((await account(editor)).comments.map(c=>c.text),[reply.text]);
  assert.equal((await s.post('account',editor,{confirmUsername:'editor'},'DELETE')).status,200);
  assert.deepEqual((await list(owner)).body.comments.map(c=>c.text),[first.text]);
  assert.equal((await publish(2,'DELETE')).status,200);
  assert.equal((await pool.query('SELECT id FROM cerebro_comments')).rowCount,0);
});

test('PostgreSQL team publication review binds a designated actor and one exact revision through account changes',
  {skip:unavailable}, async t => {
  const databaseUrl = await pg.database(), s = await start(t,'PostgreSQL',{databaseUrl},databaseUrl);
  const owner = await s.register('owner'), reviewer = await s.register('reviewer');
  const viewer = await s.register('viewer'), outsider = await s.register('outsider');
  const teamId = (await s.post('teams',owner,{name:'Decision group'})).body.id;
  const other = (await s.post('teams',owner,{name:'Other group'})).body.id;
  const team = 'teams/'+teamId;
  async function join(who,role) {
    const invite = await s.post(team+'/invites',owner,{role});
    assert.equal((await s.post('teams/join',who,{code:invite.body.code})).status,200);
  }
  await join(reviewer,'editor');
  await join(viewer,'viewer');
  const path = 'publications/'+teamId+'/same';
  const get = (route,auth=owner) => s.request(route,{auth});
  const list = auth => get(path,auth);
  const doc = project('Exact team document');
  doc.notes = 'private-generated-note';
  const request = (baseRevision,reviewerId=reviewer.user.id) => ({baseRevision,reviewerId,project:doc});
  const publish = (baseRevision,who=owner,reviewerId) => s.post(path+'/publish',who,request(baseRevision,reviewerId));
  const stamp = r => ({revision:r.revision,projectHash:r.projectHash});
  const decide = (r,who,verdict='accepted') => s.post(path+'/'+r.releaseId+'/decide',who,{...stamp(r),verdict});
  const remove = (r,who) => s.post(path+'/'+r.releaseId+'/remove',who,stamp(r));
  assert.equal((await get('status')).body.publications,true);
  assert.equal((await s.request(path)).status,401);
  assert.equal((await publish(0,viewer)).status,403);
  assert.equal((await publish(0,outsider)).status,404);
  for (const bad of [owner,viewer,outsider]) assert.equal((await publish(0,owner,bad.user.id)).status,403);
  for (const extra of [{reviewer:'forged'},{project:{...doc,runs:[]}},{project:{...doc,protocols:[{id:'x',title:'T',history:[]}]}}])
    assert.equal((await s.post(path+'/publish',owner,{...request(0),...extra})).status,400);
  assert.equal((await list(owner)).status,404);

  // Exercise the deferred FK for a new team document and disambiguate personal + two teams.
  assert.equal((await s.post('projects/same',owner,{project:project('Personal'),baseRevision:0},'PUT')).status,200);
  assert.equal((await s.post('projects/same',owner,{teamId:other,project:project('Other team'),baseRevision:0},'PUT')).status,200);
  const first = await publish(0);
  assert.equal(first.status,200);
  const one = first.body;
  const scoped = 'projects/same?teamId='+teamId;
  assert.equal((await get('projects/same')).body.name,'Personal');
  assert.equal((await get('projects/same?teamId='+other)).body.name,'Other team');
  assert.equal((await get('projects/same?teamId='+other,reviewer)).status,404);
  assert.equal((await get(scoped+'&teamId='+other)).status,400);
  assert.equal((await get('projects/same?teamId=')).status,400);
  assert.deepEqual((await get(scoped)).body.project,doc);
  assert.equal((await list(outsider)).status,404);
  assert.equal((await get('publications/'+other+'/same/'+one.releaseId)).status,404);
  const detail = (await get(path+'/'+one.releaseId,reviewer)).body;
  assert.deepEqual(detail.project,doc);
  assert.equal(detail.release.reviewer,'reviewer');
  assert.equal(detail.release.canDecide,true);
  assert.equal((await list(viewer)).body.releases[0].canDecide,false);
  assert.equal((await publish(0)).status,409);
  assert.equal((await decide(one,owner)).status,403);
  assert.equal((await decide(one,viewer)).status,403);
  assert.equal((await decide(one,outsider)).status,404);
  assert.equal((await decide({...one,projectHash:'0'.repeat(64)},reviewer)).status,409);
  assert.equal((await decide(one,{...reviewer,csrf:'wrong'})).status,403);
  const race = await Promise.all([decide(one,reviewer),decide(one,reviewer,'changes-requested')]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  const verdict = race.find(r=>r.status===200).body.release.decision.verdict;
  assert.equal((await decide(one,reviewer)).status,409);
  const mine = (await get('account/export',reviewer)).body;
  assert.equal(mine.publications.length,1);
  assert.equal(mine.publications[0].decision.verdict,verdict);
  assert.ok(!JSON.stringify(mine.publications).includes(doc.notes));
  const logs = mine.audit.filter(item=>item.action==='publication.decided');
  assert.equal(logs.length,1);
  assert.deepEqual([logs[0].teamId,logs[0].projectId,logs[0].releaseId,logs[0].revision,logs[0].projectHash,logs[0].verdict],
    [teamId,'same',one.releaseId,1,one.projectHash,verdict]);

  const two = (await publish(1)).body;
  assert.equal(two.projectHash,one.projectHash);
  assert.notEqual(two.releaseId,one.releaseId);
  const history = (await list(owner)).body.releases;
  assert.equal(history[0].decision,null);
  assert.equal(history[1].current,false);
  assert.equal(history[1].decision.verdict,verdict);
  assert.equal((await s.post('projects/same',owner,{teamId,baseRevision:2,project:project('Replacement')},'PUT')).status,200);
  assert.equal((await decide(two,reviewer)).status,409);
  assert.deepEqual((await get(path+'/'+one.releaseId)).body.project,doc);
  const three = (await publish(3)).body;
  const member = team+'/members/'+reviewer.user.id;
  assert.equal((await s.post(member,owner,{role:'viewer'},'PATCH')).status,200);
  assert.equal((await s.post(member,owner,{role:'editor'},'PATCH')).status,200);
  assert.equal((await decide(three,reviewer)).status,409);
  const four = (await publish(4)).body;
  assert.equal((await s.post(member,owner,{},'DELETE')).status,200);
  assert.equal((await list(reviewer)).status,404);
  assert.equal((await list(owner)).body.releases[0].reviewer,'Former member');
  await join(reviewer,'editor');
  assert.equal((await decide(four,reviewer)).status,409);
  const five = (await publish(5)).body;
  assert.equal((await decide(five,reviewer)).status,200);
  assert.equal((await remove(five,reviewer)).status,403);
  assert.equal((await s.post('account',reviewer,{confirmUsername:'reviewer'},'DELETE')).status,200);
  const deleted = (await list(owner)).body.releases[0];
  assert.equal(deleted.reviewer,'Deleted account');
  assert.equal(deleted.retired,true);
  assert.equal(deleted.decision.verdict,'accepted');
  const db = s.store.pool;
  const {rows} = await db.query('SELECT * FROM cerebro_publications ORDER BY revision');
  assert.equal(rows.length,5);
  assert.ok(rows.every(r => !r.snapshot.includes(doc.notes) && !r.reviewer));
  const change = snapshot => db.query('UPDATE cerebro_publications SET snapshot=$1 WHERE id=$2',[snapshot,five.releaseId]);
  await change(rows[0].snapshot);
  assert.equal((await list(owner)).status,500);
  await change(rows.at(-1).snapshot);
  assert.equal((await remove(five,owner)).status,200);
  assert.equal((await get(path+'/'+five.releaseId)).status,404);
  assert.equal((await get(scoped)).body.revision,6);
  assert.equal((await s.post('projects/same',owner,{teamId,baseRevision:6},'DELETE')).status,200);
  assert.equal((await db.query('SELECT id FROM cerebro_publications')).rowCount,0);
  assert.equal((await get('projects/same')).body.name,'Personal');
  assert.equal((await get('projects/same?teamId='+other)).body.name,'Other team');
  assert.equal((await get(scoped)).status,404);
  await join(outsider,'editor');
  assert.equal((await publish(0,outsider,owner.user.id)).status,200);
  assert.equal((await decide(one,owner)).status,404);
  assert.equal((await s.post('account',outsider,{confirmUsername:'outsider'},'DELETE')).status,200);
  assert.equal((await list(owner)).body.releases[0].publisher,'Deleted account');
  assert.equal((await s.post(team,owner,{confirmName:'Decision group'},'DELETE')).status,200);
  assert.equal((await db.query('SELECT id FROM cerebro_publications')).rowCount,0);
});
