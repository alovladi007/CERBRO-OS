import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {inspectProgress,startsFor,worklist} from '../web/lib/encoder-progress.mjs';
import {developmentLock} from '../web/lib/encoder-cohort-lock.mjs';
import {inspectCohorts} from '../web/lib/encoder-cohort.mjs';
import {cohortPanel} from '../web/app/js/views/encoder-cohort.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex');
const script=name=>hash(readFileSync(new URL('../scripts/eeg_development_'+name+'.py',import.meta.url)));
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x && typeof x==='object'?
  '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const encode=x=>canonical({...x,sha256:hash(canonical(x))})+'\n';
const blob=x=>new Blob([encode(x)]);
function fixture(fits=19,checkpointEpochs=40) {
  const folds=Array.from({length:5},(_,i)=>{
    const last=i===4,n=last?fits:20,s=last?checkpointEpochs:0;
    const ids=Array.from({length:20},(_,j)=>(j%2?'post':'pre')+'-'+(6100+i*10+Math.floor(j/2)));
    const done=n===20;
    return {fold:i+1,fits:n,pairs:Math.floor(n/2),completedEpochs:n*40+s,checkpointEpochs:s,
      missingFits:20-n-Number(s>0),missing:ids.slice(n+Number(s>0)),checkpoint:s?ids[n]:null,
      timing:{blocks:done?1:0,epochsWithTiming:done?800:0,epochsWithoutTiming:done?0:n*40+s,
        recordedCpuMillis:done?100:null,summedBlockMillis:done?180:null,largestRecordedProcessKiB:done?1100:null,
        tailGapEpochs:done?0:n*40+s,sameEpochGaps:0,finalReceipt:done}};
  });
  const timed=fits===20?4000:3200;
  return {schema:'cerebro-development-progress-v1',protocol:'58a79213e8192b7b19ccac95bfa0114fdd422f4c',
    inspectorSha256:script('progress'),joinSha256:script('join'),binding:structuredClone(developmentLock),folds,
    totals:{pre:40+Math.ceil(fits/2),post:40+Math.floor(fits/2),fits:80+fits,pairs:40+Math.floor(fits/2),
      remainingFits:20-fits,remainingPairs:10-Math.floor(fits/2),missingFits:20-fits-Number(checkpointEpochs>0),
      partialFits:Number(checkpointEpochs>0),awaitingFinalization:Number(checkpointEpochs===40),
      finalizedEpochs:3200+40*fits,checkpointEpochs,remainingEpochs:800-40*fits-checkpointEpochs,
      epochsWithTiming:timed,epochsWithoutTiming:3200+40*fits+checkpointEpochs-timed,
      finalReceipts:fits===20?5:4,sameEpochGaps:0,candidateForJoin:fits===20}};
}

test('The unloaded plan never borrows the published fit counts or implies missing files',()=>{
  const pairs=[1,2,3,4,5].flatMap(i=>startsFor(i));
  assert.equal(pairs.length,50);
  assert.equal(new Set(pairs.flatMap(s=>[s.pre.id,s.post.id])).size,100);
  assert.ok(pairs.every(row=>row.paired===null && row.pre.status==='unknown' && row.post.status==='unknown'));
  for (const invalid of [0,6,true,1.2]) assert.throws(()=>startsFor(invalid));
  const markup=cohortPanel();
  for (const id of ['ep-panel','ep-file','ep-fold','ep-clear','ep-export','ec-panel','ec-dev'])
    assert.ok(markup.includes('id="'+id+'"'));
});

test('Terminal checkpoint remains unfinished even at 4,000 epochs',async()=>{
  const data=fixture(),r=await inspectProgress(blob(data));
  assert.equal(r.sha256,hash(canonical(data)));
  assert.equal(r.totals.remainingEpochs,0);
  assert.equal(r.totals.candidateForJoin,false);
  assert.deepEqual(startsFor(5,r).at(-1),{seed:6149,paired:false,
    pre:{id:'pre-6149',status:'finalized'},post:{id:'post-6149',status:'finalize',saved:40}});
  const out=worklist(r);
  assert.deepEqual(out.folds[4].remainingPairs,[6149]);
  assert.deepEqual(out.folds[4].absent,[]);
  assert.equal(out.folds[4].timing.recordedCpuMillis,null);
  assert.doesNotMatch(JSON.stringify(out),/\.npz|\.json|validationLoss|chosen|sourcePath/);
  await assert.rejects(inspectProgress(blob(out)));
  await assert.rejects(inspectCohorts(blob(data),[]));
});

