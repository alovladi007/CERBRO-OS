import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceStore,newProject,normalize} from '../web/app/js/store.mjs';
import {preflightWorkspaceBackup,MAX_BACKUP_BYTES} from '../web/app/js/workspace-preflight.mjs';
import {inspectHistory,planRevision} from '../web/lib/protocol-history.mjs';
import {prepareNotebookEntry,verifyNotebook} from '../web/lib/research-notebook.mjs';
import {previewReferences,importReferences} from '../web/lib/reference-exchange.mjs';
import {refreshMonitoring} from '../web/lib/search-monitor.mjs';
import {reviewDigest} from '../web/lib/signed-review.mjs';

const blob=value=>new Blob([JSON.stringify(value)]);
const generate=()=>createWorkspaceStore().state;
const noWrites=store=>{
  const writes=[];
  store.restore=async data=>{writes.push(data);return true;};
  return writes;
};

async function withHistory() {
  const ws=createWorkspaceStore();
  const p=newProject('Hidden project title');
  ws.state.projects.push(p);
  for (const title of ['Initial','Current']) {
    const change=await planRevision(await inspectHistory(p,'saved'),{
      fields:{title,template:'review',question:'Which checks pass?'},reason:'Local edit note'
    });
    change.apply(p);
  }
  const note=await prepareNotebookEntry(p,{
    title:'Local notebook',date:'2026-01-01',observations:'Generated text',protocolId:'saved'
  },{head:null});
  note.apply(p);
  const text=JSON.stringify([{type:'report',title:'Generated reference',DOI:'10.5555/demo'}]);
  importReferences(p,await previewReferences(new TextEncoder().encode(text),p),[1]);
  p.searches=[{id:'query',query:'generated',opts:{since:'',sort:'date',openOnly:true},sources:['pubmed']}];
  const clients={pubmed:async()=>({total:1,records:[{key:'MED:123',title:'Generated record'}],next:null})};
  p.searchMonitoring=(await refreshMonitoring(p,'query',clients)).state;
  return JSON.parse(ws.exportJSON());
}

test('validates all projects without writing, reveals only counts and applies a checked backup once',async()=>{
  const data=await withHistory(), store=createWorkspaceStore(), before=store.exportJSON();
  const writes=noWrites(store);
  const plan=await preflightWorkspaceBackup(blob(data),store);
  assert.deepEqual(JSON.parse(JSON.stringify(plan)),{projects:2,records:1});
  assert.ok(Object.isFrozen(plan));
  assert.equal(writes.length,0);
  assert.deepEqual(store.state.projects,JSON.parse(before).projects);
  data.projects[1].protocolHistory=[];
  assert.equal(await plan.apply(),true);
  assert.equal(writes.length,1);
  assert.equal((await inspectHistory(writes[0].projects[1],'saved')).rows.length,2);
  assert.equal((await verifyNotebook(writes[0].projects[1])).records.length,1);
  await assert.rejects(plan.apply(),/changed/);
  assert.equal(writes.length,1);
});

test('damage in an inactive project stops restoration before any write or disclosure of its fields',async()=>{
  const source=await withHistory(), store=createWorkspaceStore(), before=structuredClone(store.state);
  const writes=noWrites(store);
  for (const [component,mutate] of [
    ['protocol history',p=>p.protocolHistory[0].entries.pop()],
    ['protocol history',p=>{p.protocolHistory[0].entries[0].body.reason='altered';}],
    ['protocol history',p=>{p.protocols[0].title='hidden discrepancy';}],
    ['protocol history',p=>p.protocolHistory.push(p.protocolHistory[0])],
    ['protocol history',p=>{p.protocols=[];}],
    ['research notebook',p=>{p.researchNotebook.records[0].note.observations='altered';}],
    ['research notebook',p=>{p.researchNotebook.projectId='different';}],
    ['citation import receipts',p=>{p.referenceImports[0].imported=3;}],
    ['citation import receipts',p=>{p.referenceImports[0].fileSha256='broken';}],
    ['saved search monitoring',p=>{p.searchMonitoring.watches[0].signature='broken';}],
    ['study plan history',p=>{p.studyPlans={};}]
  ]) {
    const data=structuredClone(source);
    mutate(data.projects[1]);
    assert.equal(normalize(data).projects.length,2);
    await assert.rejects(preflightWorkspaceBackup(blob(data),store),error=>{
      assert.ok(error.message.includes(component));
      assert.match(error.message,/project 2/);
      assert.doesNotMatch(error.message,/Hidden project title|hidden discrepancy|generated|Local edit note/i);
      return true;
    });
    assert.deepEqual(store.state,before);
    assert.equal(writes.length,0);
  }
});

