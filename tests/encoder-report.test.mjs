import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inspectEncoder, readEncoderFile } from '../web/lib/encoder-report.mjs';
import { evaluation } from '../web/lib/encoder-evaluation.mjs';
import { inventory } from '../web/lib/study-inventory.mjs';
import { evidence as graz } from '../web/lib/eeg-transfer-evidence.mjs';
import { evidence as cho } from '../web/lib/cho-evidence.mjs';

const hash = name => createHash('sha256').update(readFileSync(new URL('../scripts/'+name,import.meta.url))).digest('hex');
const pins = names => Object.fromEntries(names.map(name=>[name,hash(name)]));

// Structural test only. Reuse published conventional model rows, never label
// them as learned results outside this unit test.
function study(ref) {
  const {pre,post,spatial}=ref.models;
  const reverse=ref.differences['spatial-post'];
  return {participants:ref.participants,trials:ref.trials,models:{pre,post,spatial},
    differences:{'post-pre':ref.differences['post-pre'],'post-spatial':{
      change:-reverse.change,bootstrap95:reverse.bootstrap95.map(x=>-x).reverse()}},
    starts:{pre:Array(10).fill(.5),post:Array(10).fill(.6)}};
}
function fixture() {
  const {cpuReplay,audit}=inventory();
  const training={protocol:cpuReplay.protocol,torch:'2.8.0+cpu',threads:1,source:audit.studies.phys.indexSha256,
    hashes:pins(['eeg_encoder.py','eeg_transfer.py','physionet_imagery.py','physionet_baseline.py','physionet_fetch.py'])};
  const sha256=pins(['eeg_encoder_score.py','cho_study.py','eeg_validation_replay.py','eeg_training_cache.py',
    'eeg_fit_audit.py','packed_imagery.py','cho-2017.lock.json','graz-2a.lock.json']);
  const validation={pre:{meanLoss:.75,epochs:Array(50).fill(20)},post:{meanLoss:.6,epochs:Array(50).fill(3)}};
  return structuredClone({schema:'cerbro-encoder-transfer-v1',training,validation,sha256,protocol:cpuReplay.protocol,
    innerReplay:{...cpuReplay,complete:true,verified:{pre:50,post:50},pairedByFold:[10,10,10,10,10]},
    studies:{source:study(graz.sourceTest),graz:study(graz.external),cho:study(cho.external)},fits:100,files:397,
    attribution:'<untrusted>',limitations:'<untrusted>',referenceSha256:{transfer:'1'.repeat(64),cho:'2'.repeat(64)}});
}

test('Current offline scorer files, frozen baselines and protocols match the reader',async()=>{
  const x=fixture();
  const result=await readEncoderFile(new Blob([JSON.stringify(x)]));
  assert.deepEqual(result,inspectEncoder(x));
  assert.deepEqual(Object.values(result.studies).map(x=>[x.participants,x.trials]),[[43,1918],[9,2346],[50,9676]]);
  assert.equal(result.studies.cho.starts.post.min,.6);
  assert.equal(result.pairs,50);
  assert.equal(result.schema,'cerbro-encoder-inspection-v1');
  assert.doesNotMatch(JSON.stringify(result),/untrusted/);
  assert.throws(()=>inspectEncoder(result));
});

