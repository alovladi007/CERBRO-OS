import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { freezeDevice,qualifyDevice,forgetDevice,verifyDeviceReceipt } from '../web/lib/device-qualification.mjs';
import { createRun } from '../web/app/js/provenance.mjs';

// Entirely synthetic instruments, identities and data. No hardware observations.
const close=(value,expected,tol=1e-10)=>assert.ok(Math.abs(value-expected)<tol,value+' vs '+expected);
const utc=n=>new Date(Date.UTC(2024,0,1,0,0,n)).toISOString();
const checksum=s=>createHash('sha256').update(s).digest('hex');

function generated() {
  const equipment={
    device:{model:'private-device',serial:'private-hardware-001',firmware:'private-v1'},
    reference:{model:'private-source',serial:'private-ref-002',firmware:'private-v2',
      certificate:'private-certificate',calibratedAt:utc(0),expiresAt:utc(180)},
    settings:{sampleHz:10,referenceUnit:'µV',measuredUnit:'mV',gain:1,
      filters:'private-no-filter',montage:'private-bipolar'}
  };
  const spec={peakUv:.25,rmsUv:.24,trendUvPerSecond:.18,minCalibrationSpanUv:10,
    minSpanFraction:.5,maxOffsetUv:3};
  const plan={origin:'synthetic',equipment,approvedAt:utc(2),minSamples:20,limitSource:'private-spec',
    timingLimits:{maxStepErrorMs:.02,maxPairSkewMs:1,maxClockPpm:100,
      maxTriggerDelayMs:.5,maxTriggerResidualMs:.1,minMarkerCoverage:.8},
    channels:[
      {...spec,reference:'private-x',measured:'private-A',gainRange:[1.8,2.2]},
      {...spec,reference:'private-y',measured:'private-B',gainRange:[-3.1,-2.9]}
    ]};
  function sample(phase,started,bias,operator) {
    const reference={unit:'uV',channels:['private-x','private-y'],rows:[]};
    const measured={unit:'mV',channels:['private-B','private-A'],rows:[]};
    for(let i=0;i<21;i++){
      const x=(i-10)*(phase==='train'?1:.8);
      const y=((i*5)%21-10)*(phase==='train'?1:.8);
      reference.rows.push([100*i,x,y]);
      measured.rows.push([100*i+.125,(-3*y+2-bias)/1000,(2*x+1+bias)/1000]);
    }
    return {session:'private-'+phase,operator:'private-'+operator,startedAt:utc(started),
      sourceSha256:checksum('private-synthetic-'+phase),equipment:structuredClone(equipment),
      markers:[100,1000,1900].map((x,i)=>['private-pulse'+i,x,x+.125]),reference,measured};
  }
  return {registration:{schema:'cerebro-bench-private-v1',plan,
    calibration:sample('train',10,0,'builder'),validation:sample('validate',20,.005,'builder'),
    frozenAt:utc(30)},runs:[sample('hold',40,.01,'builder'),sample('repeat',60,.02,'reviewer')]};
}

async function qualifyExample(input) {
  const handle=await freezeDevice(input.registration);
  try {return await qualifyDevice(handle,input.runs);}
  finally {forgetDevice(handle);}
}

test('Two signed affine channels, voltage scales, reversed column order and a later operator',async()=>{
  const {registration,runs}=generated();
  const handle=await freezeDevice(registration);
  assert.equal(handle.ready,true);
  for(const [row,gain,offset] of [[handle.calibration.channels[0],2,1],[handle.calibration.channels[1],-3,2]]){
    close(row.gain,gain);
    close(row.offsetUv,offset);
  }
  const review=await qualifyDevice(handle,runs);
  assert.equal(review.origin,'synthetic');
  assert.equal(review.qualificationClaim,false);
  assert.equal(review.hardwareVerified,false);
  assert.equal(review.withinLimits,true);
  assert.equal(review.comparison.repeatStatus,'different-operator-declared');
  assert.equal(review.comparison.pattern,'no-exceedance');
  assert.equal(review.comparison.eligibleDeclaredRepeat,true);
  assert.deepEqual(review.comparison.signals[0].overlap,{both:0,either:0,jaccard:null});
  close(review.comparison.signals[0].meanResidualChangeUv,.01);
  close(review.results[0].channels[0].rmsUv,.01);
  close(review.results[1].channels[1].meanResidualUv,-.02);
  close(review.results[0].timing.trigger.medianDelayMs,.125);
  assert.equal(forgetDevice(handle),true);
  await assert.rejects(qualifyDevice(handle,runs),/live/);
});

