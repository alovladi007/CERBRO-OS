import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {neonatalAgreement} from '../web/lib/neonatal-agreement-evidence.mjs';
import {neonatalIntervalsText,neonatalIntervalDigest,neonatalIntervalLinks,neonatalIntervalPlan,
  intervalRules,intervalSelection,reconcileNeonatalIntervals,verifiedNeonatalIntervals} from '../web/lib/neonatal-intervals.mjs';

const digest=raw=>createHash('sha256').update(raw).digest('hex');
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const exact=JSON.parse(neonatalIntervalsText);
const pct=x=>(100*x).toFixed(2);
const ci=x=>[x.value,...x.bootstrap95];

test('ships and exports the exact public two-process aggregate with the frozen sources',async()=>{
  assert.equal(neonatalIntervalsText,await read('docs/NEONATAL-INTERVAL-RESULTS.json'));
  assert.equal(neonatalIntervalDigest,'24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7');
  assert.equal(digest(neonatalIntervalsText),neonatalIntervalDigest);
  assert.equal(digest(await read('scripts/neonatal_intervals.py')),exact.codeSha256);
  for(const [path,hash] of Object.entries(exact.supportingSha256)) assert.equal(digest(await read(path)),hash);
  assert.ok(neonatalIntervalLinks.plan.endsWith(neonatalIntervalPlan+'/docs/NEONATAL-INTERVAL-PLAN.md'));
  assert.ok(neonatalIntervalLinks.aggregate.endsWith('1e65858cd92c7244b051ee98a3f761a15ca8c170/docs/NEONATAL-INTERVAL-RESULTS.json'));
  assert.ok(neonatalIntervalLinks.paper.endsWith('1e65858cd92c7244b051ee98a3f761a15ca8c170/docs/NEONATAL-INTERVAL-RESULTS.md'));
  assert.doesNotMatch(neonatalIntervalsText,/recordingId|clinical_information|\.edf|eventTimes|subjectId|patientId/);
  const r=await verifiedNeonatalIntervals();
  assert.deepEqual(r,exact);
  assert.equal(r.checks.identicalProcesses,2);
  assert.equal(r.priorProtocol,neonatalAgreement.protocol);
  assert.deepEqual(r.files,neonatalAgreement.files);
  for(const [k,v] of Object.entries(neonatalAgreement.coverage)) assert.deepEqual(r.coverage[k],v);
  assert.equal(r.coverage.activeRecordings,57);
  assert.equal(r.coverage.emptyRecordings,22);
  assert.equal(r.coverage.positiveRatings,163713);
  assert.equal(r.fragmentedIntervals,122);
  assert.equal(r.rules.third.unmatchedBreakdown,null);
  assert.throws(()=>{r.rules.third.recordingMean.bootstrap95[0]=0;},TypeError);
});

test('keeps recording means, pooled intervals and shared seconds separate at every rule',async()=>{
  const report=await verifiedNeonatalIntervals();
  assert.deepEqual(Object.keys(intervalRules),['any','third','half']);
  for(const [rule,candidates,trios,matched,unmatched,pooled,interval] of [
    ['any',343,234,702,677,'50.91',['44.78','35.12','54.64']],
    ['third',185,182,546,833,'39.59',['39.83','29.83','50.02']],
    ['half',156,156,468,911,'33.94',['35.29','25.74','44.99']]
  ]) {
    const {result:r,example}=intervalSelection(report,rule);
    assert.equal(r.eligibleCandidates,candidates);
    assert.equal(r.matchedTrios,trios);
    assert.equal(r.matchedIntervals,matched);
    assert.equal(r.unmatchedIntervals,unmatched);
    assert.equal(r.positiveIntervals,1379);
    assert.equal(pct(r.pooledFraction),pooled);
    assert.equal(r.pooledFraction,matched/1379);
    assert.deepEqual(ci(r.recordingMean).map(pct),interval);
    assert.equal(r.recordingMean.defined,57);
    assert.equal(r.recordingMean.undefined,22);
    assert.equal(Object.hasOwn(r,'selectedCommonSeconds'),rule==='third');
    assert.deepEqual(example,rule==='half'?{candidates:0,trios:0,matched:0,total:5}:{candidates:2,trios:1,matched:3,total:5});
    assert.throws(()=>{example.trios=2;},TypeError);
  }
  assert.equal(report.rules.third.selectedCommonSeconds,27722);
  assert.equal(report.rules.third.fractionOfUnanimousTime,27722/39259);
  for(const invalid of [null,0,[],{},'__proto__','primary','half ','toString'])
    assert.throws(()=>intervalSelection(report,invalid),/Inconsistent/);
  assert.deepEqual(report,exact);
});

