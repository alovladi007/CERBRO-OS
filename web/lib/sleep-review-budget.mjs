// Aggregate consistency only. Nightly selections and whole-person resamples remain offline.
import {reviewBudget} from './sleep-review-budget-evidence.mjs';
import {stageMix} from './sleep-stage-mix-evidence.mjs';
import {verifiedStageMix,reconcileStageMix} from './sleep-stage-mix.mjs';
import {transitions} from './sleep-transitions-evidence.mjs';
import {reconcileTransitions} from './sleep-transitions.mjs';
import {sha256} from './science.mjs';

export const reviewBudgetDigest='aa2c24ca1f82dd56a200a31c4129d6333aedf1e1dba2b168b70bf8a645716254';
const plan='31ecb71b82ce1992735dfc10e6414b3a18fd0190';
const rules=['margin','disagreement'];
const positions=['change','stable','unpaired'];
const stages=['Wake','Stage 1','Stage 2','Deep (3 + 4)','REM'];
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const check=ok=>{if (!ok) throw Error('The sleep review budget does not match the published evidence.');};
const count=n=>Number.isSafeInteger(n) && n>=0 && n<=39835;
const between=(x,a,b)=>Number.isFinite(x) && x>=a && x<=b;
const close=(a,b)=>check(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<1e-9);
const exact=(obj,keys)=>check(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));

// Errors and correct classifications each have four disjoint regions in the two queues.
function regions(c,errors) {
  const value=group=>errors ? group.found : group.selected-group.found;
  const all=errors ? c.errors : c.epochs-c.errors;
  const shared=value(c.common), first=value(c.margin)-shared, second=value(c.disagreement)-shared;
  const cells=[shared,first,second,all-shared-first-second];
  check(cells.every(count));
  return cells;
}

function validateCell(c) {
  exact(c,['epochs','errors',...rules,'common','uniform']);
  check(count(c.epochs) && count(c.errors) && c.errors<=c.epochs);
  for (const key of [...rules,'common']) {
    const g=c[key];
    exact(g,key==='common'?['selected','found']:['selected','found','missed']);
    check(count(g.selected) && count(g.found) && g.found<=g.selected && g.selected<=c.epochs);
    if (key!=='common') check(count(g.missed) && g.found+g.missed===c.errors);
  }
  regions(c,true);
  regions(c,false);
  exact(c.uniform,['expectedSelected','expectedFound']);
  const {expectedSelected,expectedFound}=c.uniform;
  // Every night has N >= 10. The smallest possible floor(N/10)/N is 1/19.
  for (const [expected,n] of [[expectedFound,c.errors],[expectedSelected-expectedFound,c.epochs-c.errors]]) {
    check(between(expected,n/19-1e-9,n/10+1e-9));
  }
  check(between(expectedFound,0,c.errors) && between(expectedSelected,expectedFound,c.epochs));
}

function reconcileRows(rows,total) {
  rows.forEach(validateCell);
  for (const key of ['epochs','errors']) check(sum(rows.map(c=>c[key]))===total[key]);
  for (const group of [...rules,'common','uniform']) {
    for (const key of Object.keys(total[group])) close(sum(rows.map(c=>c[group][key])),total[group][key]);
  }
}

// Cross-check marginal tables against possible joint allocations to the 3 × 5 historical cells.
// Within each prediction-agreement group the ordering is unchanged. Thus margin-only selections
// require matching predictions, and disagreement-only selections require distinct predictions.
function checkAllocation(r,pairedByStage) {
  for (const errors of [true,false]) {
    const byPosition=positions.map(p=>regions(r.byPosition[p],errors));
    const byStage=r.byStage.map(c=>regions(c,errors));
    // For each union of queue regions, every subset of positions must fit into the published
    // stage margins and available position × stage counts. These are necessary conditions only.
    for (let mask=1;mask<16;mask++) {
      const selected=parts=>sum(parts.filter((_,i)=>mask & (1<<i)));
      const capacity=([bothCorrect,corrected,lost,bothWrong])=>{
        if (mask===2) return errors ? bothWrong : bothCorrect;
        if (mask===4 && !errors) return corrected;
        return errors ? lost+bothWrong : bothCorrect+corrected;
      };
      for (let group=1;group<8;group++) {
        const use=(_,i)=>group & (1<<i);
        const demand=sum(byPosition.filter(use).map(selected));
        const space=sum(byStage.map((cells,i)=>Math.min(selected(cells),
          sum(positions.filter(use).map(k=>capacity(pairedByStage[k][i]))))));
        check(demand<=space);
      }
    }
  }
}

