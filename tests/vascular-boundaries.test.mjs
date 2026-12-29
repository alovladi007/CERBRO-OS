import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {vascularFixture,encode,fingerprint} from './vascular-fixture.mjs';
import {maskFixture} from './lesion-masks-fixture.mjs';
import {BOUNDARY_INPUT,BOUNDARY_SCHEMA,reviewBoundaryStudy} from '../web/lib/vascular-boundaries.mjs';
import {BOUNDARY_METHOD} from '../web/lib/lesion-boundaries.mjs';
import {boundaryStudyResults,boundaryPairResults} from '../web/app/js/views/vascular-boundaries.mjs';

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-12,String(x)+' vs '+String(y));
function compact(){
  const {input,files}=vascularFixture();
  const pairs=input.heldOut.map(({person,scanner,reference,predicted})=>({person,scanner,reference,predicted}));
  return {input:{schema:BOUNDARY_INPUT,sourceSha256:input.sourceSha256,toleranceMm:1.5,pairs},files};
}
function replace({input,files},i,key,bytes,gz=false){
  const item=(input.pairs||input.heldOut)[i][key];
  const j=files.findIndex(f=>f.name===item.name);
  if(gz){bytes=gzipSync(bytes);item.name+='.gz';}
  item.sha256=fingerprint(bytes);
  files[j]=new File([bytes],item.name);
}
const run=({input,files},settings)=>reviewBoundaryStudy(encode(input),files,{toleranceMm:1.5,...settings});
const empty=i=>maskFixture({x:i,values:Array(8).fill(0)});

test('mask-only or full vascular manifest uses the same person, scanner and point estimands',async()=>{
  const sample=compact(),progress=[];
  sample.files.reverse();
  const r=await run(sample,{onProgress:(done,total)=>progress.push([done,total])});
  const full=vascularFixture(),s=await run(full,{requireHoldout:true});
  assert.deepEqual(progress,Array.from({length:10},(_,i)=>[i+1,10]));
  assert.equal(r.schema,BOUNDARY_SCHEMA);assert.equal(r.method,BOUNDARY_METHOD);
  assert.equal(r.manifestSha256,fingerprint(encode(sample.input)));
  assert.equal(r.protocolSha256,null);assert.equal(s.protocolSha256,full.input.protocolSha256);
  assert.equal(r.analysisSha256,fingerprint(encode({method:r.method,manifestSha256:r.manifestSha256,toleranceMm:1.5})));
  assert.notEqual(s.analysisSha256,(await run(full,{toleranceMm:0})).analysisSha256);
  assert.deepEqual(r.overall,s.overall);assert.deepEqual(r.byScanner,s.byScanner);
  assert.deepEqual([r.maskFiles,r.voxelValues],[20,160]);
  const o=r.overall;
  near(o.meanHd95Mm,1.5);near(o.meanVoxelDice,.7);near(o.meanSurfaceDice,.8);
  assert.deepEqual(o.points,{referencePoints:30,predictedPoints:25,missedPoints:5,excessPoints:5,
    missedFraction:5/30,excessFraction:5/25,pooledSurfaceDice:45/55});
  assert.deepEqual(r.byScanner.map(row=>[row.code,row.people,row.definedHd95,row.definedDice,row.points.missedPoints]),
    [['M001',5,5,5,2],['M002',5,5,5,3]]);
  near(r.byScanner[0].meanSurfaceDice,.84);near(r.byScanner[1].meanSurfaceDice,.76);
  for(const report of [r,s]){
    const html=boundaryStudyResults(report);
    for(const value of ['1.500 mm','80.00%','5 / 30','M001','M002','Pooled surface Dice'])assert.ok(html.includes(value));
    for(const text of [html,JSON.stringify(report)]){
      assert.doesNotMatch(text,/undefined%|NaN|holdout_|development_|\.nii|onsetHour|assessmentHour|probability|affine|shape|coordinates/);
      for(const row of sample.input.pairs){
        assert.ok(!text.includes(row.reference.sha256));assert.ok(!text.includes(row.predicted.sha256));
      }
    }
  }
});

test('one empty side contributes zero Dice and finite point counts, never a fabricated distance',async()=>{
  const f=compact();
  for(let i=0;i<10;i++)replace(f,i,i%2?'predicted':'reference',empty(i));
  const r=await run(f);
  const o=r.overall;
  assert.deepEqual([o.bothEmpty,o.predictionEmpty,o.referenceEmpty,o.definedDice,o.definedHd95],[0,5,5,10,0]);
  assert.deepEqual([o.meanHd95Mm,o.meanVoxelDice,o.meanSurfaceDice],[null,0,0]);
  assert.equal(o.points.missedFraction,1);assert.equal(o.points.excessFraction,1);
  assert.equal(r.byScanner[0].points.missedFraction,null);assert.equal(r.byScanner[1].points.excessFraction,null);
  assert.equal(r.byScanner[0].meanHd95Mm,null);assert.equal(r.byScanner[1].meanSurfaceDice,0);
  for(let i=0;i<10;i++)replace(f,i,i%2?'reference':'predicted',empty(i));
  const e=await run(f);
  assert.equal(e.overall.bothEmpty,10);
  for(const row of [e.overall,...e.byScanner]){
    assert.equal(row.meanSurfaceDice,null);assert.equal(row.meanHd95Mm,null);assert.equal(row.meanVoxelDice,null);
    assert.equal(row.points.referencePoints,0);assert.equal(row.points.pooledSurfaceDice,null);
  }
  assert.doesNotMatch(boundaryStudyResults(e),/NaN|undefined%|null mm/);
});

