// Generated in-memory controls. The accounts and recovery suites run the SQL separately.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { PostgresStore } from '../server/sync-postgres.mjs';
import { CommentInventory, PublicationInventory } from '../server/restore-inventory.mjs';
import { fingerprint } from '../server/replay-methods.mjs';
import { managePublication, myPublications, openPublication, publish, retirePublications, sealPublication }
  from '../server/team-publications.mjs';
import { projectForSync } from '../web/app/js/sync-project.mjs';

function fixture() {
  const store = new PostgresStore(null,randomBytes(32),()=>{});
  const users = ['author','reviewer','viewer','alternate'].map(username=>({id:randomUUID(),username}));
  const team = {id:randomUUID(),members:users.map(({id},i)=>({userId:id,role:['owner','editor','viewer','editor'][i]}))};
  const updatedAt = '2026-01-01T00:00:00.000Z';
  const project = projectForSync({name:'generated',notes:'unshared-marker',updatedAt,
    protocols:[],papers:[],searches:[],screening:{},identified:{}});
  const record = {teamId:team.id,id:'frozen',revision:2,updatedAt,project};
  const {release,snapshot,meta} = sealPublication(store,record,users[0].id,users[1].id);
  record.releaseId = release.id;
  const row = {valid:true,id:release.id,team_id:team.id,project_id:record.id,revision:2,snapshot,meta,
    publisher:users[0].id,reviewer:users[1].id,retired:false,decided:false};
  const audit = [];
  let present = true;
  const client = {query:async (sql,values) => {
    if (sql.startsWith('SELECT id FROM cerebro_projects')) return {rows:[record]};
    if (sql.startsWith('SELECT count')) return {rows:[{n:'100',bytes:'123'}]};
    if (sql.startsWith('SELECT ')) return {rows:present ? [row] : []};
    if (sql.startsWith('UPDATE cerebro_publications SET meta')) {
      row.meta = values[1]; row.decided = true; return {rowCount:1};
    }
    if (sql.startsWith('UPDATE cerebro_publications SET retired')) {
      row.retired = true; [,row.publisher,row.reviewer,row.meta] = values; return {rowCount:1};
    }
    if (sql.startsWith('DELETE')) { present = false; return {rowCount:1}; }
    throw Error('Unexpected write.');
  }};
  const stamp = {revision:release.revision,projectHash:release.projectHash};
  const decide = {...stamp,verdict:'changes-requested'};
  const action = (type,actor=1,data=decide) => managePublication(client,{
    store,team,users,user:users[actor],record,releaseId:type==='list' ? undefined : release.id,
    action:['list','detail'].includes(type) ? undefined : type,data,now:()=>Date.parse(updatedAt)+500,
    audit:(...args)=>audit.push(args),
  });
  return {store,users,team,record,release,row,client,action,stamp,decide,audit};
}

test('publication binds exact content and denies role substitution, changed or replayed decisions', async()=>{
  const {record,users,action,decide,audit,store,row,stamp} = fixture();
  const list = await action('list',2);
  assert.equal(list.canPublish,false);
  assert.equal(list.releases[0].canDecide,false);
  assert.ok(!JSON.stringify(list).includes('unshared-marker'));
  assert.ok(!JSON.stringify(list).includes(users[1].id));
  const {release,project} = await action('detail');
  assert.equal(release.canDecide,true);
  assert.deepEqual(project,record.project);
  assert.equal(fingerprint(project),release.projectHash);
  for (const actor of [0,2,3]) await assert.rejects(action('decide',actor),{status:403});
  for (const data of [{...decide,publisher:users[0].id},{...decide,verdict:'approve'},stamp])
    await assert.rejects(action('decide',1,data),{status:400});
  for (const data of [{...decide,revision:3},{...decide,projectHash:'0'.repeat(64)}])
    await assert.rejects(action('decide',1,data),{status:409});
  assert.equal(audit.length,0);
  const saved = (await action('decide')).release;
  assert.equal(saved.decision.verdict,'changes-requested');
  assert.equal(saved.canDecide,false);
  assert.deepEqual(openPublication(store,row).release.decision,saved.decision);
  await assert.rejects(action('decide'),{status:409});
  assert.equal(audit.length,1);
  await assert.rejects(action('remove',1,stamp),{status:403});
  assert.deepEqual(await action('remove',0,stamp),{removed:true});
  assert.ok(!Object.hasOwn(record,'releaseId'));
  assert.equal((await action('list')).releases.length,0);
});

