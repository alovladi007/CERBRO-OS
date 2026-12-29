// Generated validation inputs. No actual team, invoice or private participant history.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {moduleSource} from '../scripts/pilot-release.mjs';
import {getMethods} from '../server/replay-methods.mjs';
import {pilotSummary} from '../scripts/pilot-measures.mjs';
import {reviewPilot,reviewRelease,expenseString,MAX_BYTES} from '../web/lib/pilot-review.mjs';
import {pilotRelease} from '../web/lib/pilot-release.mjs';

const hash=text=>createHash('sha256').update(text).digest('hex');
const bytes=value=>Buffer.from(JSON.stringify(value));
function window(month,methodName='neonatal-agreement') {
  const date=day=>new Date(Date.UTC(2025,month,day)).toISOString();
  const start=date(1),end=date(20),method=getMethods(methodName)[0];
  const receipts=['verified','failed','cancelled'].map(state=>({
    schema:'cerebro-team-replay-v1',method,id:randomUUID(),revision:1,projectHash:hash('generated fixture'),state,
    attempts:state==='cancelled'?0:1,created:date(2),updated:date(5),review:null,
    failure:state==='failed'?'mismatch':null,result:state==='verified'?{
      fingerprint:method.expected,wallMillis:200+month,peakKiB:1200,cpuMillis:30,python:'3.12.1'}:null}));
  const evidence={start,end,evidenceSha256:hash('example log'),coverage:'complete'};
  return {schema:'cerebro-pilot-window-v1',start,end,submitted:3,receipts,
    submissionsSha256:hash(JSON.stringify(receipts.map(j=>j.id).sort())),setups:null,resumes:null,
    access:{...evidence,exceptions:month},
    cost:{...evidence,basis:'settled-ledger',scope:'compute',currency:'USD',actualMicros:'999999999999999999'}};
}

test('the static release matches original documents, executable locks and all method pins',async()=>{
  assert.equal(moduleSource(),readFileSync(new URL('../web/lib/pilot-release.mjs',import.meta.url),'utf8'));
  const data=await reviewRelease();
  assert.equal(data.replay.usage.interruptedCpuMicros,7044647);
  const read=name=>JSON.parse(readFileSync(new URL('../docs/'+name+'.json',import.meta.url)));
  const {selection,selectionSha256}=read('PRIVATE-SELECTION-25');
  const sorted=o=>Array.isArray(o)?o.map(sorted):o!==null && typeof o==='object'
    ? Object.fromEntries(Object.keys(o).sort().map(k=>[k,sorted(o[k])])) : o;
  assert.equal(hash(JSON.stringify(sorted(selection))),selectionSha256);
  assert.deepEqual(data.firstChecks,read('PRIVATE-QUALIFICATION-25-FIRST'));
  assert.deepEqual(data.checks,read('PRIVATE-QUALIFICATION-25'));
  const sources=read('QUALIFICATION-SOURCES-25').comparisons[0];
  assert.equal(sources.selectionSha256,selectionSha256);
  assert.equal(sources.files['scripts/private_qualification.py'].sha256,selection.runnerSha256);
  assert.equal(sources.files['scripts/qualification.py'].sha256,selection.discoverySha256);
  for(const item of selection.methods)assert.equal(sources.files['tests/'+item.suite+'.py'].sha256,item.testSha256);
  for(const run of [data.firstChecks,data.checks]){
    assert.equal(run.methods.length,25);
    assert.equal(run.selectionSha256,selectionSha256);
    const names=rows=>rows.map(({suite,runtime})=>[suite,runtime]);
    assert.deepEqual(names(run.methods),names(selection.methods));
  }
  const latest=read('PRIVATE-SELECTION-27');
  const records=read('QUALIFICATION-SOURCES-27').comparisons[0];
  assert.deepEqual(data.expanded,read('PRIVATE-QUALIFICATION-27'));
  assert.equal(latest.selectionSha256,records.selectionSha256);
  assert.equal(latest.selectionSha256,hash(JSON.stringify(sorted(latest.selection))));
  assert.equal(data.expanded.selectionSha256,latest.selectionSha256);
  assert.deepEqual(latest.selection.methods.slice(0,25),selection.methods);
  assert.equal(records.files['scripts/private_qualification.py'].sha256,latest.selection.runnerSha256);
  assert.equal(records.files['scripts/qualification.py'].sha256,latest.selection.discoverySha256);
  assert.equal(data.expanded.passed,27);
  for(const [i,item] of latest.selection.methods.entries()){
    assert.equal(records.files['tests/'+item.suite+'.py'].sha256,item.testSha256);
    assert.equal(data.expanded.methods[i].suite,item.suite);
    assert.equal(data.expanded.methods[i].runtime,item.runtime);
  }
  assert.equal(data.firstChecks.passed,24);
  assert.equal(data.checks.passed,25);
  assert.deepEqual(data.methods.map(m=>m.kind),['chb-annotations','eeg-integrity','eeg-archive',
    'neonatal-agreement','epi-motion','state-donors','neonatal-intervals']);
  assert.equal(data.restored.filesCompared,10);
  assert.equal(data.replay.method,'eeg-integrity');
  for(const change of [r=>r.methods.pop(),r=>r.checks.passed--,r=>r.firstChecks.methods.reverse(),r=>r.firstChecks.failed--,r=>r.expanded.methods.pop(),r=>r.restored.independentOperator=true,r=>r.replay.humanReview=true]) {
    const altered=structuredClone(pilotRelease);
    change(altered);
    await assert.rejects(reviewRelease(altered));
  }
});