test('Reject partial replays, source drift, unexpected fields, invalid counts and incompatible summaries',()=>{
  const cases=[
    r=>{r.fits=99;},r=>{r.files=396;},r=>{r.protocol='x';},r=>{r.training.threads=2;},
    r=>{r.training.source='x';},r=>{r.training.torch='2.8.0';},r=>{r.training.hashes['eeg_encoder.py']='0'.repeat(64);},
    r=>{r.sha256['cho_study.py']='1'.repeat(64);},r=>{r.innerReplay=inventory().cpuReplay;},
    r=>{r.innerReplay.maxAbsoluteError=1e-10;},r=>{r.innerReplay.pairedByFold[0]=9;},
    r=>{r.referenceSha256.cho='<<>>';},r=>{r.referenceSha256.cho=r.referenceSha256.transfer;},
    r=>{r.validation.pre.epochs.pop();},r=>{r.validation.post.epochs[1]=41;},
    r=>{r.validation.post.meanLoss=-.001;},r=>{delete r.studies.source;},r=>{r.studies.extra={};},
    r=>{r.studies.cho.trials++;},r=>{r.studies.graz.participants++;},
    r=>{r.studies.cho.models.spatial.confusion[0]=[2661,2184];},
    r=>{r.studies.source.models.spatial.balancedAccuracy+=.001;},
    r=>{r.studies.source.models.post.confusion[0][0]++;},
    r=>{r.studies.graz.models.pre.above++;},r=>{r.studies.graz.models.post.confusion[1][0]=-1;},
    r=>{r.studies.cho.models.post.bootstrap95=[.7,.3];},r=>{r.studies.graz.models.pre.above=NaN;},
    r=>{r.studies.source.differences['post-spatial'].change+=.1;},
    r=>{r.studies.source.differences['post-pre'].bootstrap95=[-2,.1];},
    r=>{r.studies.cho.starts.pre[1]=Infinity;},r=>{r.studies.graz.starts.post.pop();},
    r=>{r.studies.graz.models.post.identifiers=[];},r=>{r.unreviewed='extra';}
  ];
  const valid=fixture();
  for(const edit of cases){
    const r=structuredClone(valid);edit(r);
    assert.throws(()=>inspectEncoder(r),String(edit));
  }
});

test('Invalid or oversize input is never interpreted as a completed evaluation',async()=>{
  let read=false;
  await assert.rejects(readEncoderFile({size:65537,text(){read=true;}}));
  assert.equal(read,false);
  for(const value of ['','{','null','[]','{"__proto__":{}}',JSON.stringify(inventory().cpuReplay)])
    await assert.rejects(readEncoderFile(new Blob([value])));
});

test('combined reader rejects duplicate fields and rounded fractional counts without scanning prose as data',async()=>{
  const input=fixture();
  input.limitations='Untrusted "fits": 100.0000000000000001, "fits": 0 and \\u0065';
  const raw=JSON.stringify(input);
  const inspect=value=>readEncoderFile(new Blob([value]));
  await inspect(raw);
  await inspect(raw.replace('"fits":100','"fits":1.00e2'));
  for (const token of ['"f\\u0069ts":0,"fits":100','"fits":100000000000000000001e-18']) {
    const changed=raw.replace('"fits":100',token);
    assert.notEqual(changed,raw);
    await assert.rejects(inspect(changed));
  }
});

test('constant person scores also fix bootstrap endpoints, while unequal class sizes still allow different means',()=>{
  const input=fixture(), s=input.studies.source, {pre,post}=s.models;
  Object.assign(pre,{balancedAccuracy:1,above:43,below:0,tied:0,confusion:[[971,0],[0,947]],bootstrap95:[1,1]});
  s.differences['post-pre']={change:post.balancedAccuracy-1,bootstrap95:post.bootstrap95.map(x=>x-1)};
  const result=inspectEncoder(input);
  assert.notEqual(result.studies.source.models.post.balancedAccuracy,
    (post.confusion[0][0]/971+post.confusion[1][1]/947)/2);
  pre.bootstrap95[0]=.81;
  assert.throws(()=>inspectEncoder(input));
  pre.bootstrap95=[1,1];
  // With one error, even the smallest eligible denominator cannot cost .1.
  Object.assign(pre,{balancedAccuracy:.9,confusion:[[970,1],[0,947]],bootstrap95:[.8,1]});
  s.differences['post-pre'].change=post.balancedAccuracy-.9;
  assert.throws(()=>inspectEncoder(input));
});

test('The published evaluation passes the same checks as a local report',()=>{
  const {studies,fits,pairs}=inspectEncoder(evaluation);
  assert.deepEqual([fits,pairs],[100,50]);
  const gain=Object.values(studies).map(s=>s.differences['post-spatial'].bootstrap95);
  // The page says it wins on PhysioNet only. Fail if the numbers ever stop supporting that.
  assert.ok(gain[0][0]>0 && gain[1][1]<0 && gain[2][1]<0);
  for (const k of ['graz','cho']) { const [low,high]=studies[k].models.post.bootstrap95; assert.ok(low<.5 && high>.5); }
});