test('identical content on a new revision cannot inherit a verdict or revive a pending request', async()=>{
  const {record,action} = fixture();
  record.revision++;
  delete record.releaseId;
  assert.equal((await action('detail')).release.current,false);
  await assert.rejects(action('decide'),{status:409});
  record.revision--;
  await assert.rejects(action('list'),/verify/);
});

test('retirement survives rejoining and erases account references even after the person leaves', async()=>{
  const {store,client,team,users,action,row} = fixture();
  await action('decide');
  const exported = await myPublications(client,store,users[1]);
  assert.equal(exported[0].decision.verdict,'changes-requested');
  assert.ok(!JSON.stringify(exported).includes('unshared-marker'));
  assert.ok(!JSON.stringify(exported).includes(users[0].id));
  const [member] = team.members.splice(1,1);
  await retirePublications(client,store,users[1].id,team.id);
  assert.equal((await action('detail',0)).release.reviewer,'Former member');
  team.members.push(member);
  assert.equal((await action('detail',0)).release.retired,true);
  await retirePublications(client,store,users[1].id);
  assert.equal((await action('detail',0)).release.reviewer,'Deleted account');
  assert.ok(!JSON.stringify(openPublication(store,row)).includes(users[1].id));
  await retirePublications(client,store,users[0].id);
  assert.equal(openPublication(store,row).release.publisher,null);
});

test('recovery binds semantic decisions and all retained snapshots to their live project', async()=>{
  const {store,record,release,row,action} = fixture();
  const inspect = (r,doc=record) => {
    const inventory = new PublicationInventory(store);
    const result = inventory.inspect(r,new CommentInventory(store));
    inventory.project(doc);
    inventory.finish();
    return result;
  };
  const before = inspect(row);
  const reseal = (body) => store.seal(store.open({owner:row.team_id,id:row.id,body}));
  assert.equal(inspect({...row,meta:reseal(row.meta),snapshot:reseal(row.snapshot)}),before);
  const {row:other} = fixture();
  for (const patch of [{valid:false},{decided:true},{retired:true},{reviewer:row.publisher},
    {meta:other.meta},{snapshot:other.snapshot},{revision:1},{project_id:'edited'},{team_id:randomUUID()}])
    assert.throws(()=>inspect({...row,...patch}));
  for (const doc of [{...record,id:'another'},{...record,releaseId:undefined},
    {...record,releaseId:randomUUID()},{...record,project:{...record.project,updatedAt:'later'}},
    {...record,revision:1,releaseId:undefined},{...record,revision:3}])
    assert.throws(()=>inspect(row,doc));
  const corrupted = Buffer.from(row.snapshot);
  corrupted[corrupted.length-1] ^= 1;
  assert.throws(()=>inspect({...row,snapshot:corrupted}));
  assert.throws(()=>inspect({...row,meta:store.seal({...release,projectHash:'f'.repeat(64)})}));
  await action('decide');
  assert.notEqual(inspect(row),before);
  assert.equal(inspect(row,{...record,revision:3,releaseId:undefined}),inspect(row));
});

test('new publications reject self-review, viewers and a full team archive',async()=>{
  const {store,client,team,record,users} = fixture();
  const issue = reviewerId => publish(client,{store,team,record,user:users[0],reviewerId});
  for (const id of [users[0].id,users[2].id,'absent']) await assert.rejects(issue(id),{status:403});
  await assert.rejects(issue(users[1].id),{status:409});
});
