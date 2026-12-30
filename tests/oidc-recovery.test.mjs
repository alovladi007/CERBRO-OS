// Local generated accounts only. The issuer has no network transport. Never print credentials.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const cli = fileURLToPath(new URL('../scripts/restore-sync.mjs', import.meta.url));
const webRoot = fileURLToPath(new URL('../web', import.meta.url));
const origin = 'https://sync.example.test';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const secret = () => randomBytes(32).toString('hex');

// A normal authorization grant, consumed once in memory. Each service process gets a fresh key pair.
function generatedIssuer(now) {
  const issuer = 'https://identity.example.test', clientId = 'generated-client';
  const config = { issuer, clientId, clientSecret: secret(), label: 'Generated organisation' };
  const makeKey = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const counters = { exchanges: 0, keyReads: 0 };
  let pair = makeKey(), kid = 'one', pending;
  const json = x => Response.json(x);
  function grant(location, subject, preferredUsername) {
    const url = new URL(location), params = url.searchParams;
    assert.ok(url.origin === issuer && url.pathname === '/authorize');
    assert.ok(params.get('response_type') === 'code' && params.get('client_id') === clientId);
    assert.ok(params.get('code_challenge_method') === 'S256' && params.get('state') && params.get('nonce'));
    assert.ok(params.get('redirect_uri') === origin + '/api/sync/oidc/callback');
    pending = { code: secret(), subject, preferredUsername, params };
    return new URLSearchParams({ state: params.get('state'), code: pending.code });
  }
  async function fetchImpl(url, options) {
    assert.ok(url.origin === issuer && options.redirect === 'error');
    if (url.pathname === '/.well-known/openid-configuration') {
      return json({ issuer, authorization_endpoint: issuer+'/authorize',
        token_endpoint: issuer+'/token', jwks_uri: issuer+'/keys' });
    }
    if (url.pathname === '/keys') {
      counters.keyReads++;
      return json({ keys: [{ ...pair.publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'ES256' }] });
    }
    assert.ok(url.pathname === '/token' && options.method === 'POST' && pending);
    const form = new URLSearchParams(options.body), current = pending;
    pending = null;
    assert.ok(form.get('grant_type') === 'authorization_code' && form.get('code') === current.code);
    assert.ok(form.get('redirect_uri') === current.params.get('redirect_uri'));
    assert.ok(createHash('sha256').update(form.get('code_verifier')).digest('base64url') ===
      current.params.get('code_challenge'));
    const iat = Math.floor(now()/1000);
    const claims = { iss: issuer, aud: [clientId, 'generated-resource'], azp: clientId, sub: current.subject,
      preferred_username: current.preferredUsername, nonce: current.params.get('nonce'), iat, exp: iat + 300 };
    const body = encode({ alg: 'ES256', kid }) + '.' + encode(claims);
    const signature = sign('sha256', Buffer.from(body), { key: pair.privateKey, dsaEncoding: 'ieee-p1363' });
    counters.exchanges++;
    return json({ id_token: body + '.' + signature.toString('base64url') });
  }
  return { config, fetchImpl, grant, counters, rotate() { pair = makeKey(); kid = 'two'; } };
}

function client(port) {
  return async function request(route, status, auth, data, method = data ? 'POST' : 'GET') {
    const body = data ? JSON.stringify(data) : null;
    const headers = { Host: new URL(origin).host, Origin: origin };
    if (auth?.cookie) headers.Cookie = auth.cookie;
    if (auth?.csrf) headers['X-CSRF-Token'] = auth.csrf;
    if (body) headers['Content-Type'] = 'application/json';
    // Only this address is dialed. The HTTPS origin config exercises cookie attributes behind ingress.
    const response = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, headers, path: '/api/sync/' + route,
        agent: false, signal: AbortSignal.timeout(10_000) }, resolve);
      req.on('error', reject);
      req.end(body);
    });
    const chunks = [];
    for await (const bytes of response) chunks.push(bytes);
    assert.equal(response.statusCode, status);
    return { headers: response.headers, body: JSON.parse(Buffer.concat(chunks).toString() || 'null') };
  };
}