test('small denominators suppress scanner rows and unsupported summaries, even with many points',async()=>{
  const f=compact();f.input.pairs[0].scanner='M002';
  assert.equal((await run(f)).byScanner,null);
  f.input.pairs[0].scanner='M001';
  replace(f,0,'predicted',empty(0));
  const r=await run(f);
  assert.equal(r.overall.definedHd95,9);assert.equal(r.byScanner,null);
  assert.match(boundaryStudyResults(r),/Scanner breakdown withheld/);
  for(let i=1;i<6;i++)replace(f,i,'predicted',empty(i));
  const s=await run(f);
  assert.equal(s.overall.meanHd95Mm,null);assert.equal(s.overall.points,null);
  assert.equal(s.overall.definedDice,10);assert.equal(s.overall.definedHd95,4);
  assert.equal(s.byScanner,null);
  for(let i=0;i<6;i++)replace(f,i,'reference',empty(i));
  const t=await run(f);
  assert.equal(t.overall.definedDice,4);
  assert.equal(t.overall.meanVoxelDice,null);assert.equal(t.overall.meanSurfaceDice,null);
});

test('invalid binding, duplicate keys, and broken holdout checks stop before any mask reads',async()=>{
  for(const update of [
    f=>f.input.schema='unknown',f=>f.input.sourceSha256='x',f=>f.input.notes='private',
    f=>f.input.pairs.pop(),f=>f.input.pairs=f.input.pairs.slice(0,4),f=>f.input.toleranceMm='1.5',
    f=>f.input.pairs[1].person='HOLDOUT_0',f=>f.input.pairs[1].scanner='private',
    f=>f.input.pairs[1].site='site',f=>f.input.pairs[0].reference.name='../left.nii',
    f=>f.input.pairs[0].reference.name='REF_1.nii',f=>f.input.pairs[0].predicted.sha256='abc',
    f=>f.input.pairs[0].predicted.path='/unknown',f=>f.files.push(f.files[0]),f=>f.files[1]=f.files[0]
  ]){
    const f=compact();update(f);
    let read=false;
    for(const file of f.files)file.arrayBuffer=async()=>{read=true;throw Error('unexpected read');};
    await assert.rejects(run(f));
    assert.equal(read,false);
  }
  for(const change of [
    x=>x.development[0].person=x.heldOut[0].person,x=>x.protocol.threshold=.2,x=>x.heldOut[1].predictionHour=88,
    x=>x.heldOut[1].outcome=null,x=>x.heldOut[2].site='bad'
  ]){const f=vascularFixture();change(f.input);await assert.rejects(run(f));}
  const f=compact();
  const duplicate=JSON.stringify(f.input).replace('{"schema"', '{"schema":"extra","schema"');
  await assert.rejects(reviewBoundaryStudy(new TextEncoder().encode(duplicate),f.files,{toleranceMm:1.5}),/Duplicate/);
  await assert.rejects(run(f,{toleranceMm:0}),/match/);
  await assert.rejects(run(f,{requireHoldout:true}),/full vascular/);
});

test('re-encoding the same reference cannot create another contributor, invalid late pairs never yield a receipt',async()=>{
  const duplicate=compact();
  for(const key of ['reference','predicted'])replace(duplicate,9,key,maskFixture({x:0,short:true}),true);
  await assert.rejects(run(duplicate),/Repeated nonempty/);
  const f=compact();
  f.input.pairs.at(-1).predicted.sha256='f'.repeat(64);
  const steps=[];
  await assert.rejects(run(f,{onProgress:n=>steps.push(n)}),/digest/);
  assert.equal(steps.length,9);
  replace(f,9,'predicted',maskFixture({x:9.03}));
  await assert.rejects(run(f),/different grids/);
  const ctrl=new AbortController();
  await assert.rejects(run(compact(),{signal:ctrl.signal,onProgress:()=>ctrl.abort()}),{name:'AbortError'});
});

test('module worker separates local single pairs, aggregate files, and stop messages',async()=>{
  const messages=[],prior=globalThis.self;
  try{
    globalThis.self={postMessage:m=>messages.push(m)};
    await import('../web/lib/vascular-boundaries-worker.mjs');
    const {input,files}=compact();
    async function send(data){
      messages.length=0;
      await self.onmessage({data:{toleranceMm:1.5,...data}});
      return messages.at(-1);
    }
    const data={mode:'batch',manifest:new File([encode(input)],'study.json'),files};
    const batch=await send(data);
    assert.equal(batch.result.schema,BOUNDARY_SCHEMA);
    assert.deepEqual(messages[0],{done:1,total:10});
    assert.equal(messages.length,11);
    assert.match((await send({...data,mode:'holdout'})).error,/full vascular/);
    const single=await send({mode:'single',files:files.slice(-2)});
    assert.deepEqual(Object.keys(single),['pair']);
    assert.equal(single.pair.surfaceDice,.6);assert.equal(single.pair.hd95Mm,3);
    assert.match(boundaryPairResults(single.pair),/3.000 mm/);
    const both=await send({mode:'single',files:[new Blob([empty(1)]),new Blob([empty(1)])]});
    assert.match(boundaryPairResults(both.pair),/Both masks are empty/);
    const invalid=await send({...data,manifest:new Blob(['private-unparseable'])});
    assert.deepEqual(invalid,{error:'Use valid UTF-8 JSON for the study manifest.'});
  }finally{
    if(prior===undefined)delete globalThis.self;
    else globalThis.self=prior;
  }
});
