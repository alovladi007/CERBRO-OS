import test from 'node:test';
import assert from 'node:assert/strict';
import { accuracyTie, pairedErrors, reweight, cueSensitivity } from '../web/lib/paired-errors.mjs';
import { evidence as graz } from '../web/lib/eeg-transfer-evidence.mjs';
import { evidence as cho } from '../web/lib/cho-evidence.mjs';
import { evidence as sleep } from '../web/lib/sleep-evidence.mjs';

const near = (a,b) => assert.ok(Math.abs(a-b)<1e-12, a+' vs '+b);

test('Exhaustive joint correctness tables attain the endpoints for every marginal through n=12',()=>{
  for(let n=1;n<=12;n++) for(let a=0;a<=n;a++) for(let b=0;b<=n;b++) {
    const result=pairedErrors([[a,n-a],[1,0]],[[b,n-b],[1,0]]);
    const options=[];
    for(let both=0;both<=n;both++) {
      const corrected=b-both, lost=a-both, bothWrong=n-both-corrected-lost;
      if(Math.min(corrected,lost,bothWrong)>=0)
        options.push({bothCorrect:both,corrected,lost,bothWrong});
    }
    for(const k of Object.keys(options[0])){
      const vals=options.map(x=>x[k]);
      assert.deepEqual(result.rows[0][k],[Math.min(...vals),Math.max(...vals)]);
    }
  }
});

test('Cho shows opposing changes by hand and a change in ranking under cue shift',()=>{
  const {post,spatial}=cho.external.models;
  const r=cueSensitivity(post.confusion,spatial.confusion,.5);
  assert.deepEqual(r.comparison.rows.map(x=>x.net),[-148,529]);
  assert.equal(r.comparison.net,381);
  assert.equal(r.comparison.corrected[0],529);
  assert.equal(r.comparison.lost[0],148);
  assert.ok(r.equalAtRight>.21 && r.equalAtRight<.22);
  near(cueSensitivity(post.confusion,spatial.confusion,r.equalAtRight).delta,0);
  assert.ok(cueSensitivity(post.confusion,spatial.confusion,.1).delta<0);
  near(r.delta,r.comparison.pooledBalancedChange);
});

test('Every within-cohort EEG model pair and reverse comparison have matching denominators',()=>{
  for(const d of [graz.sourceTest,graz.external,graz.byDay.E,graz.byDay.T,graz.calibrated,cho.external,cho.sensitivity]){
    const m=Object.values(d.models);
    for(const a of m) for(const b of m){
      if(a===b)continue;
      const x=pairedErrors(a.confusion,b.confusion),y=pairedErrors(b.confusion,a.confusion);
      assert.equal(x.n,d.trials);
      assert.deepEqual(x.corrected,y.lost);
      assert.equal(x.net+y.net,0);
      for(const i of [0,1])assert.equal(x.corrected[i]-x.lost[i],x.net);
      near(cueSensitivity(a.confusion,b.confusion,x.rows[1].support/x.n).delta,x.pooledAccuracyChange);
    }
  }
});

test('Observed shares reproduce all eight sleep confusion summaries',()=>{
  for(const group of [sleep.full,sleep.sleepContext]) for(const model of Object.values(group.models)){
    const m=reweight(model.confusion,model.support.map(n=>n/group.epochs));
    near(m.accuracy,model.accuracy);near(m.macroF1,model.macroF1);
    m.f1.forEach((x,i)=>near(x,model.f1[i]));
    m.precision.forEach((x,i)=>near(x,model.precision[i]));
  }
});

test('Invalid inputs fail and empty prediction columns remain undefined',()=>{
  const m=[[4,0],[3,0]];
  assert.equal(reweight(m,[1,0]).macroF1,null);
  assert.equal(reweight(m,[.7,.3]).precision[1],null);
  assert.equal(cueSensitivity(m,m,.2).alwaysEqual,true);
  for(const bad of [null,[],[[1]],[[2,2],[1]],[[0,0],[1,2]],[[5,-1],[0,3]],
    [[1.1,2.9],[1,2]],[[1,3],[1,3]],[[NaN,1],[0,3]],[[Number.MAX_SAFE_INTEGER,1],[1,2]]])
    assert.throws(()=>pairedErrors(m,bad));
  for(const w of [null,[1],[1,1],[-1,2],[.5,NaN],Array(2),[.7,.2]])
    assert.throws(()=>reweight(m,w));
});

test('Ties include identical models, balanced gains, boundary ties and strict dominance',()=>{
  const a=[[3,1],[1,3]];
  assert.deepEqual(accuracyTie(a,a),{distance:0,shares:[.5,.5],canReverse:false});
  assert.deepEqual(accuracyTie(a,[[4,0],[2,2]]),{distance:0,shares:[.5,.5],canReverse:true});
  assert.deepEqual(accuracyTie(a,[[4,0],[1,3]]),{distance:.5,shares:[0,1],canReverse:false});
  assert.deepEqual(accuracyTie(a,[[4,0],[0,4]]),{distance:null,shares:null,canReverse:false});
  assert.throws(()=>accuracyTie(a,[[1,0],[0,1]]));
});

test('All three-class gain patterns on equal support have feasible symmetric tie reports',()=>{
  const matrix=counts=>counts.map((n,i)=>counts.map((_,j)=>i===j?n:(i+1)%3===j?8-n:0));
  const a=matrix([4,4,4]);
  for(let x=0;x<=8;x++)for(let y=0;y<=8;y++)for(let z=0;z<=8;z++){
    const b=matrix([x,y,z]), t=accuracyTie(a,b);
    assert.deepEqual(t,accuracyTie(b,a));
    const lo=Math.min(x,y,z), hi=Math.max(x,y,z);
    assert.equal(t.canReverse,lo<4 && hi>4);
    if(lo>4||hi<4){assert.equal(t.distance,null);continue;}
    near(t.shares.reduce((s,v)=>s+v),1);
    near(t.shares.reduce((s,v)=>s+Math.abs(v-1/3),0),2*t.distance);
    near(reweight(a,t.shares).accuracy,reweight(b,t.shares).accuracy);
  }
});