function validateComparisons(r) {
  const {means,comparisons,people}=r;
  exact(means,[...rules,'uniform']);
  for (const x of Object.values(means)) {
    exact(x,['coverage','yield']);
    check(between(x.coverage,0,1) && between(x.yield,0,1));
  }
  check(between(means.uniform.coverage,1/19-1e-12,.1+1e-12));
  const pairs={marginUniform:['margin','uniform'],disagreementUniform:['disagreement','uniform'],
    disagreementMargin:['disagreement','margin']};
  exact(comparisons,Object.keys(pairs));
  for (const [name,[a,b]] of Object.entries(pairs)) {
    const c=comparisons[name];
    exact(c,['difference','interval','improved','worsened','tied']);
    check([c.improved,c.worsened,c.tied].every(count) && c.improved+c.worsened+c.tied===people);
    check(Array.isArray(c.interval) && c.interval.length===2 && c.interval.every(x=>between(x,-1,1))
      && c.interval[0]<=c.interval[1]);
    close(c.difference,means[a].coverage-means[b].coverage);
    check(between(c.difference,-c.worsened/people-1e-12,c.improved/people+1e-12));
    // At an identical per-person budget, the sign of the yield and coverage change agrees.
    if (!c.improved) check(c.interval[1]<=1e-12 && means[a].yield<=means[b].yield+1e-12);
    if (!c.worsened) check(c.interval[0]>=-1e-12 && means[a].yield>=means[b].yield-1e-12);
  }
  const {marginUniform:a,disagreementMargin:b,disagreementUniform:c}=comparisons;
  for (const key of ['improved','worsened']) {
    check(c[key]>=a[key]+b[key]-people && c[key]<=a[key]+b[key]);
  }
}

export function reconcileReviewBudget(r,mix=stageMix,history=transitions) {
  exact(r,['schema','protocol','people','nights','epochs','index','features','attribution','doi','license',
    'stages','audit','trailingSeconds','bootstrap','total','byStage','byPosition','means','comparisons','limits']);
  check(r.schema==='cerebro-sleep-review-budget-v1' && r.protocol===plan &&
    r.people===22 && r.nights===44 && r.epochs===39835 && r.trailingSeconds===430 &&
    typeof r.limits==='string' && r.limits.trim().length>0);
  reconcileStageMix(mix,history);
  const {totals,pairedByStage}=reconcileTransitions(history);
  for (const key of ['people','nights','epochs','features','index','doi','license','attribution','trailingSeconds'])
    check(r[key]===mix[key]);
  exact(r.audit,['epochs','movement','unknown','amplitude']);
  check(r.audit.epochs===45446 && Object.keys(r.audit).every(k=>r.audit[k]===mix.audit[k]));
  check(JSON.stringify(r.stages)===JSON.stringify(mix.stages));
  exact(r.bootstrap,['draws','seed','unit']);
  check(r.bootstrap.draws===10000 && r.bootstrap.seed===821 && r.bootstrap.unit==='participant');
  const t=r.total;
  validateCell(t);
  check(t.epochs===r.epochs && t.margin.selected===t.disagreement.selected &&
    t.margin.selected>=r.nights && between(r.epochs-10*t.margin.selected,0,9*r.nights));
  close(t.uniform.expectedSelected,t.margin.selected);
  exact(r.byPosition,positions);
  check(Array.isArray(r.byStage) && r.byStage.length===5);
  reconcileRows(positions.map(p=>r.byPosition[p]),t);
  reconcileRows(r.byStage,t);
  for (const k of positions) check(r.byPosition[k].epochs===totals[k].epochs &&
    r.byPosition[k].errors===totals[k].combinedErrors);
  r.byStage.forEach((row,i)=>{
    const h=mix.stage.byStage[i];
    check(row.epochs===h.changes+h.stable+h.unpaired &&
      row.errors===h.changeErrors+h.stableErrors+h.unpairedErrors);
  });
  checkAllocation(r,pairedByStage);
  validateComparisons(r);
  return true;
}

export async function verifiedReviewBudget(input=reviewBudget) {
  const serialized=JSON.stringify(input), report=JSON.parse(serialized);
  const history=structuredClone(transitions);
  const previous=await verifiedStageMix();
  reconcileReviewBudget(report,previous,history);
  check(await sha256(serialized)===reviewBudgetDigest);
  return report;
}

export function pooledReviewRows(report,rule='margin',partition='position') {
  check(rules.includes(rule) && ['stage','position'].includes(partition));
  const rows=partition==='stage' ? report.byStage : positions.map(k=>report.byPosition[k]);
  const labels=partition==='stage' ? stages : ['Changed','Stable','No usable predecessor'];
  const other=rule==='margin' ? 'disagreement' : 'margin';
  const ratio=(a,b)=>b ? a/b : null;
  return rows.map((row,i)=>{
    const {selected,found,missed}=row[rule];
    return {label:labels[i],epochs:row.epochs,errors:row.errors,selected,found,missed,
      coverage:ratio(found,row.errors),yield:ratio(found,selected),common:row.common.selected,
      selectedChange:selected-row[other].selected,foundChange:found-row[other].found,
      expectedSelected:row.uniform.expectedSelected,expectedFound:row.uniform.expectedFound};
  });
}
