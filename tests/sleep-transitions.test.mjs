import assert from 'node:assert/strict';
import test from 'node:test';
import { transitions } from '../web/lib/sleep-transitions-evidence.mjs';
import { verifiedTransitions, transitionCell, reconcileTransitions, pooledErrors } from '../web/lib/sleep-transitions.mjs';
import { telemetry } from '../web/lib/sleep-telemetry-evidence.mjs';

test('retained epochs and paired outcomes partition both original full-night models',async()=>{
  const {report,totals:t,pairedByStage:a}=await verifiedTransitions();
  assert.equal(t.change.epochs+t.stable.epochs+t.unpaired.epochs,39835);
  assert.deepEqual(Object.values(t).map(s=>[s.epochs,s.eegErrors,s.combinedErrors]),
    [[4364,1819,1877],[34041,8016,7350],[1430,459,423]]);
  for(const j of [0,1,2,3,4]) for(const [k,name] of report.order.entries()){
    assert.equal(a.stable[j][k]+a.change[j][k]+a.unpaired[j][k],telemetry.scopes.full.paired.stages[j][name]);
  }
  assert.ok(report.effects.change.bootstrap95[1]<0);
  assert.ok(report.effects.stable.bootstrap95[0]>0);
  assert.ok(Math.abs(report.effects.change.value-t.change.netGain)>.005);
  assert.equal(report.effects.changeMinusStable.value.toFixed(5),'-0.03737');
});

test('25 ordered pairs retain direction and treat absent observations as undefined',()=>{
  assert.equal(transitionCell(transitions,1,2).epochs,806);
  assert.equal(transitionCell(transitions,2,1).epochs,336);
  assert.equal(transitionCell(transitions,2,2).epochs,17763);
  assert.equal(transitionCell(transitions,4,3).netGain,null);
  assert.deepEqual(pooledErrors([0,7,1,2]),{epochs:10,bothCorrect:0,corrected:7,lost:1,bothWrong:2,
    eegErrors:9,combinedErrors:3,eegRate:.9,combinedRate:.3,netGain:.6});
  for(const i of [-1,5,null,'1',1.1])assert.throws(()=>transitionCell(transitions,i,1));
  for(const c of [[-1,2,3,4],[1,2,3,.5],[1,2,3],[39835,0,0,1]])assert.throws(()=>pooledErrors(c));
});

test('gaps, paired stage marginals, method direction, parent evidence and private estimates are guarded',async()=>{
  const changes=[
    r=>r.groups.change.epochs++,r=>r.groups.stable.paired.corrected++,
    r=>r.transitions[0][1][0]++,r=>r.transitions[2][2].reverse(),r=>r.order.reverse(),
    r=>r.groups.unpaired.confusion.combined[0].reverse(),
    r=>r.groups.stable.confusion.eeg[1][2]--,r=>r.features='x',
    r=>r.bootstrap.unit='epoch',r=>r.effects.change.value*=-1,
    r=>r.effects.changeMinusStable.bootstrap95.reverse(),r=>r.nights--
  ];
  for(const change of changes) {
    const r=structuredClone(transitions);change(r);
    assert.throws(()=>reconcileTransitions(r));
  }
  const changed=structuredClone(transitions);
  changed.effects.change.bootstrap95[0]+=.0001;
  await assert.rejects(verifiedTransitions(changed),/Inconsistent/);
});