async function worker({ key, saved }) {
  const { createServer } = await import('../server/server.mjs');
  const { SyncStore } = await import('../server/sync-store.mjs');
  const { newProject } = await import('../web/app/js/store.mjs');
  const { projectForSync } = await import('../web/app/js/sync-project.mjs');
  // Advance a synthetic clock between grants, without waiting for a key rotation in real time.
  let clock = 1_900_000_000_000 + (saved ? 600_000 : 0);
  const now = () => clock, idp = generatedIssuer(now);
  const directory = path.resolve(saved ? 'restored' : 'source');
  const store = saved ? undefined : new SyncStore({ key, directory, webRoot, backupDirectory: path.resolve('backup') });
  const server = createServer({ webRoot, log: false, syncNow: now,
    sync: { key, origin, store, directory, registration: !saved, oidc: idp.config, fetchImpl: idp.fetchImpl } });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const request = client(server.address().port);
  async function login(subject, outcome = 'success') {
    clock += 65_000;
    const { headers } = await request('oidc/start', 303);
    const flow = headers['set-cookie'][0];
    assert.ok(/^__Host-cerebro-signin=.+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600; Secure$/.test(flow));
    const query = idp.grant(headers.location, subject, (saved ? 'renamed-' : 'initial-') + subject);
    const previous = idp.counters.exchanges;
    if (outcome === 'expired') clock += 601_000;
    const callback = await request('oidc/callback?' + query, 303, { cookie: flow.split(';')[0] });
    const sent = callback.headers['set-cookie'];
    assert.ok(sent.some(value => value.startsWith('__Host-cerebro-signin=;') && value.includes('Max-Age=0')));
    const session = sent.find(value => value.startsWith('__Host-cerebro-session='));
    if (outcome !== 'success') {
      assert.ok(callback.headers.location === '/app/#account/' + (outcome === 'closed' ? 'closed' : 'failed'));
      assert.ok(!session);
      assert.equal(idp.counters.exchanges - previous, outcome === 'expired' ? 0 : 1);
      return;
    }
    assert.ok(callback.headers.location === '/app/#account');
    assert.ok(/^__Host-cerebro-session=.+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=604800; Secure$/.test(session));
    const cookie = session.split(';')[0], info = (await request('session', 200, { cookie })).body;
    assert.ok(info.user?.signIn === 'organisation' && info.csrf);
    return { cookie, ...info };
  }
  try {
    assert.equal((await request('status', 200)).body.registration, !saved);
    if (saved) {
      // Both previously active sessions must be gone long before the normal seven-day expiry.
      for (const cookie of saved.cookies) assert.ok((await request('session', 200, { cookie })).body.user === null);
      await login('new-member', 'closed');
      await login('owner', 'expired');
    }
    const owner = await login('owner');
    idp.rotate();
    const viewer = await login('viewer');
    assert.equal(idp.counters.keyReads, 2);
    assert.ok(owner.user.id !== viewer.user.id);
    const read = async auth => (await request('projects/continuity', 200, auth)).body;
    if (!saved) {
      const team = (await request('teams', 201, owner, { name: 'Generated recovery team' })).body;
      const invite = (await request('teams/' + team.id + '/invites', 201, owner, { role: 'viewer' })).body;
      const joined = (await request('teams/join', 200, viewer, { code: invite.code })).body;
      assert.ok(joined.role === 'viewer' && joined.id === team.id);
      const put = async baseRevision => {
        const project = projectForSync(newProject('Generated revision ' + (baseRevision + 1)));
        const result = await request('projects/continuity', 200, owner, { baseRevision, teamId: team.id, project }, 'PUT');
        assert.equal(result.body.revision, baseRevision + 1);
      };
      await put(0);
      await put(1);
      const atBackup = await read(viewer);
      assert.ok(atBackup.revision === 2 && atBackup.teamId === team.id);
      const snapshot = await store.backupNow();
      await put(2); // One committed update deliberately outside the selected recovery point.
      const latest = await read(owner);
      assert.ok(latest.revision === 3 && latest.project.name !== atBackup.project.name);
      return { snapshot: path.basename(snapshot), cookies: [owner.cookie, viewer.cookie],
        people: [owner.user.id, viewer.user.id], team: team.id, project: digest(JSON.stringify(atBackup)) };
    }
    for (const [i, user] of [owner, viewer].entries()) {
      assert.ok(user.user.id === saved.people[i]);
      const teams = (await request('teams', 200, user)).body.teams;
      assert.ok(teams.length === 1 && teams[0].id === saved.team && teams[0].members.length === 2);
      assert.ok(teams[0].role === (i ? 'viewer' : 'owner'));
      const record = await read(user);
      assert.ok(record.revision === 2 && digest(JSON.stringify(record)) === saved.project);
      assert.ok((await request('logout', 200, user, {})).body.ok);
      assert.ok((await request('session', 200, user)).body.user === null);
    }
    return { authenticated: 2, revision: 2 };
  } finally {
    await server.drain();
  }
}

