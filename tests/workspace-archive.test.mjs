import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../web/app/js/provenance.mjs';
import {createWorkspaceStore,newProject,normalize} from '../web/app/js/store.mjs';
import {classifyWorkspaceExport,MAX_BACKUP_BYTES,preflightWorkspaceBackup} from '../web/app/js/workspace-preflight.mjs';

const record = () => createRun('generated', {rows:8}, {count:4}, {resultData:{count:4}});
const fileOf = value => new Blob([JSON.stringify(value)]);
const marker = 'generated-private-note';

test('compact JSON preserves all projects, data and settings and enforces UTF-8 size before reading', async () => {
  const ws=createWorkspaceStore();
  ws.project.notes='Δοκιμή 🔎';
  ws.state.settings.ncbiKey='generated-setting';
  const other=newProject(marker);
  other.runs.push(await record());
  ws.state.projects.push(other);
  const text=ws.exportJSON(), file=new Blob([text]);
  const pretty=new Blob([JSON.stringify(JSON.parse(text),null,2)]);
  assert.equal(file.size,Buffer.byteLength(text,'utf8'));
  assert.equal(JSON.stringify(JSON.parse(text)),text);
  assert.ok(text.length<file.size && file.size<pretty.size);
  assert.equal(await classifyWorkspaceExport(file,file.size),'backup');
  assert.equal(await classifyWorkspaceExport(file,file.size-1),'oversize');
  assert.equal(await classifyWorkspaceExport(file,text.length),'oversize');
  assert.equal(await classifyWorkspaceExport(pretty,file.size),'oversize');
  await assert.rejects(classifyWorkspaceExport(file,MAX_BACKUP_BYTES+1));
  assert.deepEqual(normalize(JSON.parse(await file.text())),ws.state);
  class Oversize extends Blob {
    get size() { return MAX_BACKUP_BYTES+1; }
    arrayBuffer() { assert.fail('must not buffer an oversized file'); }
  }
  assert.equal(await classifyWorkspaceExport(new Oversize([text])),'oversize');
});

test('malformed inactive projects are archive-only with no write, truncation or field disclosure', async () => {
  const source=createWorkspaceStore(), destination=createWorkspaceStore();
  const prior=structuredClone(destination.state);
  const project=newProject(marker);
  project.runs.push(await record());
  source.state.projects.push(project);
  const valid=JSON.parse(source.exportJSON());
  destination.restore=()=>assert.fail('must not restore');
  for (const damage of [
    p=>p.runs.push(null), p=>p.runs.push([]), p=>p.runs.push({}),
    p=>p.runs[0].inputSha256={private:marker}, p=>p.runs[0].tool=null,
    p=>p.runs[0].id=17, p=>p.runs[0].at='invalid', p=>p.runs[0].resultSha256='short',
    p=>delete p.runs[0].input, p=>delete p.runs[0].id, p=>p.protocols.push(null),
    p=>p.searches.push(null), p=>p.screening.a=null, p=>p.protocolHistory=[{}],
  ]) {
    const data=structuredClone(valid);
    damage(data.projects[1]);
    const file=fileOf(data);
    assert.equal(await classifyWorkspaceExport(file),'unverified');
    assert.deepEqual(JSON.parse(await file.text()),data);
    await assert.rejects(preflightWorkspaceBackup(file,destination), err=>{
      assert.match(err.message,/project 2/);
      assert.ok(!err.message.includes(marker));
      return true;
    });
    assert.deepEqual(destination.state,prior);
  }
});

test('an older run can lack an ID, version or hash without being discarded or upgraded', async () => {
  const legacy={papers:[],protocols:[],runs:[{tool:'legacy',at:'2021-01-01'}]};
  for (const source of [legacy,{...legacy,schema:'axon-workspace-v1'},(() => {
    const ws=createWorkspaceStore();
    ws.project.runs=legacy.runs;
    return ws.state;
  })()]) {
    const file=fileOf(source), ws=createWorkspaceStore();
    assert.equal(await classifyWorkspaceExport(file),'backup');
    const preview=await preflightWorkspaceBackup(file,ws);
    ws.restore=async payload=>{
      assert.deepEqual(payload.projects[0].runs,legacy.runs);
      return true;
    };
    assert.ok(await preview.apply());
  }
});

