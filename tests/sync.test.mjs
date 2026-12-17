import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { createServer } from '../server/server.mjs';
import { syncConfig } from '../server/sync-api.mjs';
import { SyncStore } from '../server/sync-store.mjs';
import { newProject, store } from '../web/app/js/store.mjs';
import { projectForSync, projectFingerprint } from '../web/app/js/sync-project.mjs';
import { createSyncClient } from '../web/app/js/sync.mjs';

const webRoot = fileURLToPath(new URL('../web', import.meta.url)), origin = 'http://127.0.0.1:4700';
const key = 'a'.repeat(64), password = 'synthetic test password 5791';
// Raw HTTP allows exercising Host validation independently of the ephemeral test port.
function fetchWithHost(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { ...options, headers: { ...options.headers, ...(options.body ? { 'Content-Length': Buffer.byteLength(options.body) } : {}) } }, res => {
      const chunks = []; res.on('data', b => chunks.push(b)); res.on('error', reject);
      res.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v])) })));
    });
    req.on('error', reject); req.end(options.body);
  });
}
async function start(t, overrides = {}) {
  const directory = overrides.directory || await mkdtemp(path.join(tmpdir(), 'cerebro-sync-'));
  const server = createServer({ log: false, rateLimit: 0, sync: { directory, key, origin, registration: true, ...overrides.config }, syncNow: overrides.now });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await server.drain(); if (!overrides.keep) await rm(directory, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${server.address().port}/api/sync/`;
  const request = async (route, { method = 'GET', data, auth, headers = {} } = {}) => {
    const res = await fetchWithHost(url + route, { method, headers: { Host: new URL(origin).host, Origin: origin, 'Content-Type': 'application/json', ...(auth ? { Cookie: auth.cookie, 'X-CSRF-Token': auth.csrf } : {}), ...headers }, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) });
    return { status: res.status, body: await res.json(), headers: res.headers };
  };
  const register = async username => {
    const result = await request('register', { method: 'POST', data: { username, password } });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return { ...result.body, cookie: result.headers.get('set-cookie').split(';')[0] };
  };
  return { directory, server, request, register, url };
}
const payload = (name = 'Synthetic tau review') => projectForSync(newProject(name));

test('register, session, ownership isolation, conflict detection, export and logout work over HTTP', async t => {
  const s = await start(t), alice = await s.register('alice'), bob = await s.register('bob');
  assert.equal((await s.request('projects')).status, 401);
  assert.equal((await s.request('quota')).status, 401);
  const who = await s.request('session', { auth: alice });
  assert.equal(who.body.user.username, 'alice');
  assert.equal(who.headers.get('cache-control'), 'no-store');
  const data = { baseRevision: 0, project: payload() };
  const created = await s.request('projects/review', { method: 'PUT', auth: alice, data });
  assert.equal(created.status, 200); assert.equal(created.body.revision, 1);
  const quota = await s.request('quota', {auth:alice});
  assert.deepEqual(quota.body,{usedBytes:created.body.bytes,limitBytes:8*1024*1024,projectCount:1,projectLimit:100});
  assert.equal((await s.request('quota',{auth:bob})).body.usedBytes,0);
  assert.equal((await s.request('projects/review', { auth: bob })).status, 404);
  assert.deepEqual((await s.request('projects', { auth: bob })).body.projects, []);
  assert.equal((await s.request('projects/review', { method: 'DELETE', auth: bob, data: { baseRevision: 1 } })).status, 409);
  const writes = await Promise.all(['Device A', 'Device B'].map(name => s.request('projects/review', { method: 'PUT', auth: alice, data: { baseRevision: 1, project: payload(name) } })));
  assert.deepEqual(writes.map(r => r.status).sort(), [200, 409]);
  assert.equal((await s.request('projects/review', { auth: alice })).body.revision, 2);
  const exported = (await s.request('account/export', { auth: alice })).body;
  assert.equal(exported.projects.length, 1); assert.ok(exported.audit.some(a => a.action === 'project.saved'));
  assert.ok(!JSON.stringify(exported).includes('passwordHash')); assert.ok(!JSON.stringify(exported).includes(alice.csrf));
  assert.equal((await s.request('logout', { method: 'POST', auth: alice, data: {} })).status, 200);
  assert.equal((await s.request('projects', { auth: alice })).status, 401);
  assert.equal((await s.request('projects', { auth: bob })).status, 200);
});

test('origin, Host, CSRF, content-type and body limits reject unsafe requests', async t => {
  const s = await start(t), alice = await s.register('alice');
  const data = { baseRevision: 0, project: payload() };
  for (const headers of [{ Origin: 'https://untrusted.example' }, { Origin: '' }, { Host: 'untrusted.example' }, { 'X-CSRF-Token': 'wrong' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await s.request('projects/review', { method: 'PUT', auth: alice, data, headers })).status, 403);
  }
  assert.equal((await s.request('projects/review', { method: 'PUT', auth: alice, data, headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await s.request('projects/review', { method: 'PUT', auth: alice, data: { extra: 'x'.repeat(2 * 1024 * 1024 + 1024) } })).status, 413);
  assert.equal((await s.request('projects/review', { method: 'PUT', auth: alice, data: { ...data, project: { ...data.project, runs: [{ secret: true }] } } })).status, 400);
  assert.equal((await s.request('projects', { auth: alice })).body.projects.length, 0);
});

test('sessions expire, passwords are checked, and sign-in attempts are rate limited', async t => {
  let clock = Date.now(); const s = await start(t, { now: () => clock }), alice = await s.register('alice');
  const login = async pw => s.request('login', { method: 'POST', data: { username: 'alice', password: pw } });
  assert.equal((await login('incorrect long password')).status, 401);
  const good = await login(password); assert.equal(good.status, 200);
  assert.match(good.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.notEqual(good.headers.get('set-cookie').split(';')[0], alice.cookie);
  clock += 8 * 86400000;
  assert.equal((await s.request('projects', { auth: alice })).status, 401);
  for (let i = 0; i < 5; i++) await login('incorrect long password');
  const limited = await login(password); assert.equal(limited.status, 429); assert.ok(Number(limited.headers.get('retry-after')) > 0);
});

test('restart preserves encrypted project data; deletion revokes every session and preserves other accounts', async t => {
  const s = await start(t, { keep: true }), alice = await s.register('alice'), bob = await s.register('bob');
  await s.request('projects/review', { method: 'PUT', auth: alice, data: { baseRevision: 0, project: payload('Private synthetic research title') } });
  const bytes = await readFile(path.join(s.directory, 'workspace.enc'));
  assert.ok(!bytes.includes(Buffer.from('Private synthetic research title'))); assert.ok(!bytes.includes(Buffer.from(password)));
  await s.server.drain();
  const restarted = await start(t, { directory: s.directory });
  assert.equal((await restarted.request('projects/review', { auth: alice })).body.project.name, 'Private synthetic research title');
  assert.equal((await restarted.request('account', { method: 'DELETE', auth: alice, data: { confirmUsername: 'wrong' } })).status, 400);
  assert.equal((await restarted.request('account', { method: 'DELETE', auth: alice, data: { confirmUsername: 'alice' } })).status, 200);
  assert.equal((await restarted.request('projects', { auth: alice })).status, 401);
  assert.equal((await restarted.request('projects', { auth: bob })).status, 200);
  const again = await restarted.register('alice');
  assert.notEqual(again.user.id, alice.user.id); assert.deepEqual((await restarted.request('projects', { auth: again })).body.projects, []);
});

test('storage rejects a second writer and wrong keys, rolls back failed mutations, and detects tampering', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'cerebro-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const db = new SyncStore({ directory, key, webRoot });
  assert.throws(() => new SyncStore({ directory, key, webRoot }), /already locked/);
  await assert.rejects(db.transaction(state => { state.users.push({ id: 'failed' }); throw Error('reject'); }), /reject/);
  assert.equal(await db.read(s => s.users.length), 0);
  await db.transaction(state => state.users.push({ id: 'durable' })); await db.close();
  const original = await readFile(path.join(directory, 'workspace.enc'));
  assert.throws(() => new SyncStore({ directory, key: 'b'.repeat(64), webRoot }), /Cannot decrypt/);
  assert.deepEqual(await readFile(path.join(directory, 'workspace.enc')), original);
  original[original.length - 1] ^= 1; await writeFile(path.join(directory, 'workspace.enc'), original);
  assert.throws(() => new SyncStore({ directory, key, webRoot }), /Cannot decrypt/);
});

test('sync payload excludes runs, source credentials and upload data; fingerprints ignore local analyses', async () => {
  const project = newProject('Review'); project.runs.push({ inputs: ['synthetic sensitive data'] }); project.settings = { ncbiKey: 'secret' }; project.dataset = { rows: [1, 2] };
  const out = projectForSync(project); assert.ok(!('runs' in out)); assert.ok(!('settings' in out)); assert.ok(!('dataset' in out));
  const first = await projectFingerprint(project); project.updatedAt = 'changed by a local analysis';
  assert.equal(await projectFingerprint(project), first); project.notes = 'A new question'; assert.notEqual(await projectFingerprint(project), first);
  const evil = JSON.parse(JSON.stringify(out).replace('"notes":""', '"notes":{"__proto__":{"polluted":true}}'));
  assert.throws(() => projectForSync(evil), /Invalid/); assert.equal({}.polluted, undefined);
});

test('browser client publishes, downloads a separate copy, preserves unsent edits, and reports conflicts', async t => {
  const s = await start(t), auth = await s.register('alice');
  const ws = { state: { projects: [newProject('Review')] }, async save() { return true; }, async update(fn) { fn(this.state.projects[0], this.state); return true; } };
  let editWhileSaving = false;
  const fetchImpl = async (url, options) => {
    const res = await fetchWithHost(url, { ...options, headers: { ...options.headers, Host: new URL(origin).host, Origin: origin, Cookie: auth.cookie } });
    if (editWhileSaving && options.method === 'PUT') { ws.state.projects[0].notes = 'Edit made during upload'; editWhileSaving = false; }
    return res;
  };
  const client = createSyncClient({ workspace: ws, fetchImpl, baseURL: s.url }); await client.connect();
  const local = ws.state.projects[0]; const initial = await client.publish(local);
  assert.equal(await client.status(local), 'Synced · revision 1');
  const copy = await client.downloadCopy(initial.id);
  assert.equal(ws.state.projects.length, 2); assert.notEqual(copy.id, local.id); assert.deepEqual(copy.runs, []);
  copy.notes = 'Change on another device'; await client.publish(copy);
  local.notes = 'Keep this change'; await assert.rejects(client.publish(local), e => e.code === 'conflict'); assert.equal(local.notes, 'Keep this change');
  await client.publish(local, { asNew: true }); editWhileSaving = true; await client.publish(local);
  assert.equal(await client.status(local), 'Local changes to publish');
  await client.remove(initial.id, copy.sync.revision);
  await assert.rejects(client.publish(copy), e => e.code === 'conflict');
});

test('sync defaults off; HTTPS and single-writer settings fail closed; registration can be closed', async t => {
  assert.equal(syncConfig({}), null);
  assert.throws(() => syncConfig({ SYNC_ENABLED: '1', WORKERS: 'auto' }), /WORKERS=1/);
  const invalidCluster = spawnSync(process.execPath, [fileURLToPath(new URL('../server/server.mjs', import.meta.url))], { env: { ...process.env, SYNC_ENABLED: '1', WORKERS: 'auto' }, encoding: 'utf8', timeout: 3000 });
  assert.equal(invalidCluster.status, 1); assert.match(invalidCluster.stderr, /WORKERS=1/);
  const directory = await mkdtemp(path.join(tmpdir(), 'cerebro-config-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  assert.throws(() => createServer({ sync: { directory, key, origin: 'http://unsafe.example' } }), /HTTPS/);
  assert.throws(() => new SyncStore({ directory: webRoot, key, webRoot }), /outside/);
  const s = await start(t, { config: { registration: false, origin: 'https://127.0.0.1:4700' } });
  assert.equal((await s.request('register', { method: 'POST', headers: { Origin: 'https://127.0.0.1:4700' }, data: { username: 'alice', password } })).status, 403);
});

test('all callers of debounced local persistence resolve, including callers waiting before a subsequent save', async t => {
  const { createWorkspaceStore } = await import('../web/app/js/store.mjs');
  const descriptors = Object.fromEntries(['localStorage', 'navigator'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  let written = null;
  Object.defineProperty(globalThis, 'localStorage', {configurable:true, value:{getItem(k) { return k === 'cerebro-workspace-v2' ? written : null; }, setItem(k,v) { written=v; }}});
  Object.defineProperty(globalThis, 'navigator', {configurable:true, value:{locks:{request:async (name,fn)=>fn()}}});
  t.after(() => { for(const [k,d] of Object.entries(descriptors)) { if(d) Object.defineProperty(globalThis,k,d); else delete globalThis[k]; } });
  const ws = createWorkspaceStore(); await ws.load();
  const first = ws.save(); ws.project.notes = 'Latest edit'; const second = ws.save();
  assert.deepEqual(await Promise.all([first, second]), [true, true]); assert.equal(JSON.parse(written).projects[0].notes, 'Latest edit');
});

test('client refuses an upload on repeated local-storage failures and recognizes static hosting', async () => {
  const ws = { async save() { return false; } };
  let calls = 0;
  const client = createSyncClient({ workspace: ws, baseURL: 'https://research.example/api/sync/', fetchImpl: async () => { calls++; throw Error('Should not upload'); } });
  client.state.user = { id: 'alice' };
  const project = newProject();
  await assert.rejects(client.publish(project), /Local storage/);
  await assert.rejects(client.publish(project), /Local storage/);
  assert.equal(calls, 0); assert.equal(project.sync, undefined);
  const staticClient = createSyncClient({ baseURL: 'https://research.example/api/sync/', fetchImpl: async () => new Response('<html>Static page</html>', { headers: { 'Content-Type': 'text/html' } }) });
  await assert.rejects(staticClient.connect(), e => e.unavailable === true);
});

test('BrainVision plans are canonical, encrypted, owner-only and included in account lifecycle', async t => {
  const { inventory } = await import('../web/lib/brainvision.mjs');
  const { decodeSnapshot } = await import('../server/sync-store.mjs');
  const s = await start(t), alice = await s.register('alice'), bob = await s.register('bob');
  const data = { tasks: ['eyesclosed', 'eyesopen'], commit: inventory.commit };
  const save = (payload, auth = alice) => s.request('brainvision', { auth, method: 'POST', data: payload });
  assert.equal((await s.request('brainvision')).status, 401);
  assert.equal((await save(data, { ...alice, csrf: 'x' })).status, 403);
  for (const bad of [{ ...data, eeg: 'private' }, { ...data, commit: 'draft' }, { ...data, tasks: ['music','music'] }])
    assert.equal((await save(bad)).status, 400);
  const [a,b] = await Promise.all([save(data), save(data)]);
  assert.equal(a.status, 200);
  assert.deepEqual(a.body,b.body);
  assert.equal(a.body.plan.candidatePeople,33);
  assert.equal(a.body.userId, undefined);
  const route = 'brainvision/'+a.body.id;
  assert.deepEqual((await s.request('brainvision',{auth:bob})).body.plans, []);
  assert.equal((await s.request(route,{method:'DELETE',auth:bob})).status,404);
  assert.deepEqual((await s.request('account/export',{auth:alice})).body.brainvision,[a.body]);
  assert.equal((await s.request(route,{method:'DELETE',auth:alice})).status,200);
  for (const c of inventory.contrasts) await save({ ...data, tasks:c.tasks });
  const disk = () => readFile(path.join(s.directory,'workspace.enc'));
  assert.equal((await disk()).includes('eyesclosed'),false);
  assert.equal(decodeSnapshot(await disk(),key).brainvision.length,10);
  await save(data,bob);
  assert.equal((await s.request('account',{auth:alice,method:'DELETE',data:{confirmUsername:'alice'}})).status,200);
  assert.deepEqual(decodeSnapshot(await disk(),key).brainvision.map(p => p.userId),[bob.user.id]);
});
