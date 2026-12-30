import test from 'node:test';
import { run as reviewPoint } from '../scripts/review-recovery-point.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, chmod, copyFile, link, stat, symlink, truncate, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { MAX_SNAPSHOT_BYTES, SyncStore } from '../server/sync-store.mjs';
import { restoreSnapshot } from '../server/sync-restore.mjs';
import { authenticateInventory as authenticatePG, receiptDigest } from '../server/restore-inventory.mjs';
import { authenticateInventory } from '../server/file-restore-inventory.mjs';
import { maxReceipt } from '../server/recovery-evidence.mjs';
import { run } from '../scripts/file-restore-inventory.mjs';

const webRoot = fileURLToPath(new URL('../web', import.meta.url));
const script = fileURLToPath(new URL('../scripts/file-restore-inventory.mjs', import.meta.url));
const secret = () => randomBytes(32).toString('hex');
const env = { SYNC_KEY: secret(), RECOVERY_EVIDENCE_KEY: secret() };
const key = env.SYNC_KEY;
function original() {
  return {
    users: [
      { id: 'owner', username: 'private-owner', passwordHash: 'private-password', recovery: ['private-recovery'] },
      { id: 'editor', username: 'private-member', oidc: { issuer: 'private-issuer', subject: 'private-subject' } },
      { id: 'departed', username: 'private-closed' },
    ],
    teams: [{ id: 'private-team', members: [
      { userId: 'owner', role: 'owner' }, { userId: 'editor', role: 'editor' },
    ], invites: [{ hash: 'private-invite', expiresAt: 1 }] }],
    projects: [
      { id: 'private-copy', userId: 'owner', revision: 1, project: { name: 'private-personal' } },
      { id: 'private-copy', teamId: 'private-team', revision: 1, project: { name: 'private-shared' } },
      { id: 'gone', userId: 'departed', revision: 3, project: { name: 'private-deleted' } },
    ],
    brainvision: [{ id: 'private-plan', userId: 'owner', plan: { purpose: 'private-content' } }],
    audit: [{ id: 'private-event', userId: 'departed', action: 'private-action' }],
    sessions: [{ userId: 'owner', hash: 'private-session' }],
  };
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'cerebro-file-evidence-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'live'), file = join(source, 'workspace.enc'), receipt = join(root, 'point.inventory');
  const restore = async (snapshot, name) => {
    const destination = join(root, name);
    await restoreSnapshot({ snapshot, destination, key, webRoot });
    return join(destination, 'workspace.enc');
  };
  const change = async (fn, directory = source) => {
    const store = new SyncStore({ directory, key, webRoot });
    try { await store.transaction(fn); } finally { await store.close(); }
  };
  await change(s => Object.assign(s, original()));
  return { root, source, file, receipt, restore, change };
}

function cli(args, expected) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8', timeout: 60_000, env, maxBuffer: 16 * 1024,
  });
  // A stalled child has no exit status. Never print its argv or environment.
  if (result.error) assert.fail(`Recovery CLI could not finish (${result.error.code}).`);
  if (result.signal) assert.fail(`Recovery CLI terminated by ${result.signal}.`);
  assert.equal(result.status, expected);
  for (const text of [result.stdout, result.stderr]) {
    for (const term of ['private-', 'departed', key, env.RECOVERY_EVIDENCE_KEY, ...args.slice(1, 3)])
      assert(!text.includes(term));
  }
  if (expected === 1) {
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'File recovery check failed. Verify arguments, stopped pilot, keys and private files.\n');
    return;
  }
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}

