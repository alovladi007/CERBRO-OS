import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { reviewDrills, reviewedSet } from '../scripts/replay-drill-audit.mjs';

const read = name => readFileSync(new URL('../docs/' + name, import.meta.url));
const set = read('TEAM-REPLAY-RECEIPTS.json');
const sixPin = 'fe0f1f0790f66042bf7382671da010d7bdffea646f983e80571b7e6013e693e4';
const sevenPin = '403857bebe05819d11aa0ff294feadf637f83dcfdb8823492913045ee15e53ca';
const format = x => Buffer.from(JSON.stringify(x,null,2)+'\n');
const sha = x => createHash('sha256').update(x).digest('hex');
const change = fn => {
  const input = JSON.parse(set);
  const run = input.runs.find(x => x.receipt.method === 'state-donors');
  fn(run.receipt, input);
  run.sha256 = sha(format(run.receipt));
  return format(input);
};
const check = bytes => reviewDrills(bytes,sha(bytes));
const cli = (args,input) => spawnSync(process.execPath,['scripts/replay-drill-audit.mjs',...args],{input,encoding:'utf8'});

test('retained rehearsals and the previous 10-second EEG report agree without counting another study',()=>{
  const out = reviewDrills(set,reviewedSet);
  assert.equal(out.reports,8);
  assert.equal(out.attempts,15);
  assert.equal(out.coverage.length,7);
  assert.equal(out.methodsWithVerifiedReport,6);
  assert.equal(out.coverage.find(r=>r.method==='eeg-integrity').verifiedAfterRetry,2);
  assert.equal(out.runs.filter(x=>x.interruption==='delay-unrecorded').length,2);
  assert.deepEqual(out.methodsWithoutVerifiedReport,['eeg-archive']);
  assert.deepEqual(out.missingRetryEvidence,['eeg-archive']);
  const prior = read('TEAM-REPLAY-INTERRUPTION.json');
  assert.equal(out.runs.find(r=>r.interruption==='10s').sha256,sha(prior));
  assert.equal(out.humanReviews,0);
  assert.equal(out.freshExecutions,0);
  assert.equal(out.billedCost,null);
  assert.equal(out.failures,0);
  const result=cli(['--published']);
  assert.equal(result.status,0);
  assert.deepEqual(JSON.parse(result.stdout),out);
});

test('the CHB retry extends the exact six-report history and adds no new method',()=>{
  const prior = JSON.parse(set);
  prior.runs = prior.runs.slice(0,7);
  const seven = format(prior);
  assert.equal(sha(seven),sevenPin);
  const {receipt,sha256} = prior.runs.pop();
  const earlier = format(prior);
  assert.equal(sha(earlier),sixPin);
  assert.equal(sha256,'6e1e7bc08ab6cbf1de269e43260521b120854a5070542f3ce8a7ce35da6bde17');
  assert.equal(sha(format(receipt)),sha256);
  const before = reviewDrills(earlier,sixPin), after = reviewDrills(seven,sevenPin);
  assert.deepEqual(after.runs.slice(0,6),before.runs);
  assert.equal(before.reports,6);
  assert.equal(before.attempts,11);
  assert.equal(before.methodsWithVerifiedReport,after.methodsWithVerifiedReport);
  assert.deepEqual(before.missingRetryEvidence,['chb-annotations','eeg-archive','epi-motion']);
  assert.deepEqual(after.coverage.find(r=>r.method==='chb-annotations'),{
    method:'chb-annotations',methodPin:prior.runs[0].receipt.methodPin,
    reports:2,attempts:3,verified:2,failures:0,verifiedAfterRetry:1
  });
  const last=after.runs.at(-1);
  assert.equal(last.method,'chb-annotations');
  assert.equal(last.interruption,'250ms');
  assert.equal(last.workerReconnectMillis,50);
  assert.equal(last.submitToResultMillis,953);
  assert.equal(last.interruptedCpuMicros,68167);
  assert.equal(last.restoreMillis,504);
  assert.equal(receipt.humanReview,false);
  assert.equal(receipt.usage.settledCost,null);
});