test('paired reversal contrast stays in percentage points with its own resampled interval',async()=>{
  const r=await verifiedNeonatalIntervals(), {recordingMean:control,differencePoints:delta}=r.control;
  assert.deepEqual(ci(control).map(pct),['3.85','1.68','6.57']);
  assert.deepEqual(ci(delta).map(x=>x.toFixed(2)),['35.98','26.39','45.78']);
  assert.ok(Math.abs(delta.value-100*(r.rules.third.recordingMean.value-control.value))<1e-12);
  assert.notEqual(delta.bootstrap95[0],100*(r.rules.third.recordingMean.bootstrap95[0]-control.bootstrap95[1]));
  assert.deepEqual([r.bootstrap.draws,r.bootstrap.seed,r.bootstrap.unit,r.bootstrap.paired],[10000,79037,'recording',true]);
});

test('structural checks reject source, vote, denominator, sensitivity, suppression and unit drift',()=>{
  assert.equal(reconcileNeonatalIntervals(exact),true);
  for(const edit of [
    r=>r.protocol='future',r=>r.priorProtocol=null,r=>r.codeSha256='',r=>r.supportingSha256['docs/NEONATAL-INTERVAL-PLAN.md']='',
    r=>r.license='CC0',r=>r.files['annotations_2017_A.csv']='old',r=>r.votes[2]--,r=>r.coverage.recordings++,
    r=>r.coverage.complete++,r=>r.coverage.activeRecordings--,r=>r.coverage.emptyRecordings--,r=>r.coverage.positiveRatings--,
    r=>r.coverage.positiveIntervals++,r=>r.coverage.unanimousPositiveSeconds--,r=>r.coverage.missingRatings[2]++,
    r=>r.method.primary='any',r=>r.method.eligibility.third='2I >= U',r=>r.checks.identicalProcesses=1,
    r=>r.checks.verifiedBeforeAndAfter=false,r=>r.checks.sweepAndTimeGrid=false,r=>r.checks.correctedObserverA=false,
    r=>r.bootstrap.seed++,r=>r.bootstrap.draws--,r=>r.bootstrap.unit='interval',r=>r.bootstrap.paired=false,
    r=>r.rules.third.matchedIntervals--,r=>r.rules.any.eligibleCandidates=12,r=>r.rules.half.eligibleCandidates=186,
    r=>r.rules.any.positiveIntervals++,r=>r.rules.any.unmatchedIntervals--,r=>r.rules.half.pooledFraction=.99,
    r=>r.rules.third.unmatchedBreakdown={},r=>r.rules.third.selectedCommonSeconds--,r=>r.rules.third.fractionOfUnanimousTime=.5,
    r=>r.rules.third.recordingMean.defined--,r=>r.rules.half.recordingMean.bootstrap95[1]=.7,
    r=>r.rules.third.recordingMean.bootstrap95.reverse(),r=>r.rules.half.recordingMean.value=.44,
    r=>r.control.differencePoints.value/=100,r=>r.control.differencePoints.bootstrap95[0]=NaN,
    r=>r.control.recordingMean.value=.03,r=>r.control.recordingMean.undefined--,r=>r.fragmentedIntervals=4,
    r=>r.fragmentedIntervals=1380,r=>r.rules.third.events=[],r=>r.rows=[]
  ]) {
    const r=structuredClone(exact);
    edit(r);
    assert.throws(()=>reconcileNeonatalIntervals(r),/Inconsistent/,String(edit));
  }
  const prior=structuredClone(neonatalAgreement);
  prior.coverage.seconds++;
  assert.throws(()=>reconcileNeonatalIntervals(exact,prior));
});

test('unrecoverable recording uncertainty and raw export formatting stay bound to the release fingerprint',async()=>{
  const modified=structuredClone(exact);
  modified.control.differencePoints.bootstrap95[0]+=.005;
  assert.equal(reconcileNeonatalIntervals(modified),true);
  for(const input of [null,{},JSON.stringify(modified),neonatalIntervalsText.trim(),neonatalIntervalsText+' '])
    await assert.rejects(verifiedNeonatalIntervals(neonatalAgreement,input),/Inconsistent/);
});
