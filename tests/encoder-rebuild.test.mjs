import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkedRebuild, developmentText, sourceText, developmentDigest, sourceDigest } from '../web/lib/encoder-rebuild.mjs';
import { comparison } from '../web/lib/encoder-comparison.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const close = (a,b)=>assert.ok(Math.abs(a-b)<1e-12);

test('published rebuild and holdout inspection match their original receipt bytes',async()=>{
  const data=await checkedRebuild();
  for (const [path,bytes,pin,report] of [
    ['EEG-DEVELOPMENT-JOIN.json',developmentText,developmentDigest,data.development],
    ['EEG-SOURCE-REPLAY.json',sourceText,sourceDigest,data.source]
  ]) {
    const original=readFileSync(new URL('../docs/'+path,import.meta.url));
    assert.deepEqual(original,Buffer.from(bytes));
    assert.equal(sha(original),pin);
    assert.deepEqual(report,JSON.parse(original));
    assert.ok(Object.isFrozen(report));
  }
  assert.equal(data.source.developmentReportSha256,developmentDigest);
  assert.equal(data.development.archiveSetSha256,data.source.archiveSetSha256);
  assert.equal(data.development.evaluatedTestPeople,0);
  assert.equal(data.source.fits,data.development.verified.pre+data.development.verified.post);
  assert.equal(data.source.pairedStarts,50);
  assert.deepEqual(data.development.pairsByFold,[10,10,10,10,10]);
  assert.equal(data.source.study.participants,43);
  assert.equal(data.source.study.trials,1918);
  assert.deepEqual(data.inspection.missing,['graz','cho']);
  assert.deepEqual(Object.keys(data.inspection.studies),['source']);
  assert.throws(()=>{data.inspection.studies.source.study.models.post.confusion[0][0]++;});
});

test('paired trial counts, historical changes and incomplete timing retain their denominators',async()=>{
  const {inspection,source,development}=await checkedRebuild();
  const row=inspection.studies.source;
  const post=source.study.models.post.balancedAccuracy;
  close(row.minusDecember23Points,100*(post-comparison.cohorts.source.workbench));
  close(row.minusDecember24Points,100*(post-comparison.cohorts.source.main));
  const hits = m=>m.confusion[0][0]+m.confusion[1][1];
  for(const k of ['pre','spatial']){
    const q=source.joint['post-'+k];
    assert.equal(q.corrected-q.lost,hits(source.study.models.post)-hits(source.study.models[k]));
    assert.equal(Object.values(q).reduce((a,b)=>a+b,0),1918);
    close(source.study.differences['post-'+k].change,post-source.study.models[k].balancedAccuracy);
  }
  const d=inspection.development;
  assert.equal(d.epochsWithTiming+d.epochsWithoutTiming,4000);
  assert.ok(d.epochsWithoutTiming>0 && d.epochsWithTiming>0);
  for(const key of ['recordedCpuMillis','summedBlockMillis','epochsWithTiming','epochsWithoutTiming'])
    assert.equal(d[key],development.timingsByFold.reduce((s,v)=>s+v[key],0));
  assert.equal(d.peakKiB,Math.max(...development.timingsByFold.map(v=>v.largestRecordedProcessKiB)));
  assert.ok(d.numpyError<=1e-6 && d.torchError<=1e-12);
});

test('withhold mismatched, reserialized, truncated or replaced reports before displaying any result',async()=>{
  for (const [a,b] of [
    [developmentText,sourceText.trimEnd()],
    [developmentText+' ',sourceText],
    [sourceText,developmentText],
    [developmentText,sourceText.replace('1918','1917')],
    [developmentText,sourceText.replace('source','graz')],
    [developmentText.slice(0,-1),sourceText],
    [developmentText,null],
    ['x'.repeat(32768)+'\n',sourceText]
  ]) await assert.rejects(checkedRebuild(a,b));
});
