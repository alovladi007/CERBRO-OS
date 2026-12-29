import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reviewBudget} from '../web/lib/sleep-review-budget-evidence.mjs';
import {stageMix} from '../web/lib/sleep-stage-mix-evidence.mjs';
import {transitions} from '../web/lib/sleep-transitions-evidence.mjs';
import {verifiedReviewBudget,reconcileReviewBudget,pooledReviewRows,reviewBudgetDigest}
  from '../web/lib/sleep-review-budget.mjs';

const sum=xs=>xs.reduce((a,b)=>a+b,0);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
const changed=fn=>{
  const copy=structuredClone(reviewBudget);
  fn(copy);
  return copy;
};

test('public sleep review aggregate reconciles both historical partitions and the exact file digest',async()=>{
  const r=await verifiedReviewBudget();
  assert.deepEqual(r,reviewBudget);
  assert.equal(createHash('sha256').update(JSON.stringify(r)).digest('hex'),reviewBudgetDigest);
  assert.deepEqual([r.people,r.nights,r.epochs,r.total.errors],[22,44,39835,9650]);
  assert.deepEqual(r.audit,{epochs:45446,unknown:2672,movement:83,amplitude:2856});
  assert.equal(r.trailingSeconds,430);
  assert.deepEqual(r.bootstrap,{unit:'participant',draws:10000,seed:821});
  assert.deepEqual(r.byStage.map(x=>[x.epochs,x.errors]),[
    [3173,1337],[3387,2255],[19597,3809],[6376,778],[7302,1471]
  ]);
  assert.deepEqual(['change','stable','unpaired'].map(k=>[r.byPosition[k].epochs,r.byPosition[k].errors]),
    [[4364,1877],[34041,7350],[1430,423]]);
  const t=r.total;
  assert.deepEqual(t.margin,{selected:3963,found:2157,missed:7493});
  assert.deepEqual(t.disagreement,{selected:3963,found:2207,missed:7443});
  assert.deepEqual(t.common,{selected:2192,found:1284});
  close(t.uniform.expectedFound,960.1538591184157);
  assert.equal(t.margin.selected,t.disagreement.selected);
  assert.equal(t.margin.selected,t.uniform.expectedSelected);
  assert.ok(t.margin.selected<=Math.floor(t.epochs/10) && t.epochs-10*t.margin.selected<=9*r.nights);
  assert.ok(t.common.selected<=t.margin.selected && t.common.found<=t.common.selected);
  assert.doesNotMatch(JSON.stringify(r),/\.edf|\.npz|ST7\d\d[12]J|SC4\d\d[12][A-Z]|personId|nightId|predictions/);
});

test('participant coverage and paired intervals keep their own denominators',()=>{
  const r=reviewBudget;
  for (const [name,a,b] of [['marginUniform','margin','uniform'],['disagreementUniform','disagreement','uniform'],
    ['disagreementMargin','disagreement','margin']]) {
    const c=r.comparisons[name];
    close(c.difference,r.means[a].coverage-r.means[b].coverage);
    assert.equal(c.improved+c.worsened+c.tied,22);
    assert.ok(c.interval[0]<=c.interval[1]);
  }
  assert.deepEqual([r.means.margin.coverage,r.means.uniform.coverage,
    r.comparisons.marginUniform.difference,...r.comparisons.marginUniform.interval,
    r.comparisons.disagreementMargin.difference,...r.comparisons.disagreementMargin.interval]
    .map(x=>(100*x).toFixed(2)),['23.27','9.95','13.32','11.59','14.98','0.81','-0.31','1.92']);
  assert.notEqual(r.means.margin.coverage,r.total.margin.found/r.total.errors);
  assert.notEqual(r.means.margin.yield,r.total.margin.found/r.total.margin.selected);
  assert.notEqual(r.means.uniform.coverage,r.total.uniform.expectedFound/r.total.errors);
  assert.ok(r.means.uniform.coverage<.1);
});

test('changing pooled table options preserves coverage, queue sizes, overlap and swap counts',()=>{
  for(const rule of ['margin','disagreement']) {
    for(const partition of ['position','stage']) {
      const rows=pooledReviewRows(reviewBudget,rule,partition), all=reviewBudget.total;
      assert.equal(rows.length,partition==='position'?3:5);
      const other=rule==='margin'?'disagreement':'margin';
      for(const row of rows) {
        assert.equal(row.errors,row.found+row.missed);
        assert.equal(row.coverage,row.errors?row.found/row.errors:null);
        assert.equal(row.yield,row.selected?row.found/row.selected:null);
        assert.ok(row.common<=row.selected);
      }
      for(const key of ['selected','found','missed']) assert.equal(sum(rows.map(r=>r[key])),all[rule][key]);
      assert.equal(sum(rows.map(r=>r.common)),all.common.selected);
      assert.equal(sum(rows.map(r=>r.selectedChange)),0);
      assert.equal(sum(rows.map(r=>r.foundChange)),all[rule].found-all[other].found);
      for(const key of ['expectedSelected','expectedFound']) close(sum(rows.map(r=>r[key])),all.uniform[key]);
    }
  }
  const x=pooledReviewRows(reviewBudget);
  x[0].errors=-1;
  assert.equal(pooledReviewRows(reviewBudget)[0].errors,1877);
  for(const bad of [null,false,0,'uniform','__proto__','all']) {
    assert.throws(()=>pooledReviewRows(reviewBudget,bad));
    assert.throws(()=>pooledReviewRows(reviewBudget,'margin',bad));
  }
});

