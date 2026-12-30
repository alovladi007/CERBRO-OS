import test from 'node:test';
import { run as reviewPoint } from '../scripts/review-recovery-point.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, chmod, stat, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHmac, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { openRecoveryReader, PostgresStore } from '../server/sync-postgres.mjs';
import { CommentInventory, captureInventory, authenticateInventory, reconcileInventory, receiptDigest } from '../server/restore-inventory.mjs';
import { fingerprint } from '../server/replay-methods.mjs';
import { managePublication, publish } from '../server/team-publications.mjs';
import { projectForSync } from '../web/app/js/sync-project.mjs';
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
      { teamId:'private-team', id:'shared-copy', revision:1,
        project:{ label:'private-research-content', protocols:[{title:'private-protocol'}] } },
      { userId:'closed-id', id:'removed-copy', revision:2, project:{ label:'private-removed-content' } }
    ],
    brainvision: [{ id:'private-plan', userId:'owner-id', scope:'private-source' }],
    audit:[{ id:'private-event', userId:'closed-id', at:'2026-12-01T00:00:00.000Z', action:'account.created' }]
  };
}

const commentId = n => '00000000-0000-4000-8000-' + String(300+n).padStart(12,'0');
function comment(n, changes={}, project=initial().projects[0]) {
  return { schema:'cerebro-comment-v1', id:commentId(n), teamId:project.teamId, projectId:project.id,
    revision:project.revision, author:'owner-id', createdAt:'2026-12-01T00:00:00.000Z',
    projectHash:fingerprint(project.project), text:'restricted note '+n, parentId:null,
    protocol:{title:'private-protocol',version:1}, resolvedAt:null, ...changes };
}
function row(db, item) {
  return { id:item.id, team_id:item.teamId, project_id:item.projectId, revision:item.revision, author:item.author,
    created_at:new Date(item.createdAt), created_stamp:item.createdAt, body:db.seal(item),
    resolved_at:item.resolvedAt && new Date(item.resolvedAt), resolved_stamp:item.resolvedAt, valid:true };
}

test('in-memory inventory requires an authenticated v3 receipt with all eight groups', () => {
  const fixture = (schema,withComments,withPublications) => {
    const rows = { users:[],teams:[],projects:[],plans:[],audit:[],replays:[] };
    if (withComments) rows.comments = [[secret(),secret()]];
    if (withPublications) rows.publications = [[secret(),secret()]];
    const data = { schema,captured:new Date().toISOString(),salt:secret(),rows,
      exposure:{ sessions:0,invitations:0,activeJobs:0 } };
    const tag = createHmac('sha256',Buffer.from(evidenceKey,'hex'))
      .update(JSON.stringify([schema,'document',data])).digest('hex');
    const bytes = Buffer.from(JSON.stringify({data,tag})+'\n');
    return authenticateInventory(bytes,receiptDigest(bytes),evidenceKey);
  };
  assert.equal(fixture('cerebro-restore-inventory-v3',true,true).rows.publications.length,1);
  assert.throws(() => fixture('cerebro-restore-inventory-v3',true,false), /evidence/);
  assert.throws(() => fixture('cerebro-restore-inventory-v3',false,true), /evidence/);
  assert.throws(() => fixture('cerebro-restore-inventory-v2',true), /evidence/);
  assert.throws(() => fixture('cerebro-restore-inventory-v2',false), /evidence/);
  assert.throws(() => fixture('cerebro-restore-inventory-v1',false), /evidence/);
});

test('in-memory comment inventory binds content, resolution and timestamps without committing the random seal', () => {
  const db = new PostgresStore(null, Buffer.from(key,'hex'), () => {});
  const inspect = entry => {
    const comments = new CommentInventory(db);
    const result = comments.inspect(entry);
    comments.project(initial().projects[0]);
    comments.finish();
    return result;
  };
  const first = row(db,comment(1));
  const expected = inspect(first);
  assert.equal(inspect(row(db,comment(1))),expected);
  const changed = row(db,comment(1,{text:'restricted note 2'}));
  assert.equal(first.body.length,changed.body.length);
  assert.notEqual(inspect(changed),expected);
  assert.notEqual(inspect(row(db,comment(1,{resolvedAt:'2026-12-02T00:00:00.000Z'}))),expected);
  assert.notEqual(inspect({...first,created_stamp:'2026-12-01T00:00:00.000001Z'}),expected);
  const altered = Buffer.from(first.body);
  altered[altered.length-1] ^= 1;
  for (const change of [{valid:false},{body:altered},{team_id:'other-team'},{id:commentId(6)},
    {project_id:'other-project'},{revision:2},{author:'member-id'},{created_at:new Date(0)},
    {resolved_at:new Date(1),resolved_stamp:new Date(1).toISOString()}]) {
    assert.throws(() => inspect({...first,...change}));
  }
});