test('file recovery CLI distinguishes an authentic stale backup from the approved deletion and role history', async t => {
  const { root, file, receipt, restore, change } = await fixture(t);
  const older = join(root, 'older.enc'), historical = join(root, 'older.inventory');
  await copyFile(file, older);
  const old = await run(['capture', older, historical], env);
  await change(state => {
    state.users.pop();
    state.users[0].passwordHash = 'private-renewed';
    state.users[0].recovery = [];
    state.teams[0].members[1].role = 'viewer';
    state.projects.pop();
    state.projects[1].revision++;
    state.projects[1].project.name = 'private-edited';
    state.projects.push({ id: 'new', userId: 'owner', revision: 1, project: { name: 'private-new' } });
    state.brainvision = [];
    state.audit = [{ id: 'private-new-event', userId: 'owner', action: 'private-activity' }];
  });
  const stale = await restore(older, 'stale'), fresh = await restore(file, 'fresh');
  const originals = await Promise.all([older, file, stale, fresh].map(f => readFile(f)));
  const captured = cli(['capture', file, receipt], 0);
  assert.equal(captured.schema, 'cerebro-file-restore-inventory-v1');
  assert.deepEqual(captured.counts, { users: 2, teams: 1, projects: 3, brainvision: 0, audit: 1 });
  assert.deepEqual(captured.exposure, { sessions: 1, invitations: 1 });
  assert.equal((await stat(receipt)).mode & 0o777, 0o600);
  const bytes = await readFile(receipt);
  assert.equal(captured.digest, receiptDigest(bytes));
  for (const value of ['private-', 'owner', 'editor', key, env.RECOVERY_EVIDENCE_KEY, root])
    assert(!bytes.includes(value));
  const check = (candidate, status) => cli(['check', candidate, receipt, captured.digest], status);
  const mismatch = check(stale, 2);
  assert.equal(mismatch.schema, 'cerebro-file-restore-comparison-v1');
  assert.equal(mismatch.matches, false);
  assert.equal(mismatch.differences, 9);
  assert.deepEqual(mismatch.groups, {
    users: { same: 1, changed: 1, missing: 0, extra: 1 },
    teams: { same: 0, changed: 1, missing: 0, extra: 0 },
    projects: { same: 1, changed: 1, missing: 1, extra: 1 },
    brainvision: { same: 0, changed: 0, missing: 0, extra: 1 },
    audit: { same: 0, changed: 0, missing: 1, extra: 1 },
  });
  assert.equal((await run(['check', stale, historical, old.digest], env)).matches, true);
  const match = check(fresh, 0);
  assert.equal(match.matches, true);
  assert.equal(match.groups.projects.same, 3);
  assert.deepEqual(match.restoredExposure, { sessions: 0, invitations: 0 });
  assert.deepEqual(match.sourceExclusions, captured.exposure);
  cli(['check', fresh, receipt, old.digest], 1);
  cli(['capture', file, receipt], 1);
  assert.deepEqual(await readFile(receipt), bytes);
  assert.deepEqual(await Promise.all([older, file, stale, fresh].map(f => readFile(f))), originals);
});

test('identical content still requires cleared grants, an independent file and preserved lookup order', async t => {
  const { root, file, receipt, restore, change } = await fixture(t);
  const point = await run(['capture', file, receipt], env);
  const compare = candidate => run(['check', candidate, receipt, point.digest], env);
  const candidate = await restore(file, 'candidate');
  const edit = fn => change(fn, join(root, 'candidate'));
  await edit(s => { s.sessions = [{ hash: 'private-expired', expiresAt: 0 }]; });
  let result = await compare(candidate);
  assert.deepEqual(result.restoredExposure, { sessions: 1, invitations: 0 });
  assert.equal(result.differences, 0);
  assert.equal(result.matches, false);
  await edit(s => { s.sessions = []; s.teams[0].invites = [{}]; });
  result = await compare(candidate);
  assert.equal(result.matches, false);
  assert.equal(result.restoredExposure.invitations, 1);
  await edit(s => { s.teams[0].invites = []; s.projects.reverse(); });
  result = await compare(candidate);
  assert.deepEqual(result.reordered, ['projects']);
  assert.equal(result.matches, false);
  assert.equal(result.differences, 0);
  await edit(s => { s.projects.reverse(); });
  assert.equal((await compare(candidate)).matches, true);
  const noGrants = join(root, 'nogrants.inventory');
  const later = await run(['capture', candidate, noGrants], env);
  const copy = join(root, 'copy.enc');
  await copyFile(candidate, copy);
  const self = await run(['check', copy, noGrants, later.digest], env);
  assert.equal(self.sameCiphertext, true);
  assert.equal(self.matches, false);
});

test('file evidence binds keys, source format, private permissions and independently retained digest', async t => {
  const { file, receipt, root, source, restore } = await fixture(t);
  const point = await run(['capture', file, receipt], env);
  const bytes = await readFile(receipt);
  const candidate = await restore(file, 'candidate');
  const verify = (keys = env) => run(['check', candidate, receipt, point.digest], keys);
  await assert.rejects(run(['check', file, receipt], env));
  await assert.rejects(run(['capture', file, receipt + '.2'], { ...env, RECOVERY_EVIDENCE_KEY: key.toUpperCase() }));
  await assert.rejects(verify({ ...env, RECOVERY_EVIDENCE_KEY: secret() }));
  await assert.rejects(verify({ ...env, SYNC_KEY: secret() }));
  await assert.rejects(verify({ ...env, WEB_ROOT: root }));
  assert.throws(() => authenticatePG(bytes, point.digest, env.RECOVERY_EVIDENCE_KEY));
  const draft = JSON.parse(bytes);
  draft.data.rows.teams = [];
  const tampered = Buffer.from(JSON.stringify(draft));
  assert.throws(() => authenticateInventory(tampered, receiptDigest(tampered), env.RECOVERY_EVIDENCE_KEY));
  const second = join(root, 'next.inventory');
  await run(['capture', file, second], env);
  assert.notEqual(JSON.parse(await readFile(second)).data.rows.users[0][0], draft.data.rows.users[0][0]);
  await symlink(file, join(root, 'snapshot.link'));
  await assert.rejects(run(['capture', join(root, 'snapshot.link'), second + '.2'], env));
  await chmod(candidate, 0o640);
  await assert.rejects(verify());
  await chmod(candidate, 0o600);
  await chmod(receipt, 0o640);
  await assert.rejects(verify());
  await chmod(receipt, 0o600);
  await link(receipt, join(root, 'hardlink'));
  await assert.rejects(verify());
  await rm(join(root, 'hardlink'));
  assert.equal((await verify()).matches, true);
  await writeFile(join(source, 'writer.lock'), '');
  await assert.rejects(run(['capture', file, receipt + '.3'], env), /Stop/);
  await truncate(candidate, MAX_SNAPSHOT_BYTES + 1);
  await assert.rejects(verify(), /size or type/);
  await truncate(receipt, maxReceipt + 1);
  await assert.rejects(verify(), /size or type/);
});

