import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewVascular,protocolFingerprint} from '../web/lib/vascular-review.mjs';
import {vascularFixture,encode,fingerprint} from './vascular-fixture.mjs';
import {maskFixture} from './lesion-masks-fixture.mjs';

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-12,`${x} differs from ${y}`);
const run=({input,files},options)=>reviewVascular(encode(input),files,options);

function replace(fixture,key,index,bytes){
  const entry=fixture.input.heldOut[index][key];
  const pos=fixture.files.findIndex(f=>f.name===entry.name);
  fixture.files[pos]=new File([bytes],entry.name);
  entry.sha256=fingerprint(bytes);
}

test('independent masks, timeline and calibration calculations agree across held-out strata',async()=>{
  const fixture=vascularFixture(), steps=[];
  fixture.files.reverse();
  const r=await run(fixture,{onProgress:(done,total)=>steps.push([done,total])});
  assert.deepEqual(steps,Array.from({length:10},(_,i)=>[i+1,10]));
  assert.equal(r.holdoutPeople,10);
  assert.equal(r.maskFiles,20);
  assert.equal(r.voxelValues,160);
  assert.equal(r.manifestSha256,fingerprint(encode(fixture.input)));
  assert.deepEqual(r.overall.timing,{meanScanHours:4,meanPredictionHours:8,meanAssessmentHours:720});
  const {overlap:o,outcome:y}=r.overall;
  near(o.meanDice,.7);near(o.meanIoU,.625);near(o.pooledVoxelDice,40/55);
  near(o.meanAbsoluteVolumeErrorMl,.0045);
  assert.deepEqual([y.tp,y.tn,y.fp,y.fn],[4,4,1,1]);
  near(y.meanProbability,.5);near(y.observedRate,.5);near(y.calibrationGap,0);
  near(y.brier,.17);near(y.expectedCalibrationError,.1);
  assert.deepEqual(y.bins.map(b=>[b.people,b.observedRate]),[[5,.2],[5,.8]]);
  assert.deepEqual(r.bySite.map(s=>s.code),['S001','S002']);
  near(r.bySite[0].overlap.meanDice,1);near(r.bySite[1].overlap.meanDice,.4);
  near(r.byScanner[0].overlap.meanDice,.76);
  assert.equal(r.byScanner[0].outcome.bins,null);
  const text=JSON.stringify(r);
  for(const forbidden of ['development_1','holdout_', '.nii', 'onsetHour','assessmentHour',
    'lastOutcomeHour','freezeHour',fixture.input.heldOut[0].reference.sha256])assert.ok(!text.includes(forbidden));
});

test('declared split, chronology and model policy fail before any file reads',async()=>{
  for(const change of [
    m=>m.development[0].person='HOLDOUT_1',m=>m.development[0].lastOutcomeHour=500,
    m=>m.heldOut[0].person='HOLDOUT_3',m=>m.heldOut[0].onsetHour=500,
    m=>m.heldOut[0].scanHour=999,m=>m.heldOut[0].predictionHour=1002,
    m=>m.heldOut[0].predictionHour=1025,m=>m.heldOut[0].assessmentHour=1769,
    m=>m.heldOut[0].assessmentHour=1671,m=>m.heldOut[0].outcome=null,
    m=>m.heldOut[0].probability=1.01,m=>m.heldOut[0].prediction=1,
    m=>m.heldOut[0].prediction=true,m=>m.heldOut[0].notes='private',
    m=>m.heldOut[0].site='Hospital',m=>m.heldOut[0].scanner='M1',
    m=>m.heldOut[0].predicted=m.heldOut[1].predicted,m=>m.heldOut[0].reference.name='../ref.nii',
    m=>m.protocol.endpoint='E002',m=>m.protocol.threshold=.8,m=>m.protocol.targetHours=23,
    m=>m.protocol.modelSha256='0'.repeat(64),m=>m.protocolSha256='a'.repeat(64),
    m=>m.development=[],m=>m.heldOut=m.heldOut.slice(0,4)
  ]){
    const fixture=vascularFixture();
    change(fixture.input);
    let read=false;
    fixture.files[0].arrayBuffer=async()=>{read=true;throw Error('Unexpected read');};
    await assert.rejects(run(fixture));
    assert.equal(read,false);
  }
});

