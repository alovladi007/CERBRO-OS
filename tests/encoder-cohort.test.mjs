import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evaluation } from '../web/lib/encoder-evaluation.mjs';
import { developmentLock, cohortLock } from '../web/lib/encoder-cohort-lock.mjs';
import { pairedErrors } from '../web/lib/paired-errors.mjs';
import { inspectCohorts } from '../web/lib/encoder-cohort.mjs';
import { renderLinked } from '../web/app/js/views/encoder-cohort.mjs';

// Structural controls use prior published marginals and a feasible extreme
// joint table. They are test fixtures only, never an observed new run.
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const serialize=v=>JSON.stringify(v,null,2)+'\n';
const file=v=>new Blob([serialize(v)]);
const join=()=>structuredClone({
  schema:'cerebro-development-join-v1',binding:developmentLock,
  joinSha256:cohortLock.inputs['scripts/eeg_development_join.py'],
  developmentTrials:2692,developmentPeople:60,protocol:evaluation.protocol,pairs:50,
  pairsByFold:[10,10,10,10,10],verified:{pre:50,post:50},epochs:4000,
  archiveSetSha256:hash('generated empty archive'),torchReplay:{tolerance:1e-12,maxAbsoluteError:0},
  numpyReplay:{tolerance:1e-6,maxAbsoluteError:9e-7},evaluatedTestPeople:0,
  timingsByFold:Array.from({length:5},(_,i)=>({
    blocks:1,epochsWithTiming:800-i,epochsWithoutTiming:i,recordedCpuMillis:1234,
    summedBlockMillis:4567,largestRecordedProcessKiB:1050+i})),
  pre6100:{epochIdentical:true,lossBitsIdentical:true,stateDigestIdentical:true,identicalTensors:21},
});
function score(k='source',d=join()) {
  const study=evaluation.studies[k],joint={};
  for(const key of ['pre','spatial']) {
    const limits=pairedErrors(study.models[key].confusion,study.models.post.confusion);
    joint['post-'+key]={bothCorrect:limits.bothCorrect[0],corrected:limits.corrected[1],
      lost:limits.lost[1],bothWrong:limits.bothWrong[0]};
  }
  return structuredClone({schema:'cerebro-single-cohort-v1',cohort:k,implementation:cohortLock,
    protocol:evaluation.protocol,training:evaluation.training,fits:100,pairedStarts:50,
    developmentSha256:developmentLock.developmentSha256,archiveSetSha256:d.archiveSetSha256,
    developmentReportSha256:hash(serialize(d)),referenceSha256:evaluation.referenceSha256,
    study,joint,resamples:10000,seed:742,
    limitations:'Repeated directional-cue study with known historical results. Intervals condition on the fitted models. No clinical or device validation.'});
}

test('supervisor, training, comparator and join commitments match repository sources',()=>{
  const pins={...cohortLock.inputs,'scripts/eeg_cohort_score.py':cohortLock.supervisor,
    'scripts/eeg_development_block.py':developmentLock.blockSha256,
    'docs/EEG-DEVELOPMENT-REBUILD-PLAN.md':developmentLock.planSha256};
  for(const [path,digest] of Object.entries(pins))
    assert.equal(hash(readFileSync(new URL('../'+path,import.meta.url))),digest,path);
  for(const [name,digest] of Object.entries(evaluation.training.hashes))
    assert.equal(hash(readFileSync(new URL('../scripts/'+name,import.meta.url))),digest,name);
});

test('a development report alone carries missing timing explicitly and has no test results',async()=>{
  const result=await inspectCohorts(file(join()));
  assert.deepEqual(Object.keys(result.studies),[]);
  assert.deepEqual(result.missing,['source','graz','cho']);
  assert.equal(result.development.epochsWithTiming,3990);
  assert.equal(result.development.epochsWithoutTiming,10);
  assert.equal(result.development.peakKiB,1054);
  assert.equal(result.development.recordedCpuMillis,6170);
  const html=renderLinked(result,()=>{throw Error('No test data yet.');});
  assert.match(html,/10 epochs have no timing record/);
  assert.match(html,/No linked results for PhysioNet EEGMMIDB, Graz, Cho/);
});

