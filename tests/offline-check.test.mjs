import assert from 'node:assert/strict';
import test from 'node:test';
import { getEventListeners } from 'node:events';
import { inspectShell, readShellReport } from '../web/lib/offline-check.mjs';

const script='https://example.org/CERBRO-OS/web/sw.js';
const ok={type:'cerebro-shell-report-v1',version:'1.126.0-offline',digest:'0'.repeat(64),
  total:410,verified:404,missing:3,rejected:2,unreadable:1};

function fixture(reply) {
  const w=new EventTarget();
  w.controller={scriptURL:script,state:'activated',
    postMessage(data,ports) {
      assert.deepEqual(data,{type:'cerebro-check-shell-v1'});
      assert.equal(ports.length,1);
      if(reply) reply(ports[0],w);
    }};
  return w;
}

test('only bounded aggregate counts with a complete partition can be exported',()=>{
  assert.deepEqual(readShellReport({...ok}),ok);
  assert.ok(Object.isFrozen(readShellReport(ok)));
  for(const row of [{type:'bad'},{version:'1.2.3-<label>'},{digest:'g'.repeat(64)},
    {total:513,verified:507},{total:409},{rejected:2.5,missing:2.5},{verified:-1,missing:408},
    {verified:NaN},{verified:'404'},{unreadable:null},{untrusted:'not-for-export'},
    {total:0,verified:0,missing:0,rejected:0,unreadable:0}])
    assert.throws(()=>readShellReport({...ok,...row}));
  for(const value of [null,undefined,[],{},Object.create(ok)])assert.throws(()=>readShellReport(value));
});

test('a direct message checks the controlling build and removes listeners',async()=>{
  const w=fixture(port=>port.postMessage(ok));
  assert.deepEqual(await inspectShell(w,script),ok);
  assert.equal(getEventListeners(w,'controllerchange').length,0);
  await assert.rejects(inspectShell(w,'https://example.org/sw.js'));
  w.controller.state='installing';
  await assert.rejects(inspectShell(w,script));
  await assert.rejects(inspectShell(null,script));
  await assert.rejects(inspectShell({controller:null},script));
});

test('a replacement, invalid message, timeout or unavailable channel gives no export',async()=>{
  for(const action of [
    (p,w)=>{w.dispatchEvent(new Event('controllerchange'));p.postMessage(ok);},
    (p,w)=>{w.controller={...w.controller};p.postMessage(ok);},
    (p,w)=>{w.controller.state='redundant';p.postMessage(ok);},
    p=>p.postMessage({...ok,token:'private-marker'}),
    ()=>{throw Error('private-marker');},null,
  ]) {
    const w=fixture(action);
    await assert.rejects(inspectShell(w,script,action?2000:10),/Offline check unavailable/);
    assert.equal(getEventListeners(w,'controllerchange').length,0);
  }
});
