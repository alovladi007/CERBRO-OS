import test from 'node:test';
import assert from 'node:assert/strict';
import { benchTrend, inspectBenchTiming, checkClockPlan } from '../web/lib/device-timing.mjs';

const times=Array.from({length:101},(_,i)=>10*i);
const plan={maxStepErrorMs:.01,maxPairSkewMs:1,maxClockPpm:100,maxTriggerDelayMs:1,
  maxTriggerResidualMs:.05,minMarkerCoverage:.75};
const pulses=(offset=0,ppm=0)=>[50,250,500,750,950].map((x,i)=>
  ['event'+i,x,x+offset+ppm*x/1e6]);
const close=(x,y,tol=1e-9)=>assert.ok(Math.abs(x-y)<tol,x+' versus '+y);

test('Synthetic offset and clock drift are kept distinct from nonlinear event jitter',()=>{
  const measured=times.map(t=>.2+t*1.00008);
  const report=inspectBenchTiming(times,measured,pulses(.2,80),100,plan);
  assert.equal(report.withinLimits,true);
  close(report.trigger.relativeDriftPpm,80);
  close(report.measured.periodErrorPpm,80);
  close(report.maxPairSkewMs,.28);
  close(report.trigger.medianDelayMs,.24);
  close(report.trigger.peakAbsDelayMs,.276);
  close(report.trigger.p95AbsDelayMs,.2728);
  close(report.trigger.maxResidualMs,0);
  close(report.trigger.coverage,.9);
  assert.doesNotMatch(JSON.stringify(report),/event\d/);
});

test('Missing measurements remain failures with undefined index pairing',()=>{
  const gap=times.filter((_,i)=>i!==49);
  const timing=inspectBenchTiming(times,gap,pulses(),100,plan);
  assert.equal(timing.withinLimits,false);
  assert.equal(timing.maxPairSkewMs,null);
  assert.deepEqual(timing.violations,['sample-count','measured-step','measured-period']);
  assert.equal(timing.measured.irregularSteps,1);
  assert.equal(timing.measured.maxStepErrorMs,10);
});

test('Offsets, marker curvature and timing drift produce separate audit outcomes',()=>{
  const sync=pulses(-1.5,-200);
  sync[2][2]+=.4;
  const report=inspectBenchTiming(times,times.map(x=>x+2),sync,100,plan);
  assert.deepEqual(report.violations,['sample-skew','marker-drift','trigger-delay','trigger-residual']);
  close(report.trigger.relativeDriftPpm,-200);
  close(report.trigger.maxResidualMs,.32);
  const limited=inspectBenchTiming(times,times,pulses().slice(1,4),100,plan);
  assert.deepEqual(limited.violations,['marker-coverage']);
});

test('Timing boundaries, ill-conditioned series and malformed event pairings',()=>{
  const at=inspectBenchTiming(times,times.map(t=>t+1),pulses(1),100,plan);
  assert.equal(at.withinLimits,true);
  for(const bad of [{...plan,maxPairSkewMs:5},{...plan,minMarkerCoverage:0},
    {...plan,maxClockPpm:Infinity},{...plan,units:'unknown'},{}]) assert.throws(()=>checkClockPlan(100,bad));
  for(const edit of [x=>x[1][0]='EVENT0',x=>x[2][2]=x[1][2],x=>x[2][1]=NaN,x=>x[0][1]=-1,
    x=>x[4][2]=1100,x=>x.length=2,x=>x[0].pop()]){
    const sync=pulses();
    edit(sync);
    assert.throws(()=>inspectBenchTiming(times,times,sync,100,plan));
  }
  for(const bad of [[0,10,10],[0,1,NaN],[0,1],[0,10,86400001]])
    assert.throws(()=>inspectBenchTiming(times,bad,pulses(),100,plan));
  assert.throws(()=>benchTrend([1,1,1],[0,1,2]));
  assert.throws(()=>benchTrend([1,2,3],[0,1,Infinity]));
});