test('valid older single-project and multi-project backups work, mixed or lossy migration is rejected',async()=>{
  const p={papers:[{key:'old',url:'https://example.org/reference',title:'Earlier reference'}],
    protocols:[{id:'old',title:'Previous design'}],runs:[{tool:'legacy',at:'2021-01-01'}]};
  for (const data of [p,{...p,schema:'axon-workspace-v1'},generate()]) {
    const store=createWorkspaceStore(), writes=noWrites(store);
    const plan=await preflightWorkspaceBackup(blob(data),store);
    assert.equal(plan.projects,1);
    await plan.apply();
    const restored=writes[0].projects[0];
    assert.equal(restored.protocolHistory,undefined);
    if (data.papers) {
      assert.equal(restored.papers[0].key,'old');
      assert.equal(restored.runs[0].tool,'legacy');
      assert.equal((await inspectHistory(restored,'old')).rows[0].body.action,'baseline');
    }
  }
  const store=createWorkspaceStore(), writes=noWrites(store);
  for (const key of ['papers','protocols','runs']) {
    const broken={...p,[key]:[...p[key],{}]};
    await assert.rejects(preflightWorkspaceBackup(blob(broken),store),/lose records/);
  }
  for (const data of [{...p,...generate()},{...p,schema:'other'},null,{projects:[]}])
    await assert.rejects(preflightWorkspaceBackup(blob(data),store),/valid UTF-8/);
  assert.equal(writes.length,0);
});

test('unavailable sources may block preserved plans while a damaged history cannot replace a workspace',async()=>{
  // A generated, historical source intentionally absent from any current inventory.
  const data=generate(), p=data.projects[0];
  const source={inventorySchema:'cerbro-study-inventory-v1',id:'generated-removed',title:'Old fixture',
    cohort:'Synthetic',kind:'test',route:'test',license:'Generated',credit:'Example',doi:null,
    url:'https://example.org/test',terms:null,archiveUrl:null,counts:{examples:1},metadata:true,note:'',version:null};
  const protocol={template:'generic',title:'Old draft',version:1,
    sections:[{id:'question',label:'Generated question',value:'What changed?'}]};
  const snapshot={schema:'cerebro-study-plan-v1',id:'old-plan',projectId:p.id,at:p.createdAt,source,
    sourceSha256:await reviewDigest(source),protocolId:'old-draft',protocol,
    protocolSha256:await reviewDigest(protocol),analysis:'Generated example'};
  const head=await reviewDigest(snapshot);
  p.studyPlans=[{snapshot,snapshotSha256:head,head,history:[]}];
  const store=createWorkspaceStore(), writes=noWrites(store);
  const preview=await preflightWorkspaceBackup(blob(data),store);
  await preview.apply();
  assert.deepEqual(writes[0].projects[0].studyPlans,p.studyPlans);
  p.studyPlans[0].snapshot.analysis='Changed after freeze';
  await assert.rejects(preflightWorkspaceBackup(blob(data),store),/study plan history/);
  assert.equal(writes.length,1);
});

test('invalid encoding, excess size, stale sessions and unpersisted changes fail before replacement',async()=>{
  const store=createWorkspaceStore(), writes=noWrites(store);
  const data=generate(), file=blob(data);
  await assert.rejects(preflightWorkspaceBackup(new Blob(),store),/valid UTF-8/);
  const [start,end]=JSON.stringify(data).split(data.projects[0].name);
  const invalid=new Blob([start,new Uint8Array([0xff]),end]);
  await assert.rejects(preflightWorkspaceBackup(invalid,store),/valid UTF-8/);
  class Oversize extends Blob {
    get size() {return MAX_BACKUP_BYTES+1;}
    arrayBuffer() {assert.fail('Must reject before buffering');}
  }
  await assert.rejects(preflightWorkspaceBackup(new Oversize(),store),/100 MB/);
  const reading=preflightWorkspaceBackup(file,store);
  store.state=generate();
  await assert.rejects(reading,/changed/);
  const stale=await preflightWorkspaceBackup(file,store);
  store.project.updatedAt='later';
  await assert.rejects(stale.apply(),/changed/);
  const moved=await preflightWorkspaceBackup(file,store);
  store.expected='another durable snapshot';
  await assert.rejects(moved.apply(),/changed/);
  const dirty=await preflightWorkspaceBackup(file,store);
  store.dirty=true;
  await assert.rejects(dirty.apply(),/changed/);
  await assert.rejects(preflightWorkspaceBackup(file,store),/finish saving/);
  store.dirty=false;
  store.recovery={recoverable:false};
  await assert.rejects(preflightWorkspaceBackup(file,store),/unavailable/);
  assert.equal(writes.length,0);
  store.recovery={recoverable:true};
  const candidate=await preflightWorkspaceBackup(file,store);
  assert.equal(writes.length,0);
  await candidate.apply();
  assert.equal(writes.length,1);
});
