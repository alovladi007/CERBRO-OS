import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inspectInstallation, installationRecord } from '../web/lib/models/installation.mjs';

const data=new Uint8Array([11,22,33]);
const file=name=>({name,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
const id='test';
const model={id,source:{revision:'fixed-source'},license:'Generated test only',files:[file('model.onnx'),file('config.json')],
  trainingData:'Generated',evaluatedOn:'Not evaluated',limitations:['Unit test']};
const registry={models:[model]};
const run=(read,probe=async()=>({status:200,bytes:3}),loaded=false)=>inspectInstallation(registry,id,{read,probe,loaded});

test('download availability, local bytes and runtime state are independent facts',async()=>{
  const empty=await run(async()=>null);
  assert.deepEqual([empty.loaded,empty.cache,empty.verified,empty.files['model.onnx']],[false,'empty',0,'hosted']);
  const loaded=await run(async()=>null,async()=>({status:404}),true);
  assert.deepEqual([loaded.loaded,loaded.cache,loaded.verified,loaded.files['model.onnx']],[true,'empty',0,'missing']);
  const complete=await run(async()=>data,()=>assert.fail('network request'));
  assert.deepEqual([complete.cache,complete.loaded,complete.verified],['verified',false,2]);
  const partial=await run(async f=>f.name.endsWith('json')?data:null);
  assert.equal(partial.cache,'partial');
  assert.equal(partial.verified,1);
  assert.equal(partial.files['config.json'],'cached');
  const record=installationRecord(model,partial);
  assert.equal(record.files[0].expectedSha256,model.files[0].sha256);
  assert.equal(record.files[0].status,'hosted');
  assert.equal(record.source.revision,model.source.revision);
  assert.equal(JSON.stringify(record).includes('[11,22,33]'),false);
  assert.throws(()=>installationRecord(model,{...partial,revision:'old'}),/Refresh/);
});

test('same length but changed bytes fail the local check, including after a successful load',async()=>{
  for(const x of [new Uint8Array([11,23,33]),new Uint8Array(0)]){
    const st=await run(async f=>f.name.endsWith('onnx')?x:data,()=>assert.fail('probe'),true);
    assert.equal(st.cache,'rejected');
    assert.equal(st.files['model.onnx'],'rejected');
    assert.equal(st.loaded,true);
    assert.equal(st.verified,1);
  }
});

test('storage and network errors stay distinguishable from absence and wrong server length',async()=>{
  const fail=async()=>{throw Error('Unavailable');};
  assert.equal((await run(fail)).cache,'unknown');
  assert.equal((await run(async()=>null,fail)).files['model.onnx'],'unavailable');
  for(const [status,bytes,label] of [[503,null,'unavailable'],[404,null,'missing'],[200,null,'hosted'],[200,4,'wrong-size']]){
    const r=await run(async()=>null,async()=>({status,bytes}));
    assert.equal(r.files['model.onnx'],label);
    assert.equal(r.verified,0);
  }
});

test('an unsupported registry entry cannot produce a model availability record',async()=>{
  await assert.rejects(inspectInstallation(registry,'missing',{}),/Unknown/);
  for(const files of [[],[file('config.json')],[file('model.onnx'),file('model.onnx')]]){
    await assert.rejects(inspectInstallation({models:[{...model,files}]},id,{}),/Missing/);
  }
  await assert.rejects(inspectInstallation({...registry,deployment:{commercial:true}},id,{}),/commercial/);
});
