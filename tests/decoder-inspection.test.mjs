import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeGroups,planWindow,configureReplay,traceDiagnostics,replaySummary,MAX_TRACE} from '../web/lib/decoder-inspection.mjs';
import {createEvidence,verifyEvidence} from '../web/lib/replay-evidence.mjs';

const demo=()=>({
  channels:['A1','B2'],unit:'uV',rows:[[0,5,1],[4,-5,-4],[5,3,3],[8,0,6],[13,5,1],[19,1,1],[21,-2,-1]],
  baseline:{version:'one',delaySamples:0,weights:[1,0]},
  candidate:{version:'two',delaySamples:0,weights:[0,1]},tolerance:1
});

test('frame diagnostics, individual peaks and strict comparisons use the same original clock',()=>{
  const t=traceDiagnostics(demo());
  assert.deepEqual(t.spans,[{first:0,last:0,peakIndex:0,peak:4},{first:3,last:4,peakIndex:3,peak:6}]);
  assert.equal(t.worst,3);
  assert.equal(t.sample(1).failed,false);
  assert.equal(t.sample(1).delta,1);
  assert.equal(t.sample(3).delta,6);
  assert.equal(t.minSpacingMs,1);assert.equal(t.maxSpacingMs,6);
  assert.deepEqual(t.excerpt(0,3).samples.map(x=>x.i),[0,1,2]);
  assert.deepEqual(t.excerpt(6,3).samples.map(x=>x.i),[4,5,6]);
  assert.equal(t.excerpt(4).active.delta,-4);
  assert.throws(()=>t.excerpt(0,MAX_TRACE+1));
  assert.throws(()=>t.excerpt(8));
});

test('delay alignment is causal, preserves gaps and anchors at first eligible sample for an event',()=>{
  const d=demo();
  d.candidate.delaySamples=1;d.baseline.delaySamples=2;
  const t=traceDiagnostics(d);
  assert.equal(t.start,2);
  assert.equal(t.result.compared,5);
  assert.equal(t.eventFrame(4.5),null);
  assert.equal(t.eventFrame(5),2);
  assert.equal(t.eventFrame(5.1),3);
  assert.equal(t.eventFrame(21),6);
  assert.equal(t.eventFrame(21.01),null);
  assert.equal(t.eventFrame(null),null);
  assert.throws(()=>t.sample(1));
  assert.deepEqual(t.sample(2),{i:2,ms:5,baseline:5,candidate:-4,delta:-9,baselineSource:0,candidateSource:1,failed:true});
});

test('a common excerpt of one frame is retained and earlier ties use the first sample',()=>{
  const d=demo();
  d.candidate=structuredClone(d.baseline);
  const same=traceDiagnostics(d);
  assert.equal(same.worst,0);
  assert.equal(same.spans.length,0);
  d.candidate.delaySamples=6;
  const t=traceDiagnostics(d);
  assert.deepEqual(t.excerpt(6).samples,[t.sample(6)]);
  assert.equal(t.worst,6);
  assert.equal(t.result.failures,1);
});

test('rate and unit are jointly selected without resampling, order is explicit',()=>{
  const row={unit:'uV',samples:160000,hz:100,samplesPerRecord:1000};
  const h={channels:[{...row,name:'a'},{...row,name:'m',unit:'mV'},{...row,name:'b'},
      {...row,name:'slower',hz:50,samples:80000,samplesPerRecord:500},{...row,name:'u',unit:''}]};
  const g=nativeGroups(h);
  assert.deepEqual(g.map(r=>r.indices),[[0,2],[1],[3]]);
  assert.deepEqual(planWindow(h,g[0],[2,0],159992,8),{channels:['b','a'],start:159992,count:8});
  for(const args of [[[1],0,5],[[2,3],0,2],[[2,2],0,4],[[2],-1,4],[[2],159999,2],[[0],0,100001],[[],0,2],[[0],.5,10]]){
    assert.throws(()=>planWindow(h,g[0],...args));
  }
  const many={...g[0],indices:[0,1,2,3]};
  assert.throws(()=>planWindow(h,many,many.indices,0,60001));
});

test('settings editing leaves loaded settings and labels unchanged through the evidence round trip',async()=>{
  const d=demo(), config=structuredClone(d);
  config.candidate.weights=[-2,1];config.baseline.delaySamples=1;
  const next=configureReplay(d,config);
  config.candidate.weights[0]=500;
  assert.equal(next.candidate.weights[0],-2);
  assert.deepEqual(d,demo());
  const receipt=await createEvidence(next);
  assert.deepEqual((await verifyEvidence(JSON.parse(JSON.stringify(receipt)))).result,traceDiagnostics(next).result);
  const aggregate=replaySummary(receipt.result);
  assert.deepEqual(Object.keys(aggregate),['compared','peak','rms','failures','passed','warmupSkipped','intervals']);
  assert.equal(typeof aggregate.intervals,'number');
  for(const change of [{weights:[1,NaN]},{weights:[5]},{version:' '},{delaySamples:.5},{delaySamples:7}]){
    assert.throws(()=>configureReplay(d,{...d,candidate:{...d.candidate,...change}}));
  }
  assert.throws(()=>configureReplay(d,{...d,tolerance:-1}));
});

test('a late single-sample failure cannot vanish between displayed frames',()=>{
  const d=demo();
  d.rows=Array.from({length:100000},(_,i)=>[i,1,i===87654?4:1]);
  const t=traceDiagnostics(d);
  assert.equal(t.spans.length,1);
  assert.equal(t.excerpt(t.worst).samples.length,MAX_TRACE);
  assert.equal(t.excerpt(t.worst).active.i,87654);
  d.rows[0][0]=NaN;
  assert.throws(()=>traceDiagnostics(d));
});