test('Same-criterion repeats retain both failures and exact index overlap without traces',async()=>{
  const input=generated();
  for(const i of [4,5,6]) input.runs[0].measured.rows[i][2]+=.0005;
  for(const i of [5,6,7]) input.runs[1].measured.rows[i][2]+=.0004;
  const report=await qualifyExample(input);
  assert.equal(report.withinLimits,false);
  assert.deepEqual(report.results.map(r=>r.withinLimits),[false,false]);
  assert.deepEqual(report.comparison.shared,['channel-1/peak']);
  assert.equal(report.comparison.pattern,'same-criterion-exceeded');
  assert.deepEqual(report.comparison.signals[0].overlap,{both:2,either:4,jaccard:.5});
  const channel=report.results[0].channels[0];
  assert.deepEqual([channel.overPeak,channel.failed,channel.firstFailure,channel.lastFailure],[3,3,4,6]);
  close(channel.peakUv,.51);
  assert.deepEqual(await verifyDeviceReceipt(input.registration,input.runs,report),report);
  input.runs[1].reference.rows[0][1]+=.01;
  const altered=await qualifyExample(input);
  assert.equal(altered.comparison.signals[0].overlap,null);
  assert.ok(altered.comparison.signals[1].sameStimulusGrid);
});

test('Drift can exceed its own frozen criterion while every peak stays within limits',async()=>{
  const input=generated();
  for(const [j,record] of input.runs.entries()) for(const [i,row] of record.measured.rows.entries())
    row[2]+=(i-10)*(j===0?.022:-.022)/1000;
  const report=await qualifyExample(input);
  assert.equal(report.withinLimits,false);
  assert.deepEqual(report.comparison.first,['channel-1/positive-trend']);
  assert.deepEqual(report.comparison.second,['channel-1/negative-trend']);
  assert.equal(report.comparison.pattern,'different-criteria');
  const ch=report.results[0].channels[0];
  close(ch.trendUvPerSecond,.22);
  close(ch.detrendedRmsUv,0);
  close(report.comparison.signals[0].trendChangeUvPerSecond,-.44);
  assert.equal(ch.failed,0);
  assert.equal(ch.firstFailure,null);
  assert.equal(ch.lastFailure,null);
  assert.ok(ch.rmsUv>.12 && ch.peakUv<.25);
});

test('Timing failures retain their own errors and cannot masquerade as signal drift',async()=>{
  const input=generated();
  input.runs[0].measured.rows.splice(11,1);
  input.runs[1].markers[1][2]+=.6;
  const report=await qualifyExample(input);
  assert.equal(report.withinLimits,false);
  assert.ok(report.comparison.first.includes('clock/sample-count'));
  assert.ok(report.comparison.second.includes('clock/trigger-delay'));
  assert.ok(report.comparison.second.includes('clock/trigger-residual'));
  assert.ok(report.results.every(r=>r.channels===null));
  assert.equal(report.comparison.bothSignalsScored,false);
  assert.equal(report.comparison.signals,null);
});

test('Calibrated range and adequate excitation are independent of residual error',async()=>{
  const input=generated();
  input.runs[0].reference.rows[1][1]=12;
  input.runs[0].measured.rows[1][2]=.025;
  for(const row of input.runs[1].reference.rows) row[1]=0;
  for(const row of input.runs[1].measured.rows) row[2]=.001;
  const report=await qualifyExample(input);
  assert.deepEqual(report.comparison.first,['channel-1/range']);
  assert.deepEqual(report.comparison.second,['channel-1/excitation']);
  assert.equal(report.results[0].channels[0].outside,1);
  assert.equal(report.results[1].channels[0].failed,0);
  assert.equal(report.withinLimits,false);
});

