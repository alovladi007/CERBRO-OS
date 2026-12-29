import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { reviewDrills, reviewedSet } from '../scripts/replay-drill-audit.mjs';
import { verifyDrills, selectDrills } from '../web/lib/replay-drill-review.mjs';
import { drillText, drillPin } from '../web/lib/replay-drill-evidence.mjs';
import { pilotRelease } from '../web/lib/pilot-release.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const bytes=readFileSync(new URL('../docs/TEAM-REPLAY-RECEIPTS.json',import.meta.url));

test('offline set reproduces the command line output exactly and uses all seven method pins',async()=>{
  assert.equal(drillText(),bytes.toString());
  assert.equal(sha(bytes),reviewedSet);
  assert.equal(drillPin,reviewedSet);
  const report=await verifyDrills();
  assert.deepEqual(report,reviewDrills(bytes,reviewedSet));
  const stdout=execFileSync(process.execPath,['scripts/replay-drill-audit.mjs','--published']);
  assert.equal(stdout.toString(),JSON.stringify(report,null,2)+'\n');
  assert.equal(report.coverage.length,7);
  assert.deepEqual(report.coverage.map(r=>r.methodPin),pilotRelease.methods.map(m=>m.pin));
  assert.equal(report.humanReviews,0);
  assert.equal(report.freshExecutions,0);
  assert.equal(report.billedCost,null);
  execFileSync(process.execPath,['scripts/package-replay-drills.mjs','--check']);
});

test('reject an unreadable or changed installed set before showing any totals',async()=>{
  const copy=JSON.parse(drillText());
  copy.runs[0].receipt.restoreMillis++;
  copy.runs[0].sha256=sha(JSON.stringify(copy.runs[0].receipt,null,2)+'\n');
  for(const text of [null,'','\n'+drillText(),drillText().trim(),JSON.stringify(copy,null,2)+'\n','a'.repeat(262145)])
    await assert.rejects(verifyDrills(text),/No checked replay/);
});

test('CPU, attempts, peak and missing timer counts include the earlier EEG drill exactly once',async()=>{
  const result=await verifyDrills();
  const selected=selectDrills(result);
  assert.deepEqual(selected.stats,{attempts:15,interrupted:7,missingDelays:2,
    interruptedCpuMicros:7571383,attemptCpuMicros:245312845,peakAttemptKiB:183440});
  const example=sha(JSON.stringify(pilotRelease.replay,null,2)+'\n');
  assert.equal(selected.runs.filter(r=>r.sha256===example).length,1);
  const eeg=selectDrills(result,'eeg-integrity');
  assert.equal(eeg.stats.attempts,4);
  assert.equal(eeg.stats.interrupted,2);
  assert.equal(eeg.stats.missingDelays,1);
  assert.equal(eeg.stats.interruptedCpuMicros,337+7044647);
  assert.equal(eeg.stats.attemptCpuMicros,76134876+104876737);
  assert.ok(eeg.runs.every(r=>r.method==='eeg-integrity'));
});

test('no evidence stays unmeasured and a missing method cannot become a zero-duration experiment',async()=>{
  const report=await verifyDrills();
  const {stats,runs}=selectDrills(report,'eeg-archive');
  assert.equal(stats,null);
  assert.deepEqual(runs,[]);
  for(const m of ['constructor','unknown','toString',null,1])
    assert.throws(()=>selectDrills(report,m));
  report.coverage[0].attempts++;
  assert.throws(()=>selectDrills(report));
});

test('phantom measurements cover only the completed drill and its interrupted first attempt',async()=>{
  const report=await verifyDrills();
  const {stats,runs}=selectDrills(report,'epi-motion');
  assert.equal(runs.length,1);
  assert.equal(runs[0].interruption,'250ms');
  assert.equal(runs[0].workerReconnectMillis,136);
  assert.equal(runs[0].submitToResultMillis,67129);
  assert.equal(runs[0].restoreMillis,617);
  assert.deepEqual(stats,{attempts:2,interrupted:1,missingDelays:0,
    interruptedCpuMicros:83625,attemptCpuMicros:42008480,peakAttemptKiB:105104});
  const all=selectDrills(report).stats;
  assert.equal(all.attemptCpuMicros-stats.attemptCpuMicros,203304365);
  assert.equal(all.interruptedCpuMicros-stats.interruptedCpuMicros,7487758);
});

test('CHB-MIT records one successful standalone run and one interruption with verified retry',async()=>{
  const {stats,runs}=selectDrills(await verifyDrills(),'chb-annotations');
  assert.deepEqual(runs.map(r=>r.interruption),['none','250ms']);
  assert.equal(stats.attempts,3);
  assert.equal(stats.interrupted,1);
  assert.equal(stats.missingDelays,0);
  assert.equal(stats.interruptedCpuMicros,68167);
  assert.equal(stats.attemptCpuMicros,359076+372797);
  assert.equal(runs[0].workerReconnectMillis,null);
  assert.equal(runs[1].workerReconnectMillis,50);
  assert.equal(runs[1].restoreMillis,504);
});
