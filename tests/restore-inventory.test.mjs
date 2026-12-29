import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, chmod, stat, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { openRecoveryReader, PostgresStore } from '../server/sync-postgres.mjs';
import { captureInventory, authenticateInventory, reconcileInventory, receiptDigest } from '../server/restore-inventory.mjs';
import { run } from '../scripts/restore-inventory.mjs';
import { startPostgres, unavailable } from './postgres-fixture.mjs';

const secret = () => randomBytes(32).toString('hex');
const key = secret(), evidenceKey = secret();
const config = databaseUrl => ({ key, evidenceKey, databaseUrl });
const env = url => ({ SYNC_KEY: key, RECOVERY_EVIDENCE_KEY: evidenceKey, RECOVERY_DATABASE_URL: url });

test('recovery requires a separate evidence key and an externally anchored inventory before connecting', async () => {
  const bytes = Buffer.from('{}');
  await assert.rejects(captureInventory({ key, evidenceKey: key, databaseUrl: 'absent' }), /evidence/);
  await assert.rejects(reconcileInventory(config('absent'), bytes, secret()), /evidence/);
  assert.throws(() => authenticateInventory(bytes, receiptDigest(bytes), evidenceKey), /evidence/);
  await assert.rejects(run(['check', 'snapshot'], {}), /Usage/);
  await assert.rejects(run(['capture', './snapshot'], {}), /Unsafe/);
  const result = spawnSync(process.execPath, ['scripts/restore-inventory.mjs','check','no-such-file',secret()],
    { encoding: 'utf8', env: env('deliberately-private') });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, 'Recovery check failed. Verify arguments, isolated database, keys and private inventory.\n');
});

function initial() {
  return {
    users: [
      { id:'owner-id', username:'private-owner', passwordHash:'old-secret-material', recovery:['one-use-token'] },
      { id:'member-id', username:'private-institution', oidc:{ issuer:'https://example.invalid', subject:'private-subject' } },
      { id:'closed-id', username:'closed-account' }
    ],
    teams: [{ id:'private-team', members:[
      { userId:'owner-id', role:'owner' }, { userId:'member-id', role:'editor' }
    ], invites:[] }],
    sessions:[],
    projects:[
      { teamId:'private-team', id:'shared-copy', revision:1, project:{ label:'private-research-content' } },
      { userId:'closed-id', id:'removed-copy', revision:2, project:{ label:'private-removed-content' } }
    ],
    brainvision: [{ id:'private-plan', userId:'owner-id', scope:'private-source' }],
    audit:[{ id:'private-event', userId:'closed-id', at:'2026-12-01T00:00:00.000Z', action:'account.created' }]
  };
}