test('A partially trained window, absent counterpart and fully completed candidate stay distinct',async()=>{
  const r=await inspectProgress(blob(fixture(16,6)));
  assert.equal(r.totals.remainingEpochs,154);
  const pair=startsFor(5,r)[8];
  assert.deepEqual(pair.pre,{id:'pre-6148',status:'resume',saved:6});
  assert.equal(pair.post.status,'missing');
  assert.deepEqual(worklist(r).folds[4].absent,['post-6148','pre-6149','post-6149']);
  const complete=await inspectProgress(blob(fixture(20,0)));
  assert.equal(complete.totals.candidateForJoin,true);
  const gap=fixture(20,0);
  Object.assign(gap.folds[0].timing,{blocks:2,sameEpochGaps:1});
  Object.assign(gap.totals,{sameEpochGaps:1,candidateForJoin:false});
  assert.equal((await inspectProgress(blob(gap))).totals.candidateForJoin,false);
});

test('Even resealed files must reconcile the five assignments, timings, sources and totals',async()=>{
  for (const mutate of [
    x=>x.folds.reverse(), x=>x.folds.push(x.folds[0]), x=>x.folds[0].pairs--,
    x=>x.folds[4].missing.push('post-6149'),x=>x.folds[4].checkpoint='pre-6149',
    x=>x.folds[4].checkpointEpochs=41,x=>x.folds[4].checkpointEpochs=true,x=>x.folds[4].fits=19.5,
    x=>x.folds[4].timing.epochsWithoutTiming=799,x=>x.folds[4].timing.largestRecordedProcessKiB=1,
    x=>x.folds[0].timing.finalReceipt=1,x=>x.folds[1].timing.blocks=1001,
    x=>x.folds[0].timing.tailGapEpochs=40,x=>x.folds[0].timing.sameEpochGaps=1,
    x=>x.folds[2].timing.privatePath='/tmp/secret',x=>x.totals.candidateForJoin=true,
    x=>x.totals.awaitingFinalization=0,x=>x.totals.remainingPairs=0,x=>x.binding.versions.torch='later',
    x=>x.binding.sourcesSha256='0'.repeat(64),x=>x.binding.python='3.12.15',x=>x.binding.plan='previous',
    x=>x.joinSha256='1'.repeat(64),x=>x.inspectorSha256='2'.repeat(64),
    x=>x.schema='cerebro-development-join-v1',x=>x.protocol='historical',x=>x.accuracy=0.55]) {
    const value=fixture();
    mutate(value);
    await assert.rejects(inspectProgress(blob(value)));
  }
});

test('Reject duplicate keys, changed formatting, invalid encoding and oversized input',async()=>{
  const text=encode(fixture());
  for (const raw of ['',text.trim(),text+'\n',text.replace('"fits":20','"fits":4,"fits":20'),
      text.replace('"sha256":"','"sha256":"0'),new Uint8Array([255]),' '.repeat(16385)]) {
    await assert.rejects(inspectProgress(new Blob([raw])));
  }
});

