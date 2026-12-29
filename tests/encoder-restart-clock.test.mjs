import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {clockText,clockSha256,reviewTrainingClock,gapReview} from '../web/lib/encoder-restart-clock.mjs';
import {timelineSummary} from '../web/app/js/views/encoder-restart-clock.mjs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const sha=data=>createHash('sha256').update(data).digest('hex');

test('The installed clock preserves the exact normalized observations and operator',async()=>{
  const text=read('docs/EEG-RESUME-TIMES.json'),data=JSON.parse(text);
  assert.equal(clockText(),text);
  assert.equal(sha(text),clockSha256);
  assert.equal(sha(read('scripts/eeg_development_block.py')),data.trainingOperator);
  const clock=await reviewTrainingClock(text);
  assert.equal(clock.spanSeconds,8054);
  assert.equal(clock.rows.length,17);
  assert.equal(clock.rows.at(-1).nextLaunchSeconds,null);
  assert.equal(clock.rows.filter(r=>r.gained===0).length,2);
  assert.equal(clock.settledCost,null);
  assert.equal(clock.objectiveSeconds,null);
  assert.equal(clock.rows.reduce((a,r)=>a+r.gained,0),800);
  assert.equal(clock.rows.reduce((a,r)=>a+r.runSeconds+(r.nextLaunchSeconds??0),0),8054);
  assert.doesNotMatch(text,/\.npz|checkpointEpochs|user|owner|participant|secret|path|password/i);
});

test('Each completion and interruption reconciles with the independently recorded fold inventory',async()=>{
  const r=await reviewTrainingClock();
  const fold=JSON.parse(read('docs/EEG-REBUILD-RESTORE-PROGRESS.json')).folds[4];
  assert.equal(r.rows.at(-1).verifiedEpochs,fold.completedEpochs);
  assert.equal(r.rows.at(-1).finalized,fold.fits);
  assert.equal(r.rows.filter(x=>x.timed).length,fold.timing.blocks);
  assert.equal(r.totalTimed,fold.timing.epochsWithTiming);
  assert.equal(r.noTiming,fold.timing.epochsWithoutTiming);
  assert.equal(r.recordedCpuMillis,fold.timing.recordedCpuMillis);
  assert.equal(r.recordedBlockMillis,fold.timing.summedBlockMillis);
  assert.equal(r.largestRecordedKiB,fold.timing.largestRecordedProcessKiB);
  assert.equal(r.totalTimed,580);
  assert.equal(r.noTiming,220);
  assert.deepEqual(r.rows.filter(x=>!x.timed).map(x=>x.gained),[0,12,0,34,22,8,23,13,67,41]);
  assert.ok(r.rows.every(x=>x.timed ? x.elapsedMillis>0 : x.verificationMillis>0 && x.elapsedMillis===undefined));
});

test('Forced stops, operator requests and scheduled blocks use separate denominators',async()=>{
  const c=await reviewTrainingClock();
  assert.deepEqual(c.killed,{count:8,minimum:70,median:102,maximum:1937,total:2766,savedEpochs:208});
  assert.deepEqual(c.requested,{count:2,minimum:224,median:263.5,maximum:303,total:527,savedEpochs:12});
  assert.deepEqual(c.planned,{count:6,minimum:20,median:73,maximum:119,total:428,savedEpochs:531});
  for(const [kind,t,count] of [['signal-9',69,0],['signal-9',70,1],['signal-9',120,5],
    ['signal-9',300,7],['signal-9',1937,8],['stop-request',300,1],['budget',120,6]]){
    assert.equal(gapReview(c,kind,t).within,count);
    const report=timelineSummary(c,kind,t);
    assert.match(report,new RegExp(count+' / '+gapReview(c,kind,t).count));
    assert.doesNotMatch(report,/NaN|undefined|Infinity/);
  }
  for (const k of ['complete','raw','all','__proto__',null])
    assert.throws(()=>gapReview(c,k,1));
  for (const t of [0,true,-10,10.1,NaN,Infinity,3601,'300'])
    assert.throws(()=>gapReview(c,'signal-9',t));
});

test('Clock never accepts a reworded, replaced or truncated observation',async()=>{
  const t=clockText();
  for(const x of [t.trim(),t.replace('signal-9','budget'),t.replace('"fold": 5','"fold": 3'),t+t,
    t.replace('"objectiveSeconds": null','"objectiveSeconds": 60'),null,{},' '.repeat(16384)])
    await assert.rejects(reviewTrainingClock(x));
});