test('ambiguous records and unknown groups cannot qualify a restore, while pre-team v1 snapshots still work', async t => {
  const { file, receipt, change, restore } = await fixture(t);
  for (const mutate of [
    s => { s.users[2].username = s.users[0].username; },
    s => { s.users[2].oidc = s.users[1].oidc; },
    s => { s.teams[0].members[0].role = 'viewer'; },
    s => { s.projects[1].teamId = 'missing'; },
    s => { s.projects[1].revision = 0; },
    s => { s.projects[1].releaseId = 'pg-only'; },
    s => { s.projects.push(s.projects[0]); },
    s => { s.brainvision[0].userId = 'unknown'; },
    s => { s.audit.push(s.audit[0]); },
    s => { s.replays = []; },
  ]) {
    await change(s => { Object.assign(s, original()); mutate(s); });
    await assert.rejects(run(['capture', file, receipt], env), /^Error: (Invalid|Recovery)/);
  }
  await change(s => {
    delete s.replays; delete s.teams; delete s.brainvision;
    s.projects = [s.projects[0]];
  });
  const captured = await run(['capture', file, receipt], env);
  const candidate = await restore(file, 'pre-team');
  assert.equal((await run(['check', candidate, receipt, captured.digest], env)).matches, true);
});

test('offline second operator reads the approved file receipt without the snapshot or project key', async t => {
  const { root, file, receipt } = await fixture(t);
  const { digest, captured, counts, schema, exposure } = await run(['capture', file, receipt], env);
  const bytes = await readFile(receipt);
  await rm(file);
  const args = ['file', receipt, digest, captured];
  const onlyEvidence = { RECOVERY_EVIDENCE_KEY: env.RECOVERY_EVIDENCE_KEY };
  const review = await reviewPoint(args, onlyEvidence);
  assert.deepEqual(review, {
    schema: 'cerebro-recovery-point-review-v1', storage: 'file', inventorySchema: schema,
    captured, digest, counts, sourceExclusions: exposure, restoredStateChecked: false,
  });
  const command = fileURLToPath(new URL('../scripts/review-recovery-point.mjs', import.meta.url));
  const cli = params => spawnSync(process.execPath, [command, ...params],
    { encoding: 'utf8', env: onlyEvidence, timeout: 60_000, maxBuffer: 16384 });
  const success = cli(args);
  assert.equal(success.status, 0);
  assert.equal(success.stderr, '');
  assert.deepEqual(JSON.parse(success.stdout), review);
  const wrongTime = new Date(Date.parse(captured) - 1).toISOString();
  const refused = cli(['file', receipt, digest, wrongTime]);
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, '');
  assert.equal(refused.stderr, 'Recovery point unavailable. Check storage mode, private inventory, evidence key and independent record.\n');
  assert.deepEqual(await readFile(receipt), bytes);
  for (const changed of [args.slice(0,3), [...args, 'extra'], ['postgres', ...args.slice(1)],
    ['other', ...args.slice(1)], ['file', receipt, secret(), captured]])
    await assert.rejects(reviewPoint(changed, onlyEvidence));
  await assert.rejects(reviewPoint(args, { RECOVERY_EVIDENCE_KEY: secret() }));
  await assert.rejects(reviewPoint(args, { ...onlyEvidence, WEB_ROOT: root }));
  await assert.rejects(reviewPoint(args, {}));
  await chmod(receipt, 0o644);
  await assert.rejects(reviewPoint(args, onlyEvidence));
  await chmod(receipt, 0o600);
  const text = bytes.toString();
  for (const altered of [text.trim(), text.replace('{', '{"extra":0,'),
    text.replace('{"data":', '{"data":null,"data":'), text.replace('"rows":', '"rows":null,"rows":')]) {
    const replacement = Buffer.from(altered);
    await writeFile(receipt, replacement);
    await assert.rejects(reviewPoint(['file', receipt, receiptDigest(replacement), captured], onlyEvidence));
  }
});
