// Verify the public group receipt without reconstructing individual nights.
import {contextBudgetText} from './sleep-context-budget-evidence.mjs';
import {reviewBudget} from './sleep-review-budget-evidence.mjs';
import {verifiedReviewBudget,reconcileReviewBudget} from './sleep-review-budget.mjs';
import {sha256} from './science.mjs';

export const contextBudgetDigest='46b84f64b3c403e8c46eab61c4a268af85acbf06adacd7f7ecab5be692e38442';
const plan='c6a9324fd499d761ee98706117b7853379da62c0';
const methods=['rank','packed','matched','expanded'];
const check=ok=>{if (!ok) throw Error('The sleep context comparison does not match its released aggregate.');};
const exact=(x,keys)=>check(x && typeof x==='object' && !Array.isArray(x) &&
  Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k)));
const bounded=(v,low,high)=>Number.isFinite(v) && v>=low && v<=high;
const count=(n,limit)=>Number.isSafeInteger(n) && n>=0 && n<=limit;
const rate=n=>bounded(n,0,1);
const close=(a,b)=>check(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<1e-10);

function validateCounts(c,parent) {
  exact(c,['epochs','errors','budget','supported','unsupported','supportedErrors','unsupportedErrors',
    'priorUnsupported','priorUnsupportedErrors','nightsWithoutSupport','nightsWithoutErrors']);
  check(Object.values(c).every(n=>count(n,parent.epochs)) && c.epochs===parent.epochs &&
    c.errors===parent.total.errors && c.budget===parent.total.margin.selected &&
    c.supported+c.unsupported===c.epochs && c.supportedErrors+c.unsupportedErrors===c.errors &&
    c.supportedErrors<=c.supported && c.unsupportedErrors<=c.unsupported &&
    c.priorUnsupported<=Math.min(c.budget,c.unsupported) &&
    c.priorUnsupportedErrors<=Math.min(c.priorUnsupported,c.unsupportedErrors) &&
    c.priorUnsupported-c.priorUnsupportedErrors<=c.unsupported-c.unsupportedErrors &&
    c.nightsWithoutSupport<=parent.nights && c.nightsWithoutErrors<=parent.people &&
    c.unsupported>=2*(parent.nights-c.nightsWithoutSupport));
}

function validatePolicy(r,key) {
  const c=r.counts,p=r.policies[key],m=r.means[key];
  const quantities=['selected','context','displayed','episodes','unused','excess','found',
    'missedSupported','missedUnsupported','emptyNights','nightsOver'];
  exact(p,[...quantities,'displaySeconds','coverage','yield']);
  check(quantities.every(k=>count(p[k],c.epochs)) && p.found<=p.selected && p.selected<=c.supported &&
    p.found+p.missedSupported===c.supportedErrors && p.missedUnsupported===c.unsupportedErrors &&
    p.selected-p.found<=c.supported-c.supportedErrors && p.missedSupported<=c.supported-p.selected &&
    p.context+p.selected===p.displayed && p.displayed<=3*p.selected &&
    p.displaySeconds===p.displayed*r.epochSeconds && p.displayed+p.unused===c.budget+p.excess &&
    p.unused<=c.budget && p.emptyNights>=c.nightsWithoutSupport && p.emptyNights<=r.nights &&
    p.episodes>=r.nights-p.emptyNights && p.episodes<=p.selected && 2*p.episodes<=p.context &&
    p.nightsOver<=r.nights-p.emptyNights && p.nightsOver<=p.excess &&
    (p.nightsOver===0)===(p.excess===0) && p.unused>=p.emptyNights &&
    (p.nightsOver!==r.nights || p.unused===0));
  if (key==='packed' || key==='rank') check(p.excess===0);
  close(p.coverage,p.found/c.errors);
  if (p.selected) close(p.yield,p.found/p.selected);
  else check(p.yield===null);
  exact(m,['coverage','yield','yieldDefined','yieldUndefined']);
  check(rate(m.coverage) && count(m.yieldDefined,r.people) && count(m.yieldUndefined,r.people) &&
    m.yieldDefined+m.yieldUndefined===r.people && m.yieldDefined<=p.selected &&
    m.yieldDefined<=r.nights-p.emptyNights && 2*m.yieldUndefined<=p.emptyNights &&
    (m.yieldDefined?rate(m.yield):m.yield===null) && m.coverage<=m.yieldDefined/r.people);
}

