import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {mkdtempSync,rmSync,writeFileSync,unlinkSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localReview} from '../scripts/oncology_review.mjs';
import {reviewOncology} from '../web/lib/oncology-review.mjs';
import {oncologyFixture, testMask} from './oncology-review-fixture.mjs';

const toFiles = files => files.map(f => new File([f.bytes],f.name));
const run = ({manifest,files}, options) => reviewOncology(JSON.stringify(manifest),toFiles(files),options);
const close = (got,want) => assert.ok(Math.abs(got-want) < 1e-9,got+' versus '+want);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function replaceMask(fixture,index,prediction,bytes) {
  fixture.files[2*index+Number(prediction)].bytes = bytes;
  fixture.manifest.scans[index][prediction?'predictionSha256':'referenceSha256'] = hash(bytes);
}

test('links by code independent of row and file order, includes ties in risk sets, never exports row details', async () => {
  const f = oncologyFixture();
  f.files.reverse();
  f.manifest.scans.reverse();
  f.manifest.molecular.reverse();
  const steps=[];
  const report = await run(f,{onProgress:(done,total) => steps.push([done,total])});
  assert.equal(steps.length,20);
  assert.deepEqual(steps.at(-1),[20,20]);
  const g=report.overall,m=g.segmentation;
  assert.equal(g.people,20);
  assert.equal(g.deaths,4);
  assert.equal(g.censored,4);
  assert.equal(g.observedBeyond,12);
  assert.equal(report.strata.positive.people,10);
  assert.equal(report.strata.negative.people,10);
  assert.deepEqual(g.checkpoints.map(r=>r.atRisk),[20,12,12]);
  for (const row of g.checkpoints) {
    close(row.survival,.8);
    const width=1.959964*Math.sqrt(4/(20*16))/Math.abs(Math.log(.8));
    close(row.interval95[0],.8**Math.exp(width));
    close(row.interval95[1],.8**Math.exp(-width));
  }
  close(m.dice.mean,4/7);
  close(m.iou.mean,.4);
  close(m.sensitivity.mean,.5);
  close(m.precision.mean,2/3);
  close(m.volumeBiasMl.mean,-.001);
  assert.equal(m.dice.interval95,null);
  const output=JSON.stringify(report);
  assert.doesNotMatch(output,/"person"|"p\d+"|"s\d+"|training01|\.nii|entryDay|lastDay|scanDay|referenceSha256/);
  assert.ok(!output.includes(f.manifest.scans[0].referenceSha256));
});

test('end-of-day eligibility counts one reason per person, including late information', async () => {
  const f=oncologyFixture();
  const {outcomes:o,scans:s,molecular:m}=f.manifest;
  o[0].lastDay=o[0].event=null;
  o[1].entryDay=31;
  o[2].event=1; o[2].lastDay=30;
  o[3].lastDay=30;
  m[5].status='unknown'; m[5].availableDay=null;
  m[6].availableDay=31;
  s[8].scanDay=31; s[8].readyDay=31;
  s[9].readyDay=31;
  s[10].readyDay=30; m[10].availableDay=30;
  m.splice(4,1);
  s.splice(7,1);
  f.files.splice(14,2);
  const r=await run(f);
  assert.equal(r.overall.people,10);
  assert.equal(Object.keys(r.excluded).length,10);
  assert.ok(Object.values(r.excluded).every(x=>x===1));
  assert.equal(r.overall.people+Object.values(r.excluded).reduce((a,b)=>a+b),20);
  assert.equal(r.strata,null);
  assert.equal(r.checkedPairs,19);
});

test('preserves elapsed follow-up after shifting every time origin consistently',async () => {
  const f=oncologyFixture(), a=await run(f);
  f.manifest.landmarkDay+=55;
  for (const row of f.manifest.outcomes) {row.entryDay+=55;row.lastDay+=55;}
  for (const row of f.manifest.molecular) row.availableDay+=55;
  for (const row of f.manifest.scans) {row.scanDay+=55;row.readyDay+=55;}
  const b=await run(f);
  assert.deepEqual(a.overall,b.overall);
  assert.deepEqual(a.strata,b.strata);
});

test('does not extrapolate past follow-up or imply certainty at survival boundaries', async () => {
  const f=oncologyFixture();
  for (const o of f.manifest.outcomes) {o.event=0;o.lastDay=75;}
  const r=await run(f);
  assert.equal(r.overall.checkpoints[0].survival,1);
  assert.equal(r.overall.checkpoints[0].interval95,null);
  assert.deepEqual(r.overall.checkpoints[1],{day:60,atRisk:null,survival:null,interval95:null});
  for (const o of f.manifest.outcomes) {o.event=1;o.lastDay=60;}
  const deaths=await run(f);
  assert.equal(deaths.overall.checkpoints[0].survival,0);
  assert.equal(deaths.overall.checkpoints[0].interval95,null);
});