if (process.argv[2] === '--generated-oidc-worker') {
  // An inherited anonymous pipe carries the two generated cookies only between test processes.
  // Nothing sensitive is printed to stdout/stderr, including on assertion failures.
  try {
    assert.ok(/^cerebro-oidc-[a-z0-9]+$/i.test(path.basename(process.cwd())));
    assert.equal(statSync(process.cwd()).mode & 0o077, 0);
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const outcome = await worker(input);
    writeFileSync(3, JSON.stringify({ outcome, peakKiB: process.resourceUsage().maxRSS }));
  } catch (error) {
    const location = String(error.stack).match(/oidc-recovery\.test\.mjs:(\d+):/);
    writeFileSync(3, JSON.stringify({ failedAtLine: Number(location?.[1] || 0) }));
    process.exitCode = 1;
  }
} else {
  const { default: test } = await import('node:test');
  test('clean OIDC recovery restores the selected team revision and requires fresh sign-in', async t => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'cerebro-oidc-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const key = secret();
    const env = { HOME: cwd, TMPDIR: cwd, PATH: '/usr/bin:/bin' };
    const opts = { cwd, env, timeout: 45_000, killSignal: 'SIGKILL', maxBuffer: 65536, encoding: 'utf8' };
    const peaks = [];
    function launch(saved) {
      const result = spawnSync(process.execPath, [self, '--generated-oidc-worker'], {
        ...opts, input: JSON.stringify({ key, saved }), stdio: ['pipe', 'ignore', 'ignore', 'pipe'],
      });
      let value;
      try { value = JSON.parse(result.output?.[3] || '{}'); }
      catch { throw Error('Incomplete test worker response'); }
      assert.ok(result.status === 0, 'Rehearsal worker stopped near test line ' + (Number(value.failedAtLine) || 0));
      peaks.push(value.peakKiB);
      return value.outcome;
    }
    const start = performance.now();
    const saved = launch();
    const stopped = performance.now();
    assert.ok(path.basename(saved.snapshot) === saved.snapshot && saved.cookies.length === 2);
    const snapshot = path.join(cwd, 'backup', saved.snapshot);
    const live = path.join(cwd, 'source', 'workspace.enc');
    const before = [snapshot, live].map(file => digest(readFileSync(file)));
    assert.ok(before[0] !== before[1]);
    // Keep the selected recovery point and the later approved state separate.
    const { run } = await import('../scripts/file-restore-inventory.mjs');
    const keys = { SYNC_KEY: key, RECOVERY_EVIDENCE_KEY: secret() };
    const selected = path.join(cwd, 'selected.inventory'), current = path.join(cwd, 'current.inventory');
    const historical = await run(['capture', snapshot, selected], keys);
    const approved = await run(['capture', live, current], keys);
    const destination = path.join(cwd, 'restored');
    const restored = spawnSync(process.execPath, [cli, snapshot, destination], {
      ...opts, env: { ...env, SYNC_KEY: key, SYNC_DATA_DIR: path.dirname(live), SYNC_BACKUP_DIR: path.dirname(snapshot) },
    });
    assert.equal(restored.status, 0);
    assert.deepEqual(JSON.parse(restored.stdout), {
      status: 'isolated-restore-complete', users: 2, projects: 1, revokedSessions: 2, revokedInvites: 0,
    });
    assert.equal(statSync(destination).mode & 0o777, 0o700);
    const candidate = path.join(destination, 'workspace.enc');
    const point = await run(['check', candidate, selected, historical.digest], keys);
    const latest = await run(['check', candidate, current, approved.digest], keys);
    assert.equal(point.matches, true);
    assert.equal(latest.matches, false);
    assert.equal(latest.differences, 2);
    assert.equal(latest.groups.projects.changed, 1);
    assert.equal(latest.groups.audit.missing, 1);
    assert.equal(latest.groups.users.same, 2);
    assert.equal(latest.groups.teams.same, 1);
    const verified = performance.now();
    assert.deepEqual(launch(saved), { authenticated: 2, revision: 2 });
    const end = performance.now();
    assert.ok([snapshot, live].every((file, i) => digest(readFileSync(file)) === before[i]));
    t.diagnostic(JSON.stringify({ sourceMillis: Math.round(stopped-start), restoreMillis: Math.round(verified-stopped),
      restoredServiceMillis: Math.round(end-verified), sourcePeakKiB: peaks[0], restoredPeakKiB: peaks[1],
      postSnapshotRevisions: 1 }));
  });
}