function contrast(r) {
  const {primary:p,means:m,policies,people,decomposition:d}=r;
  exact(p,['differencePoints','intervalPoints','improved','worsened','tied']);
  exact(d,['packedMinusMatchedPoints','matchedMinusRankPoints']);
  check([p.improved,p.worsened,p.tied].every(n=>count(n,people)) &&
    p.improved+p.worsened+p.tied===people && Array.isArray(p.intervalPoints) &&
    p.intervalPoints.length===2 && p.intervalPoints.every(n=>bounded(n,-100,100)) &&
    p.intervalPoints[0]<=p.intervalPoints[1]);
  close(p.differencePoints,100*(m.packed.coverage-m.rank.coverage));
  close(d.packedMinusMatchedPoints,100*(m.packed.coverage-m.matched.coverage));
  close(d.matchedMinusRankPoints,100*(m.matched.coverage-m.rank.coverage));
  close(d.packedMinusMatchedPoints+d.matchedMinusRankPoints,p.differencePoints);
  const delta=policies.packed.found-policies.rank.found;
  if (!p.worsened) check(delta>=p.improved && p.intervalPoints[0]>=0);
  if (!p.improved) check(-delta>=p.worsened && p.intervalPoints[1]<=0);
  if (p.improved===people) check(p.intervalPoints[0]>0);
  if (p.worsened===people) check(p.intervalPoints[1]<0);
}

export function reconcileContextBudget(r,parent=reviewBudget) {
  reconcileReviewBudget(parent);
  exact(r,['schema','protocol','planSha256','codeSha256','parentProtocol','parentAggregateSha256','index',
    'features','doi','attribution','license','nights','people','epochSeconds','audit','trailingSeconds',
    'bootstrap','enumeratedCases','counts','policies','means','primary','decomposition','limits']);
  check(r.schema==='cerebro-sleep-context-budget-v1' && r.protocol===plan &&
    r.codeSha256==='7a5046f8eb544c4714ef2fd0656cf3c229ce1393e438699f92df6c40d6116c29' &&
    r.planSha256==='da37a93eac57c73b9eaba27b08dd7f085c8bdbceab02bb5a868809c5e532bd6e' &&
    r.parentProtocol===parent.protocol &&
    r.parentAggregateSha256==='de1651c39febfd74f22adb4ee8b4415219f73ecae68db9f415baf9efe96fd6e1' &&
    r.epochSeconds===30 && r.enumeratedCases===8192 && typeof r.limits==='string' && r.limits.length>0);
  for (const key of ['index','features','doi','attribution','license','nights','people','trailingSeconds'])
    check(r[key]===parent[key]);
  exact(r.audit,Object.keys(parent.audit));
  for (const k of Object.keys(parent.audit)) check(r.audit[k]===parent.audit[k]);
  exact(r.bootstrap,['draws','seed','unit']);
  check(r.bootstrap.draws===10000 && r.bootstrap.seed===822 && r.bootstrap.unit==='participant');
  const c=r.counts,{expanded,matched,packed}=r.policies;
  validateCounts(c,parent);
  exact(r.policies,methods);
  exact(r.means,methods);
  for (const key of methods) validatePolicy(r,key);
  check(packed.selected===matched.selected && packed.emptyNights===matched.emptyNights &&
    r.means.packed.yieldDefined===r.means.matched.yieldDefined &&
    expanded.selected+c.priorUnsupported===parent.total.margin.selected &&
    expanded.found+c.priorUnsupportedErrors===parent.total.margin.found &&
    expanded.missedSupported+expanded.missedUnsupported-c.priorUnsupportedErrors===parent.total.margin.missed);
  contrast(r);
  return true;
}

export async function verifiedContextBudget(raw=contextBudgetText) {
  check(typeof raw==='string' && raw.length<16384 && await sha256(raw)===contextBudgetDigest);
  const r=JSON.parse(raw);
  reconcileContextBudget(r,await verifiedReviewBudget());
  return r;
}

export function contextComparison(r,key,average='person') {
  check(methods.includes(key) && ['person','pooled'].includes(average));
  const p=r.policies[key],m=average==='person'?r.means[key]:p;
  return {coverage:m.coverage,yield:m.yield,
    denominator:average==='person'?r.people:r.counts.errors,
    yieldDenominator:average==='person'?m.yieldDefined:p.selected,
    missed:p.missedSupported+p.missedUnsupported,secondsOver:p.excess*r.epochSeconds,
    capped:key==='rank' || key==='packed'};
}