test('Same-equipment repeats are retained and independence remains a separate question',async()=>{
  const input=generated();
  const handle=await freezeDevice(input.registration);
  const single=await qualifyDevice(handle,input.runs.slice(0,1));
  assert.equal(single.comparison.repeatStatus,'single-session');
  assert.equal(single.comparison.signals,null);
  assert.equal(single.comparison.eligibleDeclaredRepeat,false);
  input.runs[1].operator='PRIVATE-BUILDER';
  const same=await qualifyDevice(handle,input.runs);
  assert.ok(same.withinLimits);
  assert.equal(same.comparison.repeatStatus,'same-team-repeat');
  assert.equal(same.comparison.eligibleDeclaredRepeat,false);
  input.runs[1].operator='private-other';
  input.runs[1].measured=structuredClone(input.runs[0].measured);
  const copy=await qualifyDevice(handle,input.runs);
  assert.ok(copy.withinLimits);
  assert.equal(copy.comparison.repeatStatus,'duplicate-measured-content');
  assert.equal(copy.comparison.eligibleDeclaredRepeat,false);
  forgetDevice(handle);
});

test('Failed fitting or validation freezes no usable revision but leaves diagnostics',async()=>{
  for(const [edit,expected] of [
    [r=>r.plan.channels[0].minCalibrationSpanUv=25,'calibration'],
    [r=>r.plan.channels[0].gainRange=[3,5],'calibration'],
    [r=>r.plan.channels[1].maxOffsetUv=1,'calibration'],
    [r=>r.calibration.markers[0][2]+=.7,'calibration'],
    [r=>r.validation.measured.rows[7][2]+=.01,'validation'],
    [r=>r.validation.measured.rows.splice(2,1),'validation'],
    [r=>r.plan.channels[0].rmsUv=.003,'validation'],
    [r=>r.validation.measured=structuredClone(r.calibration.measured),'duplicate-measured-content']
  ]){
    const input=generated();
    edit(input.registration);
    const handle=await freezeDevice(input.registration);
    assert.equal(handle.ready,false);
    assert.ok(handle.blocked.includes(expected));
    await assert.rejects(qualifyDevice(handle,input.runs),/live/);
  }
});

test('Instrument changes, invalid time order, reused source files and relabeled captures are rejected',async()=>{
  const {registration,runs}=generated();
  const handle=await freezeDevice(registration);
  for(const change of [
    x=>x.equipment.device.serial='private-different',x=>x.equipment.device.firmware='new',
    x=>x.equipment.reference.certificate='replaced',x=>x.equipment.settings.filters='different',
    x=>x.equipment.settings.gain=3,x=>x.equipment.settings.montage='other',
    x=>x.measured.unit='uV',x=>x.reference.unit='mv',x=>x.measured.channels.reverse().pop(),
    x=>x.operator='',x=>x.session='PRIVATE-TRAIN',x=>x.session='private-validate',
    x=>x.sourceSha256=registration.validation.sourceSha256,x=>x.startedAt=utc(28),
    x=>x.startedAt=utc(178),x=>x.startedAt='2024-02-31T02:12:12.125Z',x=>x.startedAt='later',
    x=>x.reference.rows[3][1]=NaN,x=>x.measured.rows[2].push(0),x=>x.measured.rows[3][1]=1e12,
    x=>x.extra='unknown'
  ]) {
    const copy=structuredClone(runs);
    change(copy[0]);
    await assert.rejects(qualifyDevice(handle,copy));
  }
  for(const change of [x=>x[1].startedAt=utc(41),x=>x[1].sourceSha256=x[0].sourceSha256,
    x=>x[1].session=x[0].session,x=>x.reverse(),x=>x.push(x[0]),x=>x.length=0]){
    const copy=structuredClone(runs);
    change(copy);
    await assert.rejects(qualifyDevice(handle,copy));
  }
  forgetDevice(handle);
});

test('Strict plan validation refuses mutable timing, ambiguous gain, unsupported units or missing provenance',async()=>{
  for(const change of [
    x=>x.schema='changed',x=>x.plan.origin='confirmed-real',x=>x.plan.approvedAt=utc(11),
    x=>x.frozenAt=utc(21),x=>x.calibration.session=x.validation.session,
    x=>x.plan.channels[0].peakUv=-1,x=>x.plan.channels[0].gainRange=[-1,1],
    x=>x.plan.channels[1].reference=x.plan.channels[0].reference,
    x=>x.plan.channels[0].minSpanFraction=0,x=>x.plan.equipment.settings.referenceUnit='Ohm',
    x=>x.plan.equipment.reference.serial='',x=>x.plan.equipment.reference.expiresAt=utc(12),
    x=>delete x.plan.limitSource,x=>x.plan.minSamples=1,x=>x.plan.timingLimits.maxStepErrorMs=55,
    x=>x.plan.approvedAt=utc(31),x=>x.plan.origin='unverified',x=>x.plan.extra='hidden'
  ]) {
    const {registration}=generated();
    change(registration);
    await assert.rejects(freezeDevice(registration));
  }
});

