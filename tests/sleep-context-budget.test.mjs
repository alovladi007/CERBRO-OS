import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {contextBudgetText} from '../web/lib/sleep-context-budget-evidence.mjs';
import {reviewBudget} from '../web/lib/sleep-review-budget-evidence.mjs';
import {verifiedContextBudget,reconcileContextBudget,contextComparison,contextBudgetDigest}
  from '../web/lib/sleep-context-budget.mjs';
import {loadContext} from '../web/app/js/views/sleep-context-budget.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
const raw=()=>JSON.parse(contextBudgetText);

test('The downloadable file is the unmodified receipt and pins its exact runner, protocol and parent',async()=>{
  const r=await verifiedContextBudget();
  const receipt=read('docs/SLEEP-CONTEXT-BUDGET-RESULTS.json');
  assert.deepEqual(receipt,Buffer.from(contextBudgetText));
  assert.equal(receipt.length,4111);
  assert.equal(hash(receipt),contextBudgetDigest);
  assert.equal(r.codeSha256,hash(read('scripts/sleep_context_budget.py')));
  assert.equal(r.planSha256,hash(read('docs/SLEEP-CONTEXT-BUDGET-PLAN.md')));
  const prior=read('web/lib/sleep-review-budget-evidence.mjs').toString()
    .split('export const reviewBudget = ')[1].replace(/;\s*$/,'\n');
  assert.equal(hash(prior),r.parentAggregateSha256);
  assert.deepEqual(r.bootstrap,{draws:10000,seed:822,unit:'participant'});
  assert.deepEqual([r.people,r.nights,r.counts.epochs,r.counts.errors],[22,44,39835,9650]);
  assert.doesNotMatch(contextBudgetText,/ST7\d{2}[12]J|SC4\d{2}[12]|\.edf|\.npz|\/tmp\//);
  for (const changed of [contextBudgetText.trim(),contextBudgetText+'\n',contextBudgetText.replace('883','884')])
    await assert.rejects(verifiedContextBudget(changed));
});

test('Equal display cost leaves a different number of focal requests and a lower mean yield for packing',()=>{
  const r=raw(),{rank,packed,expanded,matched}=r.policies;
  assert.equal(rank.displaySeconds,118890);
  assert.equal(rank.displaySeconds,packed.displaySeconds);
  assert.equal(packed.selected-rank.selected,1954);
  assert.equal(rank.context-packed.context,1954);
  assert.equal(packed.found-rank.found,881);
  assert.equal(matched.found-packed.found,194);
  assert.equal(matched.displayed-packed.displayed,5034);
  assert.equal(expanded.found+r.counts.priorUnsupportedErrors,2157);
  assert.equal(expanded.selected+r.counts.priorUnsupported,3963);
  assert.ok(r.means.packed.yield<r.means.rank.yield);
  assert.deepEqual([r.primary.improved,r.primary.tied,r.primary.worsened],[22,0,0]);
  close(r.primary.differencePoints,100*(r.means.packed.coverage-r.means.rank.coverage));
  close(r.decomposition.matchedMinusRankPoints+r.decomposition.packedMinusMatchedPoints,r.primary.differencePoints);
  assert.deepEqual(r.primary.intervalPoints.map(v=>v.toFixed(2)),['7.92','10.94']);
  assert.equal(r.primary.differencePoints.toFixed(2),'9.37');
});

test('Weights change only descriptive rates and expose their denominators',()=>{
  const r=raw();
  for (const [k,c] of Object.entries(r.policies)) {
    const group=contextComparison(r,k,'person'),pool=contextComparison(r,k,'pooled');
    assert.deepEqual([group.denominator,group.yieldDenominator],[22,22]);
    assert.deepEqual([pool.denominator,pool.yieldDenominator],[9650,c.selected]);
    close(pool.coverage,c.found/9650);
    close(pool.yield,c.found/c.selected);
    close(group.coverage,r.means[k].coverage);
    assert.notEqual(group.coverage,pool.coverage);
    assert.equal(pool.missed,c.missedSupported+713);
    assert.equal(pool.missed,group.missed);
    assert.equal(pool.secondsOver,c.excess*30);
    assert.equal(pool.capped,['rank','packed'].includes(k));
    assert.equal(c.nightsOver,pool.capped?0:44);
  }
  assert.throws(()=>contextComparison(r,'unobserved'));
  assert.throws(()=>contextComparison(r,'rank','uniform'));
  assert.deepEqual(r,raw());
});

test('Arithmetic checks reject inconsistent group claims before relying on the digest',()=>{
  const mutations=[
    r=>r.counts.unsupported++,r=>r.counts.priorUnsupportedErrors++,r=>r.counts.priorUnsupported++,
    r=>r.counts.supportedErrors--,r=>r.counts.errors++,r=>r.counts.epochs--,r=>r.counts.budget--,
    r=>r.policies.rank.found++,r=>r.policies.packed.missedSupported++,r=>r.policies.expanded.missedUnsupported--,
    r=>r.policies.rank.episodes++,r=>r.policies.matched.displayed--,r=>r.policies.packed.selected++,
    r=>r.policies.rank.unused++,r=>r.policies.matched.nightsOver=0,r=>r.policies.expanded.excess--,
    r=>r.policies.rank.emptyNights++,r=>r.policies.expanded.displaySeconds++,r=>r.policies.packed.coverage=.9,
    r=>r.means.packed.yieldDefined=21,r=>r.means.matched.coverage=.98,r=>r.means.rank.yield=null,
    r=>r.primary.improved--,r=>r.primary.intervalPoints.reverse(),r=>r.primary.intervalPoints[0]=-5,
    r=>r.primary.differencePoints=.1,r=>r.decomposition.packedMinusMatchedPoints*=-1,
    r=>r.bootstrap.seed=821,r=>r.epochSeconds=15,r=>r.enumeratedCases=8,r=>r.audit.movement--,
    r=>r.parentAggregateSha256='0'.repeat(64),r=>r.codeSha256='0'.repeat(64),r=>r.protocol='previous',
    r=>r.features='0'.repeat(64),r=>r.policies.packed.selections=[],r=>r.hidden='private'
  ];
  for(const mutate of mutations) {
    const r=raw();
    mutate(r);
    assert.throws(()=>reconcileContextBudget(r),undefined,String(mutate));
  }
  const prior=structuredClone(reviewBudget);
  prior.total.margin.found++;
  assert.throws(()=>reconcileContextBudget(raw(),prior));
});

test('Context panel identifies scope, uncertainty, failed attempt, origins and both uncapped comparisons',async()=>{
  const {report,html}=await loadContext();
  assert.deepEqual(report,raw());
  for (const phrase of ['18.96%','9.59%','+9.37 pp','+7.92 pp to +10.94 pp','53.36%','48.60%',
      'uncapped','interrupted','1,954','clinical utility','10,000 paired bootstrap',contextBudgetDigest,
      'context-queue','context-average','context-export']) assert.ok(html.includes(phrase),phrase);
});