test('in-memory comment references preserve old revisions and departed authors while requiring consistent threads', () => {
  const db = new PostgresStore(null, Buffer.from(key,'hex'), () => {});
  const project = initial().projects[0];
  const later = {...project,revision:2,project:{label:'newer project',protocols:[]}};
  function check(items, doc=project) {
    const comments = new CommentInventory(db);
    for (const item of items) comments.inspect(row(db,item));
    comments.project(doc);
    comments.finish();
  }
  const root = comment(1,{author:'closed-id',resolvedAt:'2026-12-02T00:00:00.000Z'});
  const reply = comment(2,{parentId:root.id});
  check([reply,root]);
  check([root,reply]);
  check([reply]); // deleted parent
  check([root,reply],later);
  check([comment(3,{protocol:null},later)],later);
  for (const doc of [{...project,id:'other-project'},{...project,teamId:'other-team'},
    initial().projects[1],{...project,project:{...project.project,label:'altered'}}]) {
    assert.throws(() => check([root],doc),/evidence/);
  }
  assert.throws(() => check([comment(3,{protocol:null},later)]),/evidence/);
  assert.throws(() => check([comment(1,{protocol:{title:'private-protocol',version:2}})]),/evidence/);
  assert.throws(() => check([comment(1,{protocol:null}),reply]),/evidence/);
  assert.throws(() => check([reply,comment(3,{parentId:root.id,protocol:null})]),/evidence/);
  assert.throws(() => check([reply,comment(3,{parentId:reply.id})]),/evidence/);
  assert.throws(() => check([comment(3,{parentId:reply.id}),reply]),/evidence/);
  assert.throws(() => check([root,comment(3,{projectHash:secret()})],later),/evidence/);
  assert.throws(() => check([root,comment(3,{parentId:root.id,protocol:null},later)],later),/evidence/);
});