test('browser and CLI agree on the complete method catalogue, preserve micro amounts and suppress private identifiers',async()=>{
  for(const {kind} of pilotRelease.methods) {
    const current=window(1,kind),previous=window(0,kind);
    const result=await reviewPilot([bytes(current)],[bytes(previous)]);
    assert.deepEqual(result.current,pilotSummary(current));
    assert.deepEqual(result.earlier,pilotSummary(previous));
    assert.equal(result.changes.verifiedChangePP,0);
    assert.equal(result.changes.accessChange,1);
    assert.equal(result.changes.setupMedianChangeMillis,null);
    assert.equal(result.current.observedFailureReasons.mismatch,1);
    const out=JSON.stringify(result);
    for(const value of [current.start,current.receipts[0].id,current.receipts[0].projectHash,
      current.access.evidenceSha256,current.submissionsSha256,current.receipts[0].method.pin])
      assert.ok(!out.includes(value));
    assert.equal(expenseString(result.current.cost.perVerifiedMicros,'USD'),'USD 999999999999.999999');
    assert.equal(expenseString('0','USD'),'USD 0.000000');
    assert.equal(expenseString(null,'USD'),'Unknown');
  }
});

test('receipt samples show no cohort rate and incomplete or mixed windows do not produce completion changes',async()=>{
  const current=window(1),earlier=window(0);
  const data=await reviewPilot(current.receipts.map(bytes));
  assert.ok(data.sample);
  assert.deepEqual(data.current,pilotSummary(current.receipts));
  assert.equal(data.current.failedJobs,null);
  assert.equal(data.current.verifiedCompletion,null);
  assert.equal(data.current.cost,null);
  assert.equal(data.current.observedStates.failed,1);
  const mixed=await reviewPilot([bytes(current)],[bytes(window(0,'eeg-integrity'))]);
  assert.equal(mixed.changes.sameMethods,false);
  assert.equal(mixed.changes.verifiedChangePP,null);
  current.submitted=4;
  current.access.coverage='partial';
  const incomplete=await reviewPilot([bytes(current)],[bytes(earlier)]);
  assert.equal(incomplete.current.cost.perVerifiedMicros,null);
  assert.equal(incomplete.current.missingReceipts,1);
  assert.equal(incomplete.changes.accessChange,null);
  assert.equal(incomplete.changes.verifiedChangePP,null);
  current.submitted=3;
  current.receipts[2].state='queued';
  const open=await reviewPilot([bytes(current)],[bytes(earlier)]);
  assert.equal(open.changes.verifiedChangePP,null);
  assert.equal(open.current.cost.reason,'open-jobs');
});

test('reject stale pins, unknown fields, changed commitments, repeated IDs and malformed local files',async()=>{
  const data=window(1),job=data.receipts[0];
  for(const change of [r=>r.receipts[0].method.expected=hash('new'),r=>r.receipts[0].result.fingerprint=hash('forged'),
    r=>r.receipts[0].method.label='stale',r=>r.receipts[0].person='secret',
    r=>r.receipts[0].id=randomUUID(),r=>r.receipts[1].id=r.receipts[0].id,
    r=>r.receipts[0].created=r.end,r=>r.receipts[0].method.kind='toString',r=>r.cost.actualMicros=10]) {
    const value=structuredClone(data);
    change(value);
    await assert.rejects(reviewPilot([bytes(value)]));
  }
  for(const payload of [[],[bytes([])],[bytes(job),bytes(job)],[bytes(data),bytes(job)],[Buffer.from([255])],
    [Buffer.from('{"id":"bad",'+JSON.stringify(job).slice(1))],[Buffer.alloc(MAX_BYTES+1)],
    [Buffer.from('['.repeat(15)+']'.repeat(15))],[bytes([job]),bytes(data)]])
    await assert.rejects(reviewPilot(payload));
  await assert.rejects(reviewPilot([bytes(data)],[bytes(data)]));
  await assert.rejects(reviewPilot([bytes(job)],[bytes(window(0))]));
  const prior=window(0);
  prior.receipts[1].id=job.id;
  prior.submissionsSha256=hash(JSON.stringify(prior.receipts.map(r=>r.id).sort()));
  await assert.rejects(reviewPilot([bytes(data)],[bytes(prior)]));
});