test('one or more verified cohorts stay separate and retain joint trial counts',async()=>{
  const named=['cho','graz','source'];
  for(let count=1;count<=3;count++) {
    const input=named.slice(0,count).map(k=>file(score(k)));
    const result=await inspectCohorts(file(join()),input);
    assert.deepEqual(Object.keys(result.studies),named.slice(0,count));
    assert.equal(result.missing.length,3-count);
    for(const row of Object.values(result.studies)) {
      assert.equal(row.minusDecember24Points,0);
      assert.equal(row.study.participants,evaluation.studies[row.cohort].participants);
      assert.deepEqual(row.joint,score(row.cohort).joint);
    }
    assert.match(renderLinked(result,()=>'<p>Checked</p>'),/Both correct/);
  }
  await assert.rejects(inspectCohorts(file(join()),[file(score()),file(score())]));
  await assert.rejects(inspectCohorts(file(join()),[1,2,3,4]));
});

test('missing or corrupt development gates block inspection independently of cohort presence',async()=>{
  for (const corrupt of [d=>d.pre6100.identicalTensors--,d=>d.developmentPeople++,
    d=>d.binding.versions.numpy='earlier',d=>d.binding.threadCount=2,d=>d.binding.blockSha256='new',
    d=>d.pairsByFold[1]--,d=>d.torchReplay.maxAbsoluteError=1e-9,d=>d.numpyReplay.maxAbsoluteError=2e-6,
    d=>d.verified.pre++,d=>d.epochs--,d=>d.timingsByFold[0].epochsWithTiming--,
    d=>d.timingsByFold[2].largestRecordedProcessKiB=0,d=>d.evaluatedTestPeople=1,d=>d.privateRows=[]]) {
    const d=join(); corrupt(d); await assert.rejects(inspectCohorts(file(d)),/Unable to verify/);
  }
  for(const f of [new Blob([]),new Blob([new Uint8Array(65537)]),new Blob([new Uint8Array([255])]),
    new Blob(['broken']),null]) await assert.rejects(inspectCohorts(f));
});

test('a report from another join, classifier, cohort or implementation cannot be substituted',async()=>{
  const original=join();
  for(const corrupt of [x=>x.archiveSetSha256=hash('other'),x=>x.protocol='drift',x=>x.resamples--,
    x=>x.seed++,x=>x.training.threads++,x=>x.study.trials++,x=>x.cohort='graz',x=>x.cohort='constructor',
    x=>x.implementation.supervisor=hash('modified'),x=>x.referenceSha256.transfer=hash('other'),
    x=>x.study.models.spatial.bootstrap95[0]+=.000001,x=>x.study.models.post.confusion[0][0]++,
    x=>x.study.differences['post-spatial'].change+=.1,x=>x.study.starts.pre.pop(),
    x=>x.joint['post-pre'].lost++,x=>x.joint['post-spatial'].bothWrong=-1,
    x=>x.joint['post-spatial'].observations=[],x=>x.limitations='<b>private</b>']) {
    const data=score(); corrupt(data);
    await assert.rejects(inspectCohorts(file(original),[file(score('cho')),file(data)]),/Unable to verify/);
  }
  await assert.rejects(inspectCohorts(new Blob([JSON.stringify(original)]),[file(score())]));
});

test('reference tolerances use the encoder participant ordering for the spatial interval',async()=>{
  const shifted=score();
  shifted.study.models.spatial.bootstrap95=[0.5588939899082163,0.6233828590198495];
  await assert.rejects(inspectCohorts(file(join()),[file(shifted)]));
  const close=score();
  close.study.models.spatial.bootstrap95[0]+=5e-13;
  const read=await inspectCohorts(file(join()),[file(close)]);
  assert.equal(read.studies.source.study.participants,43);
  assert.match(read.limits,/independent repetition/);
});

test('ambiguous JSON cannot establish a linked development run, even with a matching byte hash',async()=>{
  const dev=serialize(join()), s=score();
  for (const raw of [
    dev.replace('"epochs": 4000','"epochs": 0, "epochs": 4000'),
    dev.replace('"pre": 50','"pr\\u0065": 3, "pre": 50'),
    dev.replace('"epochs": 4000','"epochs": 4000.00000000000001'),
    dev.replace('"evaluatedTestPeople": 0','"evaluatedTestPeople": 1e-999'),
    '\uFEFF'+dev,
  ]) {
    assert.notEqual(raw,dev);
    await assert.rejects(inspectCohorts(new Blob([raw]),[file({...s,developmentReportSha256:hash(raw)})]));
  }
  const study=serialize(s);
  for (const raw of [
    study.replace('"fits": 100','"fits": 0, "fits": 100'),
    study.replace('"fits": 100','"fits": 100.000000000000000001'),
    study.replace('"seed": 742','"se\\u0065d": 12, "seed": 742'),
  ]) {
    assert.notEqual(raw,study);
    await assert.rejects(inspectCohorts(file(join()),[new Blob([raw])]));
  }
  // Python's exponent spellings and trailing LF must survive hashing intact.
  const python=dev.replace('"tolerance": 0.000001','"tolerance": 1e-06');
  assert.notEqual(python,dev);
  const checked=await inspectCohorts(new Blob([python]),[file({...s,developmentReportSha256:hash(python)})]);
  assert.equal(checked.development.sha256,hash(python));
});

