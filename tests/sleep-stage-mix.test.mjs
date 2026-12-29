import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {stageMix} from '../web/lib/sleep-stage-mix-evidence.mjs';
import {transitions} from '../web/lib/sleep-transitions-evidence.mjs';
import {telemetry} from '../web/lib/sleep-telemetry-evidence.mjs';
import {reconcileStageMix,stageMixCounts,stageMixDigest,verifiedStageMix} from '../web/lib/sleep-stage-mix.mjs';

test('published stage comparison reuses all original ratings and checks the exact release',async ()=>{
  const report=await verifiedStageMix();
  assert.deepEqual(report,stageMix);
  assert.equal(createHash('sha256').update(JSON.stringify(report)).digest('hex'),stageMixDigest);
  assert.equal(report.people,22);
  assert.equal(report.nights,44);
  assert.equal(report.epochs,39835);
  assert.equal(report.stage.total.changes,4364);
  assert.equal(report.stage.total.stable,34041);
  assert.equal(report.stage.total.unpaired,1430);
  assert.equal(report.stage.total.supported,4361);
  assert.equal(report.stageQuarter.total.supported,4242);
  assert.equal(report.stage.total.supportedNights,44);
  assert.equal(report.stageQuarter.total.supportedNights,44);
  assert.deepEqual([report.crude.crudeExcess,report.stage.estimates.adjustedExcess,report.stageQuarter.estimates.adjustedExcess]
    .map(x=>[x.value,...x.bootstrap95].map(v=>(v*100).toFixed(2))),
    [['21.65','19.28','24.04'],['13.15','9.68','16.65'],['11.42','7.99','14.81']]);
  assert.doesNotMatch(JSON.stringify(report),/\.edf|\.npz|ST7\d\d[12]J|SC4\d\d[12][A-Z]|personId|nightId|predictions/);
});

test('stage selector returns pooled counts and never infers paired estimates from counts',()=>{
  for(const key of ['stage','stageQuarter']) {
    const all=stageMixCounts(stageMix,key);
    assert.equal(all.pooledSupport,all.supported/all.changes);
    assert.notEqual(all.pooledSupport,stageMix[key].estimates.support.value);
    assert.equal(all.adjustedExcess,undefined);
    let total=0;
    for(let i=0;i<5;i++){
      const row=stageMixCounts(stageMix,key,String(i));
      const original=transitions.groups.change.confusion.combined[i];
      assert.equal(row.changes,original.reduce((a,b)=>a+b,0));
      assert.equal(row.changeErrors,row.changes-original[i]);
      total+=row.supported;
    }
    assert.equal(total,all.supported);
  }
  assert.throws(()=>stageMixCounts(stageMix,'unknown'));
  for(const stage of [false,null,'-1','5','1.5','__proto__',0]) assert.throws(()=>stageMixCounts(stageMix,'stage',stage));
});

test('bounds and point estimates use different denominators',()=>{
  const {total,estimates}=stageMix.stage;
  assert.equal(total.supportedErrors,total.changeErrors);
  assert.equal(total.unsupported,3);
  assert.ok(estimates.adjustedExcess.value>estimates.upperBound.value);
  for(const key of ['stage','stageQuarter']) {
    const x=stageMix[key].estimates;
    assert.ok(Math.abs(x.upperBound.value-x.lowerBound.value-(1-x.support.value))<1e-12);
    assert.ok(Math.abs(x.adjustedExcess.value-(stageMix.crude.crudeExcess.value+x.supportShift.value+
      x.weightingShift.value))<1e-12);
  }
});

test('inconsistent stage, error, support, interval and weighting arithmetic is rejected before digest checking',()=>{
  for(const edit of [
    r=>r.stage.total.supportedNights--,r=>r.stage.total.changes++,r=>r.stage.byStage[0].unsupported++,
    r=>r.stage.byStage[1].supportedErrors++,r=>r.stage.byStage.pop(),r=>r.stageQuarter.byStage[0].stableErrors++,
    r=>r.stageQuarter.byStage[1].unpaired++,r=>r.stageQuarter.total.comparators--,
    r=>r.stage.byStage[0].comparatorErrors=-1,r=>r.stage.byStage[0].comparators=1.5,
    r=>r.stageQuarter.total.supportedStrata=0,r=>r.stageQuarter.total.extra=1,
    r=>r.stage.estimates.support.value=.5,r=>r.stage.estimates.adjustedExcess.bootstrap95.reverse(),
    r=>r.stage.estimates.weightingShift.value=0,r=>r.stage.estimates.supportedChangeError.value=0,
    r=>r.stageQuarter.estimates.lowerBound.value=0,r=>r.stageQuarter.estimates.upperBound.bootstrap95[1]=NaN,
    r=>r.stage.estimates.supportedVsAllStable.value=0,r=>r.crude.changeError.value=.25,
    r=>r.bootstrap.seed=819,r=>r.features='0'.repeat(64),r=>r.protocol='0'.repeat(40),
    r=>r.audit.movement++,r=>r.model='eog',r=>r.scope='sleepContext'
  ]) {
    const changed=structuredClone(stageMix);
    edit(changed);
    assert.throws(()=>reconcileStageMix(changed),/published evidence/,String(edit));
  }
  const prior=structuredClone(transitions), study=structuredClone(telemetry);
  prior.groups.change.confusion.combined[2][0]++;
  study.audit.amplitude--;
  assert.throws(()=>reconcileStageMix(stageMix,prior));
  assert.throws(()=>reconcileStageMix(stageMix,transitions,study));
});

test('fingerprint detects changes that pooled arithmetic cannot reveal and isolates asynchronous reads',async ()=>{
  for(const change of [r=>r.stage.estimates.supportShift.bootstrap95[1]+=.001,r=>r.extra='unreviewed',
    r=>r.limits='Changed interpretation']) {
    const edited=structuredClone(stageMix);
    change(edited);
    assert.equal(reconcileStageMix(edited),true);
    await assert.rejects(verifiedStageMix(edited),/published evidence/);
  }
  const report=structuredClone(stageMix), pending=verifiedStageMix(report);
  report.stage.total.supported++;
  const checked=await pending;
  assert.deepEqual(checked,stageMix);
  const copy=stageMixCounts(checked,'stage','0');
  copy.changes=0;
  assert.equal(checked.stage.byStage[0].changes,429);
});