test('older searches keep optional fields while malformed counters or settings cannot replace a workspace', async () => {
  const source=createWorkspaceStore(), destination=createWorkspaceStore();
  const search={query:'example',lastCount:'6',newSinceLast:null,opts:{since:'2018'}};
  source.project.searches=[search,{query:'older'}];
  assert.equal(await classifyWorkspaceExport(fileOf(source.state)),'backup');
  for (const bad of [{lastCount:marker},{lastCount:-1},{newSinceLast:[]},{opts:{since:marker}},
      {knownKeys:{}},{sources:[{}]}]) {
    source.project.searches=[{...search,...bad}];
    await assert.rejects(preflightWorkspaceBackup(fileOf(source.state),destination),/saved searches in backup project 1/);
  }
  source.project.searches=[search];
  source.state.settings.ncbiKey={toString:marker};
  await assert.rejects(preflightWorkspaceBackup(fileOf(source.state),destination),/valid UTF-8/);
  assert.equal(await classifyWorkspaceExport(fileOf(source.state)),'unverified');
});

function localStorageFixture(t) {
  const data=new Map(), key='cerebro-workspace-v2';
  const previous=['localStorage','indexedDB','navigator'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]);
  const set=(name,value)=>Object.defineProperty(globalThis,name,{configurable:true,value});
  set('indexedDB',undefined);
  set('localStorage',{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)});
  set('navigator',{locks:{request:async (_name,work)=>work()}});
  t.after(()=>{ for (const [name,d] of previous) {
    if (d) Object.defineProperty(globalThis,name,d);
    else delete globalThis[name];
  } });
  return {key,data};
}

test('unreadable saved records remain byte-for-byte available across failed writes and explicit recovery', async t => {
  const {key,data}=localStorageFixture(t), damaged=createWorkspaceStore();
  damaged.project.name=marker;
  damaged.project.runs=[null];
  const raw=JSON.stringify(damaged.state,null,3)+'\n';
  const legacy={papers:[],protocols:[],runs:[{tool:'legacy',at:'2021-01-01'},{}]};
  for (const text of [raw,JSON.stringify(legacy),marker+' malformed JSON']) {
    data.set(key,text);
    const ws=createWorkspaceStore();
    assert.ok((await ws.load()).recovery);
    assert.equal(ws.exportRecovery(),text);
    assert.equal(ws.recovery.recoverable,true);
    assert.ok(!ws.recovery.reason.includes(marker));
    assert.equal(await ws.save(),false);
    assert.equal(data.get(key),text);
    assert.equal(data.size,1);
  }
  data.set(key,raw);
  const ws=createWorkspaceStore();
  await ws.load();
  const backup=createWorkspaceStore().state;
  await assert.rejects(ws.restore(damaged.state));
  assert.equal(data.get(key),raw);
  assert.ok(await (await preflightWorkspaceBackup(fileOf(backup),ws)).apply());
  assert.equal(ws.recovery,null);
  assert.deepEqual(JSON.parse(data.get(key)),backup);
  assert.deepEqual([...data].filter(([k])=>k.startsWith('cerebro-recovery-')).map(([,v])=>v),[raw]);
});

test('recovery fails closed if a second tab replaces the original before confirmation', async t => {
  const {key,data}=localStorageFixture(t), ws=createWorkspaceStore();
  const broken='{"bad"';
  data.set(key,broken);
  await ws.load();
  const preview=await preflightWorkspaceBackup(fileOf(createWorkspaceStore().state),ws);
  const newer=createWorkspaceStore().exportJSON();
  data.set(key,newer);
  assert.equal(await preview.apply(),false);
  assert.equal(ws.exportRecovery(),broken);
  assert.equal(data.get(key),newer);
  assert.equal(data.size,1);
});
