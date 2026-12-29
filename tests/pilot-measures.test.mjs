// Synthetic schema fixtures for arithmetic and validation only. These are never pilot results.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, linkSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { getMethods } from '../server/replay-methods.mjs';
import { pilotSummary, published, readPrivate } from '../scripts/pilot-measures.mjs';

const hash = value => createHash('sha256').update('fixture-'+value).digest('hex');
const commitment = jobs => createHash('sha256').update(JSON.stringify(jobs.map(j => j.id).sort())).digest('hex');
const t = seconds => new Date(Date.UTC(2025,0,1)+seconds*1000).toISOString();
function job(state='verified',attempts=1) {
  const method = getMethods('chb-annotations')[0];
  return {schema:'cerebro-team-replay-v1',id:randomUUID(),revision:1,projectHash:hash('project'),method,
    state,attempts,created:t(1),updated:t(90),review:null,failure:state === 'failed' ? 'timeout' : null,
    result:state === 'verified' ? {fingerprint:method.expected,peakKiB:150,cpuMillis:110,wallMillis:120,python:'3.12.5'} : null};
}

function window() {
  const receipts = [job('verified',3),job(),job('failed'),job('failed'),job('cancelled',0)];
  receipts[0].review = {at:t(90),verdict:'investigate',reviewerDeleted:false};
  receipts[1].review = {at:t(90),verdict:'accepted',reviewerDeleted:true};
  receipts[1].result.wallMillis = 220;
  receipts[2].failure = 'mismatch';
  const start = t(0), end = t(100);
  return {schema:'cerebro-pilot-window-v1',start,end,submitted:5,submissionsSha256:commitment(receipts),receipts,
    setups:{planned:4,evidenceSha256:hash('setups'),records:[2,4,null].map(n => ({
      token:randomUUID(),startedAt:t(1),readyAt:n === null ? null : t(1+n)}))},
    resumes:{evidenceSha256:hash('resumes'),records:[
      {job:receipts[0].id,attempt:3,interruptedAt:t(10),resumedAt:t(16)},
      {job:receipts[0].id,attempt:2,interruptedAt:t(3),resumedAt:t(5)}]},
    access:{start,end,evidenceSha256:hash('access'),coverage:'complete',exceptions:0},
    cost:{start,end,evidenceSha256:hash('charges'),basis:'invoice',coverage:'complete',
      scope:'compute',currency:'USD',actualMicros:'1000001'}};
}

test('measured denominators separate completion, mismatches, decisions and elapsed times',()=>{
  const input = window(), out = pilotSummary(input);
  assert.equal(out.verifiedCompletion,2/5);
  assert.equal(out.terminalFraction,1);
  assert.equal(out.failedJobs,2);
  assert.equal(out.observedStates.cancelled,1);
  assert.equal(out.observedFailureReasons.timeout,1);
  assert.deepEqual(out.observedReviews,{accepted:1,investigate:1,unreviewed:0});
  assert.deepEqual(out.comparison,{observed:3,discrepancies:1,discrepancyFraction:1/3});
  assert.equal(out.successfulInvocation.wall.medianMillis,170);
  assert.deepEqual(out.setup,{observations:2,expected:4,missing:2,medianMillis:3000,maxMillis:4000,unfinished:1,unrecorded:1});
  assert.equal(out.resume.medianMillis,4000);
  assert.equal(out.resume.maxMillis,6000);
  assert.equal(out.access.exceptions,0);
  assert.equal(out.cost.perVerifiedMicros,'500001');
  const encoded = JSON.stringify(out);
  for (const secret of [input.receipts[0].id,input.setups.records[1].token,input.cost.evidenceSha256,
    input.receipts[0].projectHash,input.receipts[0].method.expected,t(1),'3.12.5']) assert.ok(!encoded.includes(secret));
});

