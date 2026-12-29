import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {sleepCheckpointText} from '../web/lib/sleep-checkpoint-evidence.mjs';
import {sleepRepeatabilityText} from '../web/lib/sleep-repeatability-evidence.mjs';
import {reconcileSleepRepeatability,repeatabilityComparison,sleepRepeatabilityDigest,
  verifiedSleepRepeatability} from '../web/lib/sleep-repeatability.mjs';
import {mountSleepRepeatability} from '../web/app/js/views/sleep-repeatability.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const checkpoint=JSON.parse(sleepCheckpointText);
const released=JSON.parse(sleepRepeatabilityText);

test('paired receipt, method and links to both older reports match the release',async()=>{
  const r=await verifiedSleepRepeatability();
  assert.deepEqual(r,released);
  const raw=read('docs/SLEEP-REPEATABILITY-RESULTS.json');
  assert.equal(raw.length,3139);
  assert.equal(raw.toString(),sleepRepeatabilityText);
  assert.equal(hash(raw),sleepRepeatabilityDigest);
  for(const [key,file] of Object.entries({planSha256:'docs/SLEEP-REPEATABILITY-PLAN.md',
      codeSha256:'scripts/sleep_repeatability.py',checkpointReceiptSha256:'docs/SLEEP-CHECKPOINT-RESULTS.json',
      checkpointOperatorSha256:'scripts/sleep_checkpoint.py'}))assert.equal(hash(read(file)),r[key]);
  assert.equal(r.agreements,30185);
  assert.equal(r.retained,39835);
  assert.equal(r.checkpointSha256,checkpoint.checkpointSha256);
  assert.equal(r.people,22);
  assert.equal(r.nights,44);
  assert.equal(r.matchedPairs,22);
  assert.equal(r.mismatchedPairs,462);
  assert.doesNotMatch(sleepRepeatabilityText,/ST7\d{2}|[.]edf|nightScores|personId|individualScores|deletionRows/);
});

test('differences use paired intervals and opposite endpoints of the standardization bounds',async()=>{
  const r=await verifiedSleepRepeatability(),s=r.standardized;
  const original=repeatabilityComparison(r),low=repeatabilityComparison(r,'lower'),high=repeatabilityComparison(r,'upper');
  assert.equal(original.contrast.estimate.toFixed(2),'1.03');
  assert.deepEqual(original.contrast.interval.map(x=>x.toFixed(2)),['-0.81','2.92']);
  assert.ok(original.contrast.interval[0]!==original.mismatched.interval[0]-original.matched.interval[1]);
  assert.deepEqual(low,{matched:s.matchedUpper,mismatched:s.mismatchedLower,contrast:s.contrastLower});
  assert.deepEqual(high,{matched:s.matchedLower,mismatched:s.mismatchedUpper,contrast:s.contrastUpper});
  assert.ok(low.contrast.interval[0]<0 && high.contrast.interval[0]>0);
  assert.equal(s.supportedNightStages,219);
  assert.equal(s.supportedPairedStages,109);
  assert.equal(r.deletion.positive,22);
  for(const choice of [original,low,high])
    assert.ok(Math.abs(choice.contrast.estimate-choice.mismatched.estimate+choice.matched.estimate)<1e-10);
  assert.throws(()=>{r.observed.matched.interval[0]=0;});
  assert.throws(()=>repeatabilityComparison(structuredClone(r)));
  for(const key of ['sleepContext','__proto__','W',null])assert.throws(()=>repeatabilityComparison(r,key));
});

test('tampering with byte formatting or either receipt fails closed',async()=>{
  for(const raw of [sleepRepeatabilityText.trim(),sleepRepeatabilityText.replace('823','824'),
      sleepRepeatabilityText.replace('1.032','1.033'),JSON.stringify(released),null])
    await assert.rejects(verifiedSleepRepeatability(raw));
  await assert.rejects(verifiedSleepRepeatability(sleepRepeatabilityText,sleepCheckpointText.replace('199175','199174')));
});

test('semantic checks reject unsupported pair counts, provenance, bounds and deletion signs',()=>{
  assert.equal(reconcileSleepRepeatability(released,checkpoint),true);
  for(const alter of [
    r=>r.people++,r=>r.nights--,r=>r.matchedPairs++,r=>r.mismatchedPairs+=22,
    r=>r.retained--,r=>r.agreements--,r=>r.stages.reverse(),r=>r.bootstrap.seed++,
    r=>r.bootstrap.duplicates='keep repeated codes',r=>r.checkpointSha256='a'.repeat(64),
    r=>r.checkpointReceiptSha256='b'.repeat(64),r=>r.codeSha256='c'.repeat(64),
    r=>r.observed.contrast.estimate*= -1,r=>r.observed.matched.interval.reverse(),
    r=>r.observed.mismatched.estimate=Infinity,r=>r.observed.matched.interval[0]=-1,
    r=>r.standardized.contrastLower.estimate++,r=>r.standardized.supportedNightStages++,
    r=>r.standardized.matchedUpper.interval[0]=0,r=>r.standardized.supportedPairedStages--,
    r=>{r.standardized.matchedUpper.estimate++;r.standardized.contrastLower.estimate--;},
    r=>r.deletion.negative++,r=>r.deletion.minimum=-1,r=>r.deletion.maximum=.6,
    r=>r.deletion.rows=[],r=>r.extra=true
  ]){
    const changed=structuredClone(released);
    alter(changed);
    assert.throws(()=>reconcileSleepRepeatability(changed,checkpoint));
  }
});

test('the paired view distinguishes stage support and deletion stability from uncertainty',async()=>{
  const controls=Object.fromEntries(['basis','status','results','export'].map(id=>['#repeat-'+id,{value:'observed'}]));
  const panel={querySelector:s=>controls[s]};
  await mountSleepRepeatability(panel);
  const select=controls['#repeat-basis'],output=controls['#repeat-results'];
  assert.match(panel.innerHTML,/30,185 of 39,835/);
  assert.match(output.innerHTML,/spans zero/);
  assert.match(output.innerHTML,/22 of 22/);
  assert.match(controls['#repeat-status'].textContent,/\+1.03/);
  for(const [value,result] of [['lower','+0.47'],['upper','+2.24']]){
    select.value=value; select.onchange();
    assert.match(output.innerHTML,/219 of 220/);
    assert.match(output.innerHTML,/109 of 110/);
    assert.ok(controls['#repeat-status'].textContent.includes(result));
    assert.match(output.innerHTML,/Each bootstrap interval belongs to one endpoint/);
    assert.match(output.innerHTML,/lower endpoint’s interval spans zero/);
  }
  select.value='invalid'; select.onchange();
  assert.match(panel.innerHTML,/unavailable/);
  assert.doesNotMatch(panel.innerHTML,/repeat-export/);
});