test('the verified phantom retry extends the exact seven-report history by one method',()=>{
  const prior = JSON.parse(set);
  const {receipt,sha256} = prior.runs.pop();
  const seven = format(prior);
  assert.equal(sha(seven),sevenPin);
  assert.equal(sha256,'76c4aa128101216dc0fa88dd2a7e0c4df407b73ae45e9f44bb3d08fba0e9059a');
  assert.equal(sha(format(receipt)),sha256);
  const before = reviewDrills(seven,sevenPin), after = reviewDrills(set,reviewedSet);
  assert.deepEqual(after.runs.slice(0,7),before.runs);
  assert.equal(before.reports,7);
  assert.equal(before.attempts,13);
  assert.equal(before.methodsWithVerifiedReport,5);
  assert.deepEqual(before.methodsWithoutVerifiedReport,['eeg-archive','epi-motion']);
  assert.deepEqual(before.missingRetryEvidence,['eeg-archive','epi-motion']);
  const other=report=>report.coverage.filter(r=>r.method!=='epi-motion');
  assert.deepEqual(other(after),other(before));
  assert.deepEqual(after.coverage.find(r=>r.method==='epi-motion'),{
    method:'epi-motion',methodPin:receipt.methodPin,reports:1,attempts:2,verified:1,failures:0,verifiedAfterRetry:1
  });
  assert.equal(receipt.method,'epi-motion');
  assert.equal(receipt.setupMillis,6462);
  assert.equal(receipt.usage.firstWaitMillis,18);
  assert.deepEqual(receipt.measurement,{wallMillis:66481,cpuMillis:40701,peakKiB:104316});
  assert.equal(receipt.workerLoginChecks,'passed');
  assert.equal(receipt.restoredReceiptMatches,true);
  assert.equal(receipt.humanReview,false);
  assert.equal(receipt.usage.settledCost,null);
});

test('changing counts, references, login outcome or review identity fails even with fresh outer hashes',()=>{
  for (const edit of [
    r=>r.method='eeg-integrity', r=>r.methodPin='f'.repeat(64), r=>r.state='queued',
    r=>r.attempts=1, r=>r.decision='accept', r=>r.humanReview=true,
    r=>r.generatedTeam=false, r=>r.restoredReceiptMatches=false, r=>r.workerLoginChecks='failed',
    r=>r.failure='memory', r=>r.interruptAfterMillis=10000, r=>delete r.interruptAfterMillis,
    r=>r.interruptionRequested=1, r=>r.workerReconnectMillis=null,r=>r.measurement.wallMillis=r.submitToResultMillis,
    r=>r.usage.interruptedCpuMicros=r.usage.attemptCpuMicros+1, r=>r.usage.firstWaitMillis=-1,
    r=>r.usage.settledCost=0, r=>r.restoreMillis=2.5,r=>r.measurement.peakKiB=null,
    r=>r.usage.worker='test',r=>r.identity='generated', r=>r.measurement.hidden=true,
    (_,d)=>d.runs.push(d.runs.at(-1)), (_,d)=>d.runs[0].sha256='0'.repeat(64),
    (_,d)=>d.runs.length=0, (_,d)=>d.runs[0].receipt.setupMillis++,
    (_,d)=>{d.runs[0].receipt.setupMillis++;d.runs[0].sha256=sha(format(d.runs[0].receipt));}
  ]) assert.throws(()=>check(change(edit)),String(edit));
});

test('a restored failure remains visible and contributes no verified method or replay time',()=>{
  const failed=change(r=>{r.state='failed';r.failure='mismatch';r.measurement=null;r.decision=null;});
  const result=cli(['--expect-set',sha(failed)],failed);
  assert.equal(result.status,2,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.equal(report.failures,1);
  assert.equal(report.reports,8);
  assert.equal(report.methodsWithVerifiedReport,5);
  assert.ok(report.methodsWithoutVerifiedReport.includes('state-donors'));
  assert.equal(report.runs.find(r=>r.method==='state-donors').failure,'mismatch');
  assert.throws(()=>check(change(r=>{r.state='failed';r.failure='source';})));
});

test('receipt contents cannot leak into diagnostics on malformed or unpinned input',()=>{
  const text = set.toString('utf8');
  const dup = Buffer.from(text.replace('"attempts": 1','"attempts": 2, "attempts": 1'));
  assert.throws(()=>check(dup));
  assert.throws(()=>reviewDrills(set,'0'.repeat(64)));
  assert.throws(()=>check(Buffer.alloc(262145)));
  const bad = change(r=>r.path='do-not-display');
  for (const [args,input] of [[['--published','extra'],undefined],[['--expect-set',sha(bad)],bad],
    [['--expect-set',sha(dup)],dup],[['--expect-set',sha(set)],Buffer.from(text.trim())]]) {
    const run=cli(args,input);
    assert.equal(run.status,1);
    assert.equal(run.stdout,'');
    assert.doesNotMatch(run.stderr,/do-not-display|mismatch| at /);
  }
});