test('a single correction is weighted by one person and the minimum eligible trials on that side',async()=>{
  for (const [cohort,minimum] of [['source',9],['graz',40],['cho',20]]) {
    const s=score(cohort), study=s.study, post=study.models.post;
    const pre=study.models.pre=structuredClone(post);
    pre.confusion[0][0]--; pre.confusion[0][1]++;
    const both=pre.confusion[0][0]+pre.confusion[1][1];
    s.joint['post-pre']={bothCorrect:both,corrected:1,lost:0,bothWrong:study.trials-both-1};
    const change=weight=>{
      pre.balancedAccuracy=post.balancedAccuracy-weight;
      pre.bootstrap95=post.bootstrap95.map(x=>x-weight);
      study.differences['post-pre']={change:weight,bootstrap95:[0,3*weight]};
      return inspectCohorts(file(join()),[file(s)]);
    };
    const limit=1/(2*study.participants*minimum);
    await change(limit);
    await change(limit/2);
    await assert.rejects(change(limit+1e-5));
    if (cohort==='source') await assert.rejects(change(.01));
  }
});

test('one-sided predictions force every person to tie and shift the paired interval exactly',async()=>{
  const s=score(), {pre,post}=s.study.models;
  pre.confusion=[[971,0],[947,0]];
  const [left,right]=post.confusion;
  s.joint['post-pre']={bothCorrect:left[0],corrected:right[1],lost:left[1],bothWrong:right[0]};
  const inspect=()=>inspectCohorts(file(join()),[file(s)]);
  await assert.rejects(inspect());
  Object.assign(pre,{balancedAccuracy:.5,above:0,below:0,tied:43,bootstrap95:[.5,.5]});
  const delta=s.study.differences['post-pre']={change:post.balancedAccuracy-.5,bootstrap95:[.17,.20]};
  await assert.rejects(inspect());
  delta.bootstrap95=post.bootstrap95.map(x=>x-.5);
  await inspect();
  pre.above=1; pre.below=1; pre.tied=41;
  await assert.rejects(inspect());
});

test('unmodified trial hits imply zero changes and paired intervals must be feasible for their shared draws',async()=>{
  const s=score(), study=s.study, post=study.models.post;
  const pre=study.models.pre=structuredClone(post);
  const paired=study.differences['post-pre']={change:0,bootstrap95:[0,0]};
  const both=post.confusion[0][0]+post.confusion[1][1];
  s.joint['post-pre']={bothCorrect:both,corrected:0,lost:0,bothWrong:study.trials-both};
  const inspect=()=>inspectCohorts(file(join()),[file(s)]);
  await inspect();
  paired.bootstrap95=[0,.001]; await assert.rejects(inspect());
  paired.bootstrap95=[0,0];
  pre.balancedAccuracy-=.001; paired.change=.001;
  await assert.rejects(inspect());
  pre.balancedAccuracy=post.balancedAccuracy; paired.change=0;
  pre.above--; pre.below++;
  await assert.rejects(inspect());
  const impossible=score();
  impossible.study.differences['post-pre'].bootstrap95=[.90,.95];
  await assert.rejects(inspectCohorts(file(join()),[file(impossible)]));
});

test('if every observed change is a correction, no participant or resample can lose accuracy',async()=>{
  const s=score();
  for(const key of ['pre','spatial']) {
    const baseline=s.study.models[key], right=baseline.confusion[0][0]+baseline.confusion[1][1];
    s.joint['post-'+key]={bothCorrect:right,corrected:s.study.trials-right,lost:0,bothWrong:0};
    s.study.differences['post-'+key]={change:1-baseline.balancedAccuracy,
      bootstrap95:[1-baseline.bootstrap95[1],1-baseline.bootstrap95[0]]};
  }
  const post=s.study.models.post;
  post.balancedAccuracy=1; post.bootstrap95=[1,1]; post.tied=0;
  post.above=s.study.participants; post.below=0;
  post.confusion=post.confusion.map(([a,b],i)=>i?[0,a+b]:[a+b,0]);
  await inspectCohorts(file(join()),[file(s)]);
  s.study.differences['post-pre'].bootstrap95[0]=-.01;
  await assert.rejects(inspectCohorts(file(join()),[file(s)]));
});