test('threshold equality is positive, horizon includes boundaries, denominators remain explicit',async()=>{
  const fixture=vascularFixture();
  for(const [i,row] of fixture.input.heldOut.entries()){
    row.probability=i===0?1:.5;row.prediction=1;row.outcome=0;
    row.assessmentHour=row.onsetHour+(i%2?672:768);
    row.predictionHour=row.onsetHour+24;
    row.site=i===0?'S002':'S001';
  }
  const r=await run(fixture);
  assert.equal(r.overall.outcome.sensitivity,null);
  assert.equal(r.overall.outcome.specificity,0);
  assert.equal(r.overall.outcome.bins,null);
  assert.equal(r.bySite,null);
  assert.equal(r.byScanner.length,2);
  assert.equal(r.overall.outcome.fp,10);
});

test('empty and one-sided masks have different interpretations',async()=>{
  const fixture=vascularFixture();
  for(let i=0;i<10;i++)for(const key of ['reference','predicted'])
    replace(fixture,key,i,maskFixture({x:i,values:Array(8).fill(0)}));
  const o=(await run(fixture)).overall.overlap;
  assert.equal(o.bothEmpty,10);
  assert.equal(o.meanDice,null);
  assert.equal(o.meanIoU,null);
  assert.equal(o.pooledVoxelDice,null);
  for(let i=0;i<10;i++)replace(fixture,i%2?'reference':'predicted',i,maskFixture({x:i}));
  const zero=(await run(fixture)).overall.overlap;
  assert.equal(zero.bothEmpty,0);
  assert.equal(zero.meanDice,0);
  assert.equal(zero.extra,5);assert.equal(zero.missed,5);
});

test('unpaired, changed, misaligned, and repeated nonempty references are refused',async()=>{
  for(const change of [
    x=>x.files.pop(),x=>x.files.push(x.files[0]),x=>x.files[0]=x.files[1],
    x=>x.input.heldOut[0].predicted.sha256='f'.repeat(64),
    x=>replace(x,'reference',1,maskFixture({x:8.5})),
    x=>{for(const k of ['reference','predicted'])replace(x,k,1,maskFixture({x:0}));}
  ]){
    const fixture=vascularFixture(); change(fixture);
    await assert.rejects(run(fixture));
  }
});

test('duplicate keys, bad encodings, cancelled reviews and unapproved protocol changes fail',async()=>{
  const f=vascularFixture();
  const json=JSON.stringify(f.input).replace('{"schema"', '{"schema":"earlier","schema"');
  await assert.rejects(reviewVascular(new TextEncoder().encode(json),f.files),/Duplicate/);
  await assert.rejects(reviewVascular(Uint8Array.of(255),f.files),/UTF-8/);
  const controller=new AbortController();
  await assert.rejects(run(f,{signal:controller.signal,onProgress:()=>controller.abort()}),{name:'AbortError'});
  const original=await protocolFingerprint(f.input.protocol);
  assert.equal(original,f.input.protocolSha256);
  assert.equal(original,await protocolFingerprint(Object.fromEntries(Object.entries(f.input.protocol).reverse())));
  assert.notEqual(original,await protocolFingerprint({...f.input.protocol,threshold:.49}));
});

test('worker returns counts and an aggregate only, with the protocol guide available offline',async()=>{
  const {input,files}=vascularFixture();
  const messages=[];
  const previous=globalThis.self;
  try{
    globalThis.self={postMessage:data=>messages.push(data)};
    await import('../web/lib/vascular-review-worker.mjs');
    const manifest=new File([encode(input)],'study.json');
    await self.onmessage({data:{manifest,files}});
    assert.equal(messages.length,11);
    assert.deepEqual(messages[0],{done:1,total:10});
    const {result}=messages.at(-1);
    const {vascularResults}=await import('../web/app/js/views/vascular-review.mjs');
    const html=vascularResults(result);
    for(const text of ['70.0%','62.5%','0.170','S001','M002','Study clock','<svg'])
      assert.ok(html.includes(text),text);
    assert.doesNotMatch(html,/holdout_|development_|\.nii|undefined|NaN/);
    messages.length=0;
    await self.onmessage({data:{manifest:new Blob(['{"name":"must-be-private"']),files}});
    assert.deepEqual(messages,[{error:'Use valid UTF-8 JSON for the study manifest.'}]);
  }finally{
    if(previous===undefined)delete globalThis.self;
    else globalThis.self=previous;
  }
});