test('Caller edits during asynchronous calibration, scoring and verification cannot change the fit',async()=>{
  const input=generated(), clean=structuredClone(input);
  const waiting=freezeDevice(input.registration);
  input.registration.plan.channels[0].peakUv=55;
  input.registration.validation.measured.rows[0][2]+=1;
  const handle=await waiting;
  handle.limits.channels[0].peakUv=45;
  const pending=qualifyDevice(handle,input.runs);
  input.runs[0].measured.rows[0][2]+=1;
  const report=await pending;
  assert.equal(report.registration.limits.channels[0].peakUv,.25);
  assert.equal(report.withinLimits,true);
  await assert.rejects(qualifyDevice(structuredClone(handle),clean.runs),/live/);
  const verifying=verifyDeviceReceipt(clean.registration,clean.runs,report);
  clean.runs[0].session='changed';
  assert.deepEqual(await verifying,report);
  const pendingClear=qualifyDevice(handle,input.runs);
  forgetDevice(handle);
  await assert.rejects(pendingClear,/cleared/);
});

test('Receipts are randomized and anonymous by default, while a separate packet reproduces all fields',async()=>{
  const {registration,runs}=generated();
  const handle=await freezeDevice(registration);
  const a=await qualifyDevice(handle,runs),b=await qualifyDevice(handle,runs);
  assert.notEqual(a.binding.nonce,b.binding.nonce);
  assert.notEqual(a.binding.commitment,b.binding.commitment);
  assert.deepEqual(a.results,b.results);
  const encoded=JSON.stringify(a);
  for(const text of [encoded,JSON.stringify(handle)]) {
    assert.doesNotMatch(text,/private-|2024-01-01|"rows"|"operator"|"serial"|"firmware"|sourceSha256/);
    for(const record of [registration.calibration,registration.validation,...runs])
      assert.ok(!text.includes(record.sourceSha256));
  }
  const reordered=Object.fromEntries(Object.entries(registration).reverse());
  const saved=Object.fromEntries(Object.entries(JSON.parse(encoded)).reverse());
  assert.deepEqual(await verifyDeviceReceipt(reordered,runs,saved),a);
  for(const change of [
    x=>x.schema='other',x=>x.results[0].channels[0].peakUv+=1,x=>x.qualificationClaim=true,
    x=>x.comparison.pattern='not-a-result',x=>x.registration.limits.channels[1].gainRange[0]=-100,
    x=>x.binding.commitment='a'.repeat(64),x=>x.binding.nonce='broken',x=>x.extra='forged'
  ]){
    const copy=structuredClone(a);
    change(copy);
    await assert.rejects(verifyDeviceReceipt(registration,runs,copy));
  }
  runs[1].operator='private-another';
  await assert.rejects(verifyDeviceReceipt(registration,runs,a),/packet/);
  forgetDevice(handle);
});

test('Optional provenance can use only receipt data and does not require an instrument registry write',async()=>{
  const receipt=await qualifyExample(generated());
  const result={withinLimits:receipt.withinLimits,repeatStatus:receipt.comparison.repeatStatus};
  const log=await createRun('bench-replay',receipt,result,{fingerprintOnly:true,
    methodVersion:receipt.schema,resultData:receipt});
  assert.equal(log.inputSha256,checksum(JSON.stringify(receipt)));
  assert.equal(log.fullResultSha256,log.inputSha256);
  assert.doesNotMatch(JSON.stringify(log),/private-|2024-01-01/);
  for(const name of ['device-qualification','device-timing']) {
    const source=readFileSync(new URL('../web/lib/'+name+'.mjs',import.meta.url),'utf8');
    assert.doesNotMatch(source,/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest/);
  }
});