import {inspectRecovery} from '../web/lib/encoder-progress.mjs';
function recovery(data) {
  const t=data.totals,blocks=data.folds.reduce((n,r)=>n+r.timing.blocks,0);
  return {schema:'cerebro-eeg-rebuild-restore-v2',
    operatorSha256:hash(readFileSync(new URL('../scripts/eeg_rebuild_restore.py',import.meta.url))),
    inspectorSha256:script('progress'),progressFileSha256:hash(encode(data)),plan:data.binding.plan,
    protocol:data.protocol,scope:'five development folds',completedFits:t.fits,completePairs:t.pairs,
    partialFits:t.partialFits,absentFits:t.missingFits,completedEpochs:t.finalizedEpochs+t.checkpointEpochs,
    epochsWithoutTiming:t.epochsWithoutTiming,filesCompared:blocks+5+t.fits+t.partialFits,
    receiptsCompared:blocks,bindingsCompared:5,encryptedReadback:true,recomputedInventoryMatches:true,
    sourceStable:true,copyStable:true,observerIndependent:null,crossHost:false,durableBackup:false,
    trainingCacheIncluded:false,verifiedLosses:false,scoredPeople:0,trainingEpochsAdded:0,scratchRemoved:true,
    peakKiB:999,elapsedMicros:{source:300,seal:2,readback:100,recheck:110,finalChecks:20,total:532}};
}
const sealFile=row=>new Blob([JSON.stringify(JSON.parse(canonical(row)),null,2)+'\n']);
test('Recovery binds all three exports and does not conflate content and file digests',async()=>{
  for (const data of [fixture(),fixture(13,8),fixture(20,0)]) {
    const row=recovery(data),receipt=sealFile(row);
    const review=await inspectRecovery(blob(data),receipt,blob(data));
    assert.deepEqual(review.receipt,row);
    assert.equal(review.receiptSha256,hash(await receipt.text()));
    assert.notEqual(review.progress.sha256,row.progressFileSha256);
    const changed=structuredClone(data);
    changed.folds[1].timing.summedBlockMillis++;
    await assert.rejects(inspectRecovery(blob(data),receipt,blob(changed)));
    await assert.rejects(inspectRecovery(blob(changed),receipt,blob(changed)));
  }
});
test('Recovery rejects invented outcomes, loose encodings, invalid accounting and timing drift',async()=>{
  const data=fixture(),input=blob(data),row=recovery(data);
  for (const patch of [{completePairs:50},{filesCompared:120},{receiptsCompared:7},{bindingsCompared:4},
    {epochsWithoutTiming:0},{verifiedLosses:true},{scoredPeople:43},{durableBackup:true},
    {observerIndependent:true},{crossHost:true},{operatorSha256:'a'.repeat(64)},{scratchRemoved:false},
    {trainingEpochsAdded:1},{path:'private'},{peakKiB:0},{peakKiB:true},{peakKiB:1.5},
    {elapsedMicros:{...row.elapsedMicros,total:531}},{elapsedMicros:{...row.elapsedMicros,recheck:114,seal:-2}}])
    await assert.rejects(inspectRecovery(input,sealFile({...row,...patch}),input));
  const text=await sealFile(row).text();
  for (const data of [text.trimEnd(),text.replace('{','{\n  "peakKiB": 999,'),'\ufeff'+text,
    ' '.repeat(4096),JSON.stringify(row)+'\n',new Uint8Array([255])])
    await assert.rejects(inspectRecovery(input,new Blob([data]),input));
});

test('The observed December 29 same-host receipt agrees with the single archived inventory',async()=>{
  const read=name=>new Blob([readFileSync(new URL('../docs/EEG-REBUILD-RESTORE-'+name+'.json',import.meta.url))]);
  const progress=read('PROGRESS'),drill=read('RESULTS');
  const checked=await inspectRecovery(progress,drill,progress);
  assert.equal(checked.receiptSha256,'78c1b124b3e099df7af2aca57b16affb75db0d47cda7aa6657829ca49e809dda');
  assert.equal(checked.progress.fileSha256,'27b5fce09ecbda923eac467ec07cc138d0b2311b3901d98be9d5e2848a8e54b9');
  assert.deepEqual(checked.progress.folds.map(r=>[r.fits,r.pairs,r.checkpointEpochs,r.timing.epochsWithoutTiming]),
    [[20,10,0,402],[20,10,0,0],[16,8,18,588],[3,1,17,42],[20,10,0,220]]);
  assert.equal(checked.progress.totals.candidateForJoin,false);
  assert.equal(checked.receipt.filesCompared,97);
  assert.equal(checked.receipt.elapsedMicros.total,4745895);
});
