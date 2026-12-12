import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceStore } from '../web/app/js/store.mjs';

function storage(t, seed = {}) {
  const data = new Map(Object.entries(seed)), key = 'cerebro-workspace-v2';
  const descriptors = Object.fromEntries(['localStorage','navigator','indexedDB'].map(k => [k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:undefined});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)
  }});
  let queue = Promise.resolve();
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{request:(name,fn)=>{const task=queue.then(fn);queue=task.catch(()=>{});return task;}}}});
  t.after(()=>{for(const [k,d] of Object.entries(descriptors)){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
  return {data,key};
}
test('legacy malformed, falsy and lossy workspaces are preserved without writes', async t => {
  const {data,key}=storage(t);
  for(const raw of ['','null','false','{bad','{"schema":"axon-workspace-v1","papers":[{"key":"k","title":"T","url":"http://bad"}],"protocols":[],"runs":[]}']){
    data.set('axon-workspace-v1',raw);
    const ws=createWorkspaceStore();
    assert.equal((await ws.load()).recovery,true);
    assert.equal(ws.exportRecovery(),raw);
    assert.equal(await ws.save(),false);
    assert.equal(data.has(key),false);
  }
});
test('stale tabs cannot overwrite newer localStorage content', async t => {
  const {data,key}=storage(t);
  const a=createWorkspaceStore(), b=createWorkspaceStore();
  await a.load(); await b.load();
  a.project.notes='newer'; b.project.notes='stale edit';
  assert.deepEqual(await Promise.all([a.save(),b.save()]),[true,false]);
  assert.equal(JSON.parse(data.get(key)).projects[0].notes,'newer');
  assert.equal(b.project.notes,'stale edit');
  assert.match(b.recovery.reason,/Another tab/);
  assert.equal(await b.restore(a.state),false);
});
test('explicit recovery archives the malformed original and restores only an unchanged key', async t => {
  const {data,key}=storage(t,{'cerebro-workspace-v2':'{broken'});
  const ws=createWorkspaceStore(); await ws.load();
  const backup=createWorkspaceStore().state;
  assert.equal(await ws.replace(backup),false);
  assert.equal(await ws.restore(backup),true);
  assert.equal(ws.recovery,null);
  assert.equal(JSON.parse(data.get(key)).schema,backup.schema);
  assert.ok([...data].some(([k,v])=>k.startsWith('cerebro-recovery-')&&v==='{broken'));
});
test('an IndexedDB open failure never writes to secondary storage', async t => {
  const {data,key}=storage(t);
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){throw Error('unreadable database');}}});
  const ws=createWorkspaceStore();assert.equal((await ws.load()).recovery,true);
  assert.equal(await ws.save(),false);assert.equal(data.has(key),false);
});
