import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { STATE_REPLAY, makeStateReview } from '../web/lib/state-replay.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=path=>createHash('sha256').update(read(path)).digest('hex');
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-12,actual+' vs '+expected);
const mutate=f=>{
  const copy=structuredClone(STATE_REPLAY);
  f(copy.results.desikan.fmri.forward,copy);
  return copy;
};

test('Evidence binds both archives, software and the published protocol',()=>{
  assert.equal(STATE_REPLAY.protocolCommit,'e9dab37f1ea0c6d6ce12cdf2f20e2125de2e8eef');
  assert.equal(STATE_REPLAY.protocolSha256,hash('docs/STATE-REPLAY-PLAN.md'));
  assert.equal(STATE_REPLAY.runnerSha256,hash('scripts/state_replay.py'));
  const manifest=JSON.parse(read('scripts/connectome.lock.json'));
  for (const atlas of ['desikan','destrieux']) {
    assert.equal(STATE_REPLAY.sourceSha256[atlas],manifest['eeg-fmri_connectomes_'+atlas+'.zip'].sha256);
  }
  assert.equal(STATE_REPLAY.primary,'desikan/fmri/forward/vs/history');
  assert.equal(STATE_REPLAY.people,26);
  assert.equal(STATE_REPLAY.sessions,75);
  assert.equal(STATE_REPLAY.sessions-STATE_REPLAY.withheldSessions,49);
});

test('All sixteen comparisons recompute three gains and preserve paired counts',()=>{
  let primary=0;
  for (const atlas of ['desikan','destrieux']) {
    for (const mode of ['eeg','fmri']) {
      for (const order of ['forward','reverse','scaleUp','scaleDown']) {
        const spec={atlas,mode,order};
        const review=makeStateReview(spec);
        const {mse,vs,comparedWithHistory}=review.result;
        assert.equal(review.schema,'cerbro-state-review-v1');
        assert.deepEqual(review.selection,spec);
        assert.equal(review.edges,atlas==='desikan' ? 2278 : 10878);
        assert.equal(review.coordinates,review.edges*(mode==='eeg' ? 5 : 1));
        assert.equal(review.sourceSha256,STATE_REPLAY.sourceSha256[atlas]);
        assert.deepEqual(review.result,STATE_REPLAY.results[atlas][mode][order]);
        assert.equal(Object.values(comparedWithHistory).reduce((a,b)=>a+b),26);
        if (review.isPrimary) primary++;
        else assert.equal(review.primaryConsistent,null);
        for (const reference of ['history','peers','recent']) {
          const {gain,conditional95}=vs[reference];
          close(gain,1-mse.combined/mse[reference]);
          assert.ok(conditional95[0]<=conditional95[1]);
        }
      }
    }
  }
  assert.equal(primary,1);
});

test('Primary gain clears the conditional lower bound, EEG changes with order',()=>{
  const primary=makeStateReview();
  assert.equal(primary.primaryConsistent,true);
  assert.deepEqual(primary.result.comparedWithHistory,{lower:25,tied:0,higher:1});
  close(primary.result.mse.history,0.033172051712285);
  close(primary.result.mse.combined,0.0278106868683646);
  close(primary.result.vs.history.gain,0.16162294965719182);
  close(primary.result.vs.history.conditional95[0],0.1213576269736072);
  close(primary.result.vs.history.conditional95[1],0.2084387216321922);
  const eeg=makeStateReview({mode:'eeg'}).result.vs.history;
  assert.ok(eeg.gain<0 && eeg.conditional95[1]>0);
  assert.ok(makeStateReview({mode:'eeg',order:'reverse'}).result.vs.history.gain>0);
});

test('Reject unsupported selections and inconsistent comparisons',()=>{
  for (const spec of [{atlas:'constructor'},{order:'__proto__'},{mode:'fmri '},{mode:['eeg']}]) {
    assert.throws(()=>makeStateReview(spec),/Inconsistent/);
  }
  for (const edit of [
    (r,s)=>s.seed++, (r,s)=>s.sessions--, (r,s)=>s.sourceSha256.desikan='x',
    r=>r.comparedWithHistory.lower--, r=>r.meanAbsoluteShift=-1, r=>r.meanShift=NaN,
    r=>r.mse.history=0, r=>r.mse.combined=Infinity, r=>r.vs.history.gain++,
    r=>r.vs.recent.conditional95.reverse(), r=>r.vs.peers.conditional95=[0,2],
    r=>delete r.vs.history
  ]) assert.throws(()=>makeStateReview({},mutate(edit)),/Inconsistent/);
});

test('Export excludes auxiliary rows, is isolated and records reuse limits',()=>{
  const copy=mutate(row=>{
    row.losses=['sensitive'];
    row.mse.individual='sensitive';
    row.vs.history.record='sensitive';
  });
  const review=makeStateReview({person:'sensitive'},copy);
  assert.ok(!JSON.stringify(review).includes('sensitive'));
  assert.ok(review.limitations.some(v=>v.includes('Chronology')));
  assert.ok(review.limitations.some(v=>v.includes('clinical')));
  review.result.vs.history.conditional95[0]=-100;
  assert.ok(makeStateReview({},copy).result.vs.history.conditional95[0]>0);
});
