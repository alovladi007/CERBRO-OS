import {sha256} from './science.mjs';
import {sleepRepeatabilityText} from './sleep-repeatability-evidence.mjs';
import {sleepCheckpointDigest,verifiedSleepCheckpoint} from './sleep-checkpoint.mjs';

export const sleepRepeatabilityDigest='06b0726d2f517c3b5f0dd581629faaf84ea26948ca9b681644ca2d4e4d3bbf6c';
const fixed={
  schema:'cerebro-sleep-repeatability-v1',protocol:'a197d9f4bce929291a52a943cb1f186f350f6912',
  planSha256:'2adccf226e877e1e3ab12d6ec4e701c930cf184919ad1c2f968b504ffabf63be',
  codeSha256:'cc3c36b88258e7f3d2bd1d58ed3f315196ef7e75b53eca9be2509a4d7c1e3827',
  checkpointReceiptSha256:sleepCheckpointDigest,unit:'percentage points'
};
const measures=['matched','mismatched','contrast'];
const check=ok=>{if(!ok)throw Error('The paired sleep report failed verification.');};
const near=(a,b)=>check(Math.abs(a-b)<1e-10);
const count=k=>Number.isSafeInteger(k)&&k>=0;
const keys=(obj,fields)=>check(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===fields.length && fields.every(k=>Object.hasOwn(obj,k)));

function checkMeasure(r,signed){
  keys(r,['estimate','interval']);
  check(Array.isArray(r.interval) && r.interval.length===2 && r.interval[0]<=r.interval[1] &&
    [r.estimate,...r.interval].every(x=>Number.isFinite(x) && x>=(signed?-100:0) && x<=100));
}

export function reconcileSleepRepeatability(r,prior){
  keys(r,[...Object.keys(fixed),'manifestSha256','checkpointSha256','checkpointOperatorSha256','attribution',
    'license','doi','limits','stages','agreements','retained','people','nights','matchedPairs','mismatchedPairs',
    'observed','standardized','bootstrap','deletion']);
  for(const k of Object.keys(fixed))check(r[k]===fixed[k]);
  for(const k of ['manifestSha256','checkpointSha256','attribution','license','doi'])check(r[k]===prior[k]);
  check(r.checkpointOperatorSha256===prior.codeSha256 &&
    Array.isArray(r.stages) && r.stages.length===5 && r.stages.every((s,i)=>s===prior.stages[i]) &&
    typeof r.limits==='string' && r.limits.length>0 &&
    r.people===prior.evaluation.people && r.nights===prior.evaluation.nights && r.nights===2*r.people &&
    r.matchedPairs===r.people && r.mismatchedPairs===r.people*(r.people-1) &&
    r.retained===prior.scopes.full.epochs && r.retained===prior.identicalDecisions &&
    r.agreements===prior.scopes.full.agreements);
  const {bootstrap:b,observed:o,standardized:s,deletion:d}=r;
  keys(b,['draws','duplicates','seed','unit']);
  check(b.draws===10000 && b.seed===823 && b.unit==='intact participant pair' &&
    b.duplicates==='exclude all same-code links from the mismatched reference');
  keys(o,measures);
  keys(s,[...measures.flatMap(k=>[k+'Lower',k+'Upper']),
    'nightStages','pairedStages','supportedNightStages','supportedPairedStages']);
  check(s.nightStages===r.nights*r.stages.length && s.pairedStages===r.people*r.stages.length &&
    s.supportedNightStages===s.nightStages-1 && s.supportedPairedStages===s.pairedStages-1);
  for(const k of measures){
    const low=s[k+'Lower'],high=s[k+'Upper'];
    for(const m of [o[k],low,high])checkMeasure(m,k==='contrast');
    // Each bootstrap draw used the same participants for both endpoints.
    check(low.estimate<=high.estimate && low.interval.every((x,i)=>x<=high.interval[i]));
    // One absent stage can change one night's equal-stage score by at most 20 points.
    if(k!=='contrast')check(high.estimate-low.estimate<=100/r.stages.length/r.people+1e-10);
  }
  near(o.contrast.estimate,o.mismatched.estimate-o.matched.estimate);
  near(s.contrastLower.estimate,s.mismatchedLower.estimate-s.matchedUpper.estimate);
  near(s.contrastUpper.estimate,s.mismatchedUpper.estimate-s.matchedLower.estimate);
  keys(d,['omissions','minimum','maximum','positive','negative','zero']);
  check([d.positive,d.negative,d.zero].every(count) &&
    d.omissions===r.people && d.positive+d.negative+d.zero===d.omissions &&
    Number.isFinite(d.minimum) && Number.isFinite(d.maximum) && d.minimum>=-100 && d.maximum<=100 &&
    (d.positive>0)===(d.maximum>0) && (d.negative>0)===(d.minimum<0) &&
    (d.minimum!==0 && d.maximum!==0 || d.zero>0) && (!d.zero || d.minimum<=0 && d.maximum>=0));
  // Every diagonal and every cross pair has equal weight across the deletion means.
  check(d.minimum<=o.contrast.estimate && o.contrast.estimate<=d.maximum);
  return true;
}

const verified=new WeakSet();
function freeze(obj){
  for(const item of Object.values(obj))if(item && typeof item==='object')freeze(item);
  return Object.freeze(obj);
}

export async function verifiedSleepRepeatability(raw=sleepRepeatabilityText,priorRaw){
  check(typeof raw==='string' && raw.length===3139 && await sha256(raw)===sleepRepeatabilityDigest);
  const prior=await verifiedSleepCheckpoint(priorRaw),r=JSON.parse(raw);
  reconcileSleepRepeatability(r,prior);
  verified.add(freeze(r));
  return r;
}

export function repeatabilityComparison(r,basis='observed'){
  check(verified.has(r) && ['observed','lower','upper'].includes(basis));
  if(basis==='observed')return r.observed;
  // Bound the difference using opposite distance endpoints. Use the published
  // paired bootstrap intervals directly, never differences of interval limits.
  const s=r.standardized,lower=basis==='lower';
  return lower?
    {matched:s.matchedUpper,mismatched:s.mismatchedLower,contrast:s.contrastLower}:
    {matched:s.matchedLower,mismatched:s.mismatchedUpper,contrast:s.contrastUpper};
}