test('receipt samples cannot establish coverage, finances, setup time or recovery time',()=>{
  const out = pilotSummary(job('queued',2));
  assert.equal(out.resume.expected,1);
  assert.equal(out.resume.missing,1);
  assert.equal(out.resume.waiting,1);
  assert.equal(out.resume.medianMillis,null);
  assert.equal(out.comparison.discrepancies,null);
  for (const key of ['access','cost','setup','submitted','verifiedCompletion','terminalFraction','failedJobs'])
    assert.equal(out[key],null);
  assert.equal(pilotSummary([job(),job('failed')]).observed,2);
  for (const records of [[],[job('running',0)],[job('queued',3)]])
    assert.throws(()=>pilotSummary(records));
});

test('separate EEG scopes retain historical imagery receipt compatibility without crossing pins',()=>{
  const rows = getMethods('eeg-integrity,eeg-archive').map(method => {
    const row = job();
    row.method = method;
    row.result.fingerprint = method.expected;
    return row;
  });
  rows[1].result.wallMillis = 999;
  const report = pilotSummary(rows);
  assert.equal(report.byMethod['eeg-archive'].successfulInvocation.wall.medianMillis,999);
  assert.equal(report.byMethod['eeg-integrity'].successfulInvocation.wall.medianMillis,120);
  rows[0].method.label = 'EEGMMIDB signal quality and routing';
  assert.deepEqual(pilotSummary(rows),report);
  rows[0].method.scope = 'all';
  assert.throws(()=>pilotSummary(rows));
  rows[0].method.scope = 'imagery';
  rows[0].method.pin = rows[1].method.pin;
  assert.throws(()=>pilotSummary(rows));
});

test('cost requires all receipts, final outcomes, complete actual charges and a verified job',()=>{
  const data = window();
  data.submitted++;
  let out = pilotSummary(data);
  assert.equal(out.missingReceipts,1);
  assert.equal(out.verifiedCompletion,null);
  assert.equal(out.failedJobs,null);
  assert.equal(out.cost.reason,'unreconciled-jobs');
  data.submitted--;
  data.cost.coverage = data.access.coverage = 'partial';
  out = pilotSummary(data);
  assert.equal(out.access.exceptions,null);
  assert.equal(out.cost.perVerifiedMicros,null);
  assert.equal(out.cost.reason,'incomplete-expenses');
  data.cost.coverage = 'complete';
  data.cost.actualMicros = '0';
  assert.equal(pilotSummary(data).cost.perVerifiedMicros,'0');
  data.receipts[2] = job('running');
  data.submissionsSha256 = commitment(data.receipts);
  assert.equal(pilotSummary(data).cost.reason,'open-jobs');
  data.receipts = [job('failed')];
  data.submissionsSha256 = commitment(data.receipts);
  data.resumes = null;
  data.submitted = 1;
  assert.equal(pilotSummary(data).cost.reason,'no-verified-jobs');
  data.receipts = [];
  data.submissionsSha256 = commitment(data.receipts);
  data.submitted = 0;
  out = pilotSummary(data);
  assert.equal(out.verifiedCompletion,null);
  assert.equal(out.failedJobs,0);
  assert.equal(out.cost.perVerifiedMicros,null);
});