test('disposable PostgreSQL restores detect stale identities, grants, content, reviews and deletion history', { skip:unavailable }, async t => {
  const dir = await mkdtemp(join(tmpdir(),'cerebro-inventory-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const cluster = startPostgres();
  let stopped = false;
  t.after(() => { if (!stopped) cluster.stop(); });
  const source = await cluster.database(), stale = await cluster.database(), fresh = await cluster.database();
  const db = await PostgresStore.connect({databaseUrl:source,key});
  let closed = false;
  t.after(() => { if (!closed) return db.close(); });
  await db.importState(initial());
  const frozen = await db.transaction(async (state,client) => {
    const record = {id:'team-approved',teamId:'private-team',revision:1,updatedAt:'2026-12-01T00:00:00.000Z',
      project:projectForSync({name:'private-reviewed',papers:[],protocols:[],searches:[],screening:{},identified:{},notes:''})};
    state.projects.push(record);
    return publish(client,{store:db,team:state.teams[0],user:state.users[0],reviewerId:'member-id',record});
  },{username:'private-owner',projects:true});
  const insert = item => db.pool.query(`INSERT INTO cerebro_comments
    (id,team_id,project_id,revision,author,created_at,body,resolved_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [item.id,item.teamId,item.projectId,item.revision,item.author,
      item.createdAt,db.seal(item),item.resolvedAt]);
  const root = comment(1);
  await insert(root);
  await insert(comment(2,{parentId:root.id,author:'member-id'}));
  await insert(comment(3,{author:'closed-id'})); // author already left the team
  await insert(comment(4,{parentId:commentId(3)}));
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
  assert.equal(before.schema,'cerebro-restore-inventory-v3');
  assert.deepEqual(before.exposure, { sessions:1, invitations:1, activeJobs:0 });
  assert.deepEqual(before.counts, { users:3, teams:1, projects:3, plans:1, audit:1, replays:1, comments:4, publications:1 });
  const text = before.bytes.toString();
  for (const token of ['private-', 'old-secret-material', 'one-use-token', 'old-browser', 'old-invitation',
    'owner-id', 'closed-id', 'accepted', 'closed-account', 'shared-copy', 'restricted note', root.id,
    frozen.id, frozen.projectHash, root.projectHash, key, evidenceKey])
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
  // The seal is randomized. A reseal alone is equal, an equal-sized authenticated
  // replacement changes the commitment, and damaged ciphertext fails closed.
  const replace = body => db.pool.query('UPDATE cerebro_comments SET body=$1 WHERE id=$2',[body,root.id]);
  const original = db.seal(root), editedNote = db.seal({...root,text:'restricted note 9'});
  assert.equal(original.length,editedNote.length);
  await replace(editedNote);
  const editedResult = await restored(source,before);
  assert.equal(editedResult.differences,1);
  assert.deepEqual(editedResult.groups.comments,{same:3,changed:1,missing:0,extra:0});
  editedNote[editedNote.length-1] ^= 1;
  await replace(editedNote);
  await assert.rejects(restored(source,before));
  await replace(original);
  assert.equal((await restored(source,before)).differences,0);
  cluster.dumpRestore(source,stale);
  const invited = await restored(stale,before);
  assert.deepEqual(invited.restoredExposure,{sessions:0,invitations:1,activeJobs:0});
  assert.equal(invited.matches,false);
  await cluster.query(stale, `UPDATE cerebro_teams SET invite_hashes='{}', doc=jsonb_set(doc,'{invites}','[]')`);
  assert.equal((await restored(stale,before)).matches,true);

  // Exercise actual encrypted updates and foreign-key cascades in the disposable source.
  await db.transaction((state,client) => managePublication(client,{
    store:db,user:state.users[0],team:state.teams[0],users:state.users,
    record:state.projects.find(p=>p.id==='team-approved'),releaseId:frozen.id,action:'decide',
    data:{revision:1,projectHash:frozen.projectHash,verdict:'accepted'},
    now:()=>Date.parse('2026-12-01T00:30:00.000Z'),audit:()=>{}
  }),{username:'private-institution',projects:true});
  assert.deepEqual((await restored(source,before)).groups.publications,{same:0,changed:1,missing:0,extra:0});
  const resolved = {...root,resolvedAt:'2026-12-02T00:00:00.000Z'};
  await db.pool.query('UPDATE cerebro_comments SET body=$1,resolved_at=$2 WHERE id=$3',
    [db.seal(resolved),resolved.resolvedAt,root.id]);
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
  const latest = await db.read(s => s.projects.find(p => p.id === 'shared-copy'),
    { username:'private-owner', teams:true, projects:true });
  await insert(comment(5,{protocol:null},latest));
  await cluster.query(source, "UPDATE cerebro_replays SET verdict='investigate'");
  const current = await captureInventory(config(source));
  const mismatch = await restored(stale,current);
  assert.equal(mismatch.matches,false);
  assert.deepEqual(mismatch.groups, {
    users:{same:1,changed:1,missing:0,extra:1},
    teams:{same:0,changed:1,missing:0,extra:0},
    projects:{same:1,changed:1,missing:1,extra:1},
    plans:{same:0,changed:0,missing:0,extra:1},
    audit:{same:0,changed:0,missing:1,extra:1},
    replays:{same:0,changed:1,missing:0,extra:0},
    comments:{same:2,changed:1,missing:1,extra:1},
    publications:{same:0,changed:1,missing:0,extra:0}
  });
  assert.equal(mismatch.differences,14);
  assert.equal((await restored(stale,before)).matches,true); // read-only verification
  await assert.rejects(reconcileInventory(config(stale),before.bytes,current.digest));

  const file = join(dir,'recovery.inventory');
  const receipt = await run(['capture',file],env(source));
  const bytes = await readFile(file);
  assert.equal(receipt.digest,receiptDigest(bytes));
  assert.notEqual(receipt.digest,current.digest);
  const args = ['postgres', file, receipt.digest, receipt.captured];
  const reviewer = { RECOVERY_EVIDENCE_KEY: evidenceKey };
  const review = await reviewPoint(args, reviewer);
  assert.deepEqual(review, {
    schema: 'cerebro-recovery-point-review-v1', storage: 'postgres', inventorySchema: receipt.schema,
    captured: receipt.captured, digest: receipt.digest, counts: receipt.counts,
    sourceExclusions: receipt.exposure, restoredStateChecked: false,
  });
  assert.equal(Object.keys(review.counts).length, 8);
  await assert.rejects(reviewPoint(['file', ...args.slice(1)], reviewer));
  assert.deepEqual(await readFile(file), bytes);
  assert.equal((await stat(file)).mode & 0o777,0o600);
  await assert.rejects(run(['capture',file],env(source)), /EEXIST/);
  const verify = url => run(['check',file,receipt.digest],env(url));
  assert.equal((await verify(stale)).matches,false);
  const retained = cluster.backup(source);
  cluster.dumpRestore(source,fresh);
  const result = await verify(fresh);
  assert.equal(result.schema,'cerebro-restore-comparison-v3');
  assert.equal(result.matches,true);
  assert.equal(result.differences,0);
  assert.equal(result.groups.projects.same,3);
  assert.equal(result.groups.publications.same,1);
  assert.equal(result.groups.comments.same,4);
  assert.equal(result.sourceExclusions.sessions,1);
  assert.equal(result.restoredExposure.sessions,0);
  assert(!JSON.stringify(result).includes('private-'));
  assert(!JSON.stringify(result).includes('restricted note'));
  assert(!JSON.stringify(result).includes(root.id));
  await symlink(file,file+'.link');
  await assert.rejects(run(['check',file+'.link',receipt.digest],env(fresh)));
  await chmod(file,0o644);
  await assert.rejects(verify(fresh), /Unsafe/);
  await chmod(file,0o600);
  await cluster.query(fresh, 'UPDATE cerebro_publications SET retired=false');
  await assert.rejects(verify(fresh));
  await cluster.query(fresh, 'UPDATE cerebro_publications SET retired=true');
  await cluster.query(fresh, `UPDATE cerebro_replays SET state='queued',result=NULL,verdict=NULL,reviewed=NULL,reviewer=NULL`);
  await assert.rejects(captureInventory(config(fresh)), /evidence/);
  const active = await verify(fresh);
  assert.equal(active.matches,false);
  assert.equal(active.restoredExposure.activeJobs,1);
  await cluster.query(fresh, "UPDATE cerebro_teams SET member_ids = ARRAY['owner-id']");
  await assert.rejects(verify(fresh), /evidence/);
  await cluster.query(stale, "UPDATE cerebro_projects SET body=decode('00','hex')");
  await assert.rejects(verify(stale));
  await cluster.query(source, "DELETE FROM cerebro_projects WHERE id='shared-copy'");
  const removed = await captureInventory(config(source));
  assert.equal(removed.counts.comments,0);

  // Simulate losing the entire source cluster, including its login and data directory.
  await db.close();
  closed = true;
  cluster.stop();
  stopped = true;
  const replacement = startPostgres();
  t.after(() => replacement.stop());
  const recovered = await replacement.database();
  assert.throws(() => replacement.restore({}, recovered), /fixture backup/);
  replacement.restore(retained, recovered);

  const password = secret();
  await replacement.query(recovered, `CREATE ROLE inventory_reader LOGIN PASSWORD '${password}'`);
  const readerUrl = recovered.replace(/^postgresql:\/\/[^@]+@/, `postgresql://inventory_reader:${password}@`);
  assert.ok(readerUrl !== recovered);
  await assert.rejects(verify(readerUrl)); // No table access yet.
  await replacement.query(recovered, 'GRANT SELECT ON ALL TABLES IN SCHEMA public TO inventory_reader');
  await assert.rejects(replacement.query(readerUrl, 'UPDATE cerebro_users SET doc=doc WHERE false'), { code:'42501' });
  const cold = await verify(readerUrl);
  assert.ok(Number.isFinite(cold.comparisonMillis) && cold.comparisonMillis >= 0);
  assert.deepEqual(cold, { ...result, comparisonMillis: cold.comparisonMillis });
  assert.equal(Object.keys(cold.groups).length, 8);
  assert.deepEqual(cold.restoredExposure, { sessions:0, invitations:0, activeJobs:0 });
  assert.equal((await restored(readerUrl,removed)).matches,false); // Later deletion still requires reconciliation.
  await replacement.query(recovered, 'REVOKE SELECT ON cerebro_publications FROM inventory_reader');
  await assert.rejects(verify(readerUrl));
});