test('disposable PostgreSQL restores detect stale identities, grants, content, reviews and deletion history', { skip:unavailable }, async t => {
  const dir = await mkdtemp(join(tmpdir(),'cerebro-inventory-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const cluster = startPostgres();
  t.after(() => cluster.stop());
  const source = await cluster.database(), stale = await cluster.database(), fresh = await cluster.database();
  const db = await PostgresStore.connect({databaseUrl:source,key});
  t.after(() => db.close());
  await db.importState(initial());
  await cluster.query(source, `INSERT INTO cerebro_replays
    (id,team_id,project_id,revision,project_hash,requester,method,pin,spec,state,result,reviewer,verdict,reviewed)
    VALUES ('00000000-0000-4000-8000-000000000123','private-team','shared-copy',1,'private-content-hash',
      'owner-id','public-test','private-method-hash','{}','verified','{}','member-id','accepted',clock_timestamp())`);
  await db.transaction(state => {
    state.sessions.push({hash:'old-browser',userId:'owner-id',expiresAt:1990000000000});
    state.teams[0].invites.push({hash:'old-invitation',role:'editor'});
  }, { username:'private-owner', teams:true, sessions:true });

  const reader = await openRecoveryReader(source);
  try {
    assert.equal((await reader.query('SHOW transaction_read_only')).rows[0].transaction_read_only,'on');
    assert.equal((await reader.query('SHOW transaction_isolation')).rows[0].transaction_isolation,'repeatable read');
    await assert.rejects(reader.query('UPDATE cerebro_users SET doc=doc WHERE false'), {code:'25006'});
  } finally { await reader.end(); }

  const before = await captureInventory(config(source));
  assert.deepEqual(before.exposure, { sessions:1, invitations:1, activeJobs:0 });
  assert.deepEqual(before.counts, { users:3, teams:1, projects:2, plans:1, audit:1, replays:1 });
  const text = before.bytes.toString();
  for (const token of ['private-', 'old-secret-material', 'one-use-token', 'old-browser', 'old-invitation',
    'owner-id', 'closed-id', 'accepted', 'closed-account', 'shared-copy', key, evidenceKey])
    assert(!text.includes(token));
  const wrong = JSON.parse(text);
  wrong.data.rows.users.pop();
  const edited = Buffer.from(JSON.stringify(wrong));
  assert.throws(() => authenticateInventory(edited, receiptDigest(edited), evidenceKey), /evidence/);
  assert.throws(() => authenticateInventory(before.bytes, before.digest, secret()), /evidence/);
  await assert.rejects(captureInventory({ ...config(source), key:secret() }));
  const restored = async (url, point) => reconcileInventory(config(url), point.bytes, point.digest);
  const live = await restored(source, before);
  assert.equal(live.matches,false);
  assert.equal(live.differences,0);
  assert.deepEqual(live.restoredExposure,before.exposure);
  cluster.dumpRestore(source,stale);
  const invited = await restored(stale,before);
  assert.deepEqual(invited.restoredExposure,{sessions:0,invitations:1,activeJobs:0});
  assert.equal(invited.matches,false);
  await cluster.query(stale, `UPDATE cerebro_teams SET invite_hashes='{}', doc=jsonb_set(doc,'{invites}','[]')`);
  assert.equal((await restored(stale,before)).matches,true);

  // Exercise actual encrypted updates and foreign-key cascades in the disposable source.
  await db.transaction(s => {
    const owner = s.users.find(x => x.id === 'owner-id');
    owner.passwordHash = 'replacement-secret'; owner.recovery = [];
    s.teams[0].members[1].role = 'viewer';
    s.teams[0].invites = [];
    s.projects[0].revision++; s.projects[0].project.label = 'replacement content';
    s.projects.push({userId:owner.id,id:'new-copy',revision:1,project:{label:'new content'}});
    s.brainvision = [];
    s.audit.push({id:'new-event',userId:owner.id,at:'2026-12-02T00:00:00.000Z',action:'project.saved'});
  }, { username:'private-owner', teams:true, projects:true, plans:true, audit:true });
  await db.transaction(s => { s.users = []; }, { username:'closed-account' });
  await cluster.query(source, "UPDATE cerebro_replays SET verdict='investigate'");
  const current = await captureInventory(config(source));
  const mismatch = await restored(stale,current);
  assert.equal(mismatch.matches,false);
  assert.deepEqual(mismatch.groups, {
    users:{same:1,changed:1,missing:0,extra:1},
    teams:{same:0,changed:1,missing:0,extra:0},
    projects:{same:0,changed:1,missing:1,extra:1},
    plans:{same:0,changed:0,missing:0,extra:1},
    audit:{same:0,changed:0,missing:1,extra:1},
    replays:{same:0,changed:1,missing:0,extra:0}
  });
  assert.equal(mismatch.differences,10);
  assert.equal((await restored(stale,before)).matches,true); // read-only verification
  await assert.rejects(reconcileInventory(config(stale),before.bytes,current.digest));

  const file = join(dir,'recovery.inventory');
  const receipt = await run(['capture',file],env(source));
  const bytes = await readFile(file);
  assert.equal(receipt.digest,receiptDigest(bytes));
  assert.notEqual(receipt.digest,current.digest);
  assert.equal((await stat(file)).mode & 0o777,0o600);
  await assert.rejects(run(['capture',file],env(source)), /EEXIST/);
  const verify = url => run(['check',file,receipt.digest],env(url));
  assert.equal((await verify(stale)).matches,false);
  cluster.dumpRestore(source,fresh);
  const result = await verify(fresh);
  assert.equal(result.matches,true);
  assert.equal(result.differences,0);
  assert.equal(result.groups.projects.same,2);
  assert.equal(result.sourceExclusions.sessions,1);
  assert.equal(result.restoredExposure.sessions,0);
  assert(!JSON.stringify(result).includes('private-'));
  await symlink(file,file+'.link');
  await assert.rejects(run(['check',file+'.link',receipt.digest],env(fresh)));
  await chmod(file,0o644);
  await assert.rejects(verify(fresh), /Unsafe/);
  await chmod(file,0o600);
  await cluster.query(fresh, `UPDATE cerebro_replays SET state='queued',result=NULL,verdict=NULL,reviewed=NULL,reviewer=NULL`);
  await assert.rejects(captureInventory(config(fresh)), /evidence/);
  const active = await verify(fresh);
  assert.equal(active.matches,false);
  assert.equal(active.restoredExposure.activeJobs,1);
  await cluster.query(fresh, "UPDATE cerebro_teams SET member_ids = ARRAY['owner-id']");
  await assert.rejects(verify(fresh), /evidence/);
  await cluster.query(stale, "UPDATE cerebro_projects SET body=decode('00','hex')");
  await assert.rejects(verify(stale));
});