test('balance subjects, exclude undefined overlap and suppress small denominators', async () => {
  const f=oncologyFixture();
  for (let i=0; i<7; i++) {
    replaceMask(f,i,true,testMask(i,true,{empty:true}));
    if (i<6) replaceMask(f,i,false,testMask(i,false,{empty:true}));
  }
  const r=await run(f), g=r.overall.segmentation;
  assert.equal(g.emptyPrediction,7);
  assert.equal(g.emptyReference,6);
  assert.equal(g.bothEmpty,6);
  assert.equal(g.dice.n,14);
  close(g.dice.mean,13/14*4/7);
  assert.ok(g.dice.interval95[0]<g.dice.mean && g.dice.interval95[1]>g.dice.mean);
  assert.equal(r.strata.positive.segmentation.dice.mean,null);
  assert.equal(r.strata.positive.segmentation.dice.interval95,null);
  assert.equal(r.strata.positive.segmentation.precision.n,3);
  assert.equal(r.strata.negative.segmentation.dice.n,10);
  for (const status of ['positive','negative']) {
    for (const key of ['dice','iou','sensitivity','precision']) {
      assert.equal(r.strata[status].segmentation[key].mean,null);
      assert.equal(r.strata[status].segmentation[key].interval95,null);
    }
    assert.notEqual(r.strata[status].segmentation.volumeBiasMl.mean,null);
  }
});

test('withholds the complementary marker checkpoint when one risk set becomes sparse', async () => {
  const f=oncologyFixture();
  for (const i of [4,5]) f.manifest.outcomes[i].lastDay=75;
  const r=await run(f);
  assert.equal(r.overall.checkpoints[1].atRisk,10);
  for (const group of Object.values(r.strata)) {
    assert.equal(group.checkpoints[0].atRisk,10);
    assert.deepEqual(group.checkpoints[1],{day:60,atRisk:null,survival:null,interval95:null});
    assert.deepEqual(group.checkpoints[2],{day:90,atRisk:null,survival:null,interval95:null});
    assert.notEqual(group.segmentation.dice.mean,null);
  }
});

test('checks compressed bytes, mask roles, digest reuse, alignment and extra files', async () => {
  const f=oncologyFixture(10);
  replaceMask(f,0,false,gzipSync(f.files[0].bytes));
  f.files[0].name+='.gz';
  assert.equal((await run(f)).overall.people,10);
  f.files[0].name='s1-reference.nii.gz';
  await assert.rejects(run(f), /duplicate/);
  f.files[0].name='s0-reference.nii.gz';
  f.files.pop();
  await assert.rejects(run(f), /exactly two/);
  const corrupt=oncologyFixture(10);
  corrupt.files[2].bytes[360]=1;
  await assert.rejects(run(corrupt), /digest/);
  const shifted=oncologyFixture(10);
  replaceMask(shifted,0,true,testMask(0,true,{shift:3}));
  await assert.rejects(run(shifted), /grids/);
  const swapped=oncologyFixture(10);
  const first=swapped.files[0].bytes;
  swapped.files[0].bytes=swapped.files[1].bytes;
  swapped.files[1].bytes=first;
  await assert.rejects(run(swapped), /digest/);
});

test('rejects ambiguous links, leakage, impossible dates, invalid event flags and malformed input', async () => {
  for (const edit of [
    x=>x.development.push('p1'), x=>x.development.push('training01'),
    x=>x.molecular.push({...x.molecular[1]}), x=>x.scans[0].person='unknown',
    x=>x.scans[0].scan=x.scans[1].scan, x=>x.scans[0].person=x.scans[1].person,
    x=>x.outcomes[0].person=x.outcomes[1].person, x=>x.outcomes[0].person='P1',
    x=>x.molecular[0].person='orphan', x=>x.scans[0].predictionSha256=x.scans[0].referenceSha256,
    x=>x.scans[0].readyDay=5, x=>{x.scans[0].scanDay=100;x.scans[0].readyDay=110;},
    x=>x.outcomes[0].event=true, x=>x.outcomes[0].event=null, x=>x.outcomes[0].entryDay=999,
    x=>x.outcomes[0].lastDay=5.5, x=>x.molecular[0].status='unknown', x=>x.molecular[0].availableDay=null,
    x=>x.marker='malformed', x=>x.protocolSha256='0', x=>x.landmarkDay=-1,
    x=>x.horizonDays=29, x=>x.origin='mixed', x=>x.outcomes[0].notes='private',
    x=>x.scans[0].scan='../outside', x=>x.scans='bad',
  ]) {
    const f=oncologyFixture(10);
    edit(f.manifest);
    await assert.rejects(run(f));
  }
  const f=oncologyFixture(10);
  const repeated=JSON.stringify(f.manifest).replace('"event":1','"event":1,"event":0');
  await assert.rejects(reviewOncology(repeated,toFiles(f.files)), /Repeated/);
  await assert.rejects(reviewOncology('{',[]), /Invalid JSON/);
  await assert.rejects(run(oncologyFixture(9)), /Fewer than ten/);
});

test('cancellation suppresses publication even after the last checked pair', async () => {
  const controller=new AbortController();
  await assert.rejects(run(oncologyFixture(10),{
    signal:controller.signal,onProgress(done,total){if(done===total)controller.abort();}
  }),error=>error.name==='AbortError');
});


test('offline operator exactly reproduces the in-memory aggregate and rejects symlink substitutions',async () => {
  const root=mkdtempSync(join(tmpdir(),'cerebro-oncology-'));
  const fixture=oncologyFixture(10);
  try {
    writeFileSync(join(root,'manifest.json'),JSON.stringify(fixture.manifest));
    for (const file of fixture.files) writeFileSync(join(root,file.name),file.bytes);
    assert.deepEqual(await localReview(root),await run(fixture));
    const first=join(root,fixture.files[0].name);
    unlinkSync(first);
    symlinkSync(join(root,fixture.files[1].name),first);
    await assert.rejects(localReview(root),/Private input/);
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
});