test('aggregate arithmetic catches impossible classifications, overlaps, uniform expectations and denominators',()=>{
  const edits=[
    r=>r.audit.epochs--,r=>r.audit.amplitude++,r=>r.features='X',r=>r.index='X',r=>r.protocol='X',
    r=>r.people--,r=>r.nights++,r=>r.stages.reverse(),r=>r.bootstrap.seed=820,r=>r.bootstrap.unit='night',
    r=>r.total.errors++,r=>r.total.margin.selected++,r=>r.total.margin.found=1.5,
    r=>r.total.disagreement.missed--,r=>r.total.common.found=r.total.common.selected+1,
    r=>r.total.common.selected=0,r=>r.total.uniform.expectedSelected-=.5,
    r=>r.byStage[0].uniform.expectedFound=-1,r=>r.byStage[1].common.selected++,
    r=>r.byStage[2].errors++,r=>r.byStage.pop(),r=>r.byPosition.stable.margin.missed=1,
    r=>r.byPosition.change.disagreement.found--,r=>r.byPosition.unpaired.common.found++,
    r=>r.byPosition.stable.uniform.expectedSelected=NaN,r=>r.byPosition.change.hidden=[],
    r=>r.byPosition.change.margin.selected=true,r=>r.total.uniform.expectedFound=Infinity,
    r=>r.means.margin.coverage=r.total.margin.found/r.total.errors,r=>r.means.uniform.coverage=.11,
    r=>r.means.margin.yield=1.05,r=>r.comparisons.marginUniform.difference+=.002,
    r=>r.comparisons.marginUniform.interval=[.1,-.1],r=>r.comparisons.disagreementUniform.tied++,
    r=>r.comparisons.disagreementMargin.interval[0]=NaN,r=>r.comparisons.disagreementMargin.improved=.5,
    r=>r.privateRows=[]
  ];
  for(const fn of edits) assert.throws(()=>reconcileReviewBudget(changed(fn)),/published evidence/,String(fn));
  const mix=structuredClone(stageMix), history=structuredClone(transitions);
  mix.stage.byStage[0].stableErrors++;
  history.groups.change.confusion.combined[0][0]++;
  assert.throws(()=>reconcileReviewBudget(reviewBudget,mix));
  assert.throws(()=>reconcileReviewBudget(reviewBudget,stageMix,history));
});

test('an impossible model-disagreement swap is rejected even when both partitions still add up',()=>{
  const r=structuredClone(reviewBudget);
  r.byStage[0].common.selected-=19;
  r.byStage[4].common.selected+=19;
  assert.equal(sum(r.byStage.map(x=>x.common.selected)),r.total.common.selected);
  const {disagreement:d,common:c}=r.byStage[0];
  // Only 25 wake epochs corrected an EEG-only mistake in the prior paired study.
  assert.equal((d.selected-d.found)-(c.selected-c.found),26);
  assert.throws(()=>reconcileReviewBudget(r),/published evidence/);
});

test('budget feasibility is checked separately from partition sums',()=>{
  const r=structuredClone(reviewBudget);
  const a=r.byPosition.stable.uniform, b=r.byPosition.unpaired.uniform;
  const totalFound=a.expectedFound+b.expectedFound;
  b.expectedFound=r.byPosition.unpaired.errors/10+1;
  a.expectedFound=totalFound-b.expectedFound;
  close(sum(Object.values(r.byPosition).map(c=>c.uniform.expectedFound)),r.total.uniform.expectedFound);
  assert.throws(()=>reconcileReviewBudget(r),/published evidence/);
});

test('a changed paired interval or text cannot pass the fingerprint even if all counts match',async()=>{
  for(const edit of [r=>r.limits+=' Extra text.',r=>r.comparisons.marginUniform.interval[1]-=1e-8]) {
    const r=changed(edit);
    assert.equal(reconcileReviewBudget(r),true);
    await assert.rejects(verifiedReviewBudget(r),/published evidence/);
  }
  const copy=structuredClone(reviewBudget), pending=verifiedReviewBudget(copy);
  copy.byStage[2].errors++;
  const checked=await pending;
  assert.deepEqual(checked,reviewBudget);
  assert.notEqual(checked,reviewBudget);
});