test('inconsistent, unpinned, duplicated and out-of-window evidence is rejected',()=>{
  const mutations = [
    d => d.receipts[1].id = d.receipts[0].id, d => d.receipts[0].result.fingerprint = hash('other'),
    d => d.receipts[0].method.pin = hash('other'), d => d.receipts[0].method.expected = hash('other'),
    d => d.receipts[0].attempts = 4, d => d.receipts[0].result.wallMillis = -5,
    d => d.receipts[0].review.at = t(95), d => d.receipts[0].result = null,
    d => d.receipts[1].failure = 'source', d => d.receipts[2].failure = 'interrupted',
    d => d.receipts[2].review = d.receipts[0].review, d => d.receipts[2].updated = d.end,
    d => d.receipts[2].created = t(97), d => d.receipts[0].projectText = 'unwanted',
    d => d.submitted = 4, d => d.submissionsSha256 = null, d => d.end = d.start,
    d => d.receipts[1] = job(), d => d.submissionsSha256 = hash('wrong jobs'),
    d => d.setups.records[0].token = d.setups.records[1].token, d => d.setups.records[0].readyAt = d.start,
    d => d.resumes.records[1].resumedAt = t(20), d => d.resumes.records[0].attempt = 2,
    d => d.resumes.records[0].job = randomUUID(), d => d.resumes.records[0].job = d.receipts[1].id,
    d => d.access.start = t(-1), d => d.access.exceptions = -.5, d => d.cost.end = t(99),
    d => d.cost.basis = 'estimate', d => d.cost.actualMicros = '2.5', d => d.cost.actualMicros = 12,
    d => d.cost.evidenceSha256 = '0'.repeat(64), d => d.cost.currency = 'mixed',
  ];
  for (const change of mutations) {
    const data = window();
    change(data);
    assert.throws(()=>pilotSummary(data),String(change));
  }
});

test('status and recovery slots do not imply worker failures or time to resume',()=>{
  const status = {schema:'cerbro-run-status-v1',ledgerSha256:hash('ledger'),completeFits:1,
    completePairs:0,partialFits:1,missingFits:98,remainingEpochs:3957};
  const recovery = {schema:'cerbro-recovery-v1',completed:{schema:'cerbro-fit-audit-v1',
    expected:100,complete:false,protocol:'58a79213e8192b7b19ccac95bfa0114fdd422f4c',
    verified:{pre:1,post:0},pairedByFold:[0,0,0,0,0]},partialFits:1,absentFits:98,
    savedEpochs:3,remainingEpochs:3957};
  const out = pilotSummary(status);
  assert.deepEqual(pilotSummary(recovery),out);
  assert.equal(out.completion,.01);
  for (const key of ['failedJobs','cost','setup','resume','access','replay']) assert.equal(out[key],null);
  assert.throws(()=>pilotSummary({...status,completePairs:1}));
  assert.throws(()=>pilotSummary({...status,remainingEpochs:1}));
  assert.throws(()=>pilotSummary({...recovery,savedEpochs:2}));
});

test('published rebuild and completed evaluation remain separate, each within tolerance',()=>{
  const r = published();
  assert.equal(r.separateTrainingRebuild.numpy.complete,9);
  assert.equal(r.separateTrainingRebuild.cpu.complete,9);
  assert.equal(r.completedEvaluation.complete,100);
  assert.equal(r.completedEvaluation.pairedStarts,50);
  assert.equal(r.completedEvaluation.replay.discrepancies,0);
  assert.equal(r.completedEvaluation.cost,null);
});

test('private local reader rejects duplicate keys, links, public mode and oversized input',t=>{
  const dir = mkdtempSync(join(tmpdir(),'pilot-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,'window.json'), link = join(dir,'other.json');
  const input = window(), json = JSON.stringify(input,null,2);
  writeFileSync(file,json,{mode:0o600});
  assert.deepEqual(readPrivate(file),pilotSummary(input));
  chmodSync(file,0o644);
  assert.throws(()=>readPrivate(file));
  chmodSync(file,0o600);
  chmodSync(dir,0o755);
  assert.throws(()=>readPrivate(file));
  chmodSync(dir,0o700);
  symlinkSync(file,link);
  assert.throws(()=>readPrivate(link));
  rmSync(link);
  linkSync(file,link);
  assert.throws(()=>readPrivate(file));
  rmSync(link);
  for (const bad of [json.replace('"submitted":','"submitt\\u0065d": 3, "submitted":'),
    '{"unterminated',Buffer.from([255]),'['.repeat(500000),Buffer.alloc(2*1024**2+1)]) {
    writeFileSync(file,bad);
    assert.throws(()=>readPrivate(file));
  }
});
