// Calibrated temporal stability on the same cached phantom as the slice order study.
import { sha256 } from './science.mjs';
import { epiDigest } from './epi-phantom.mjs';
import { stabilityReportText } from './epi-stability-evidence.mjs';

const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const publication='b13f27d686770ab731906f9fdfb7fdc123a1cdd8';
const plan='6b872dbcf75681b3ce3478b9ab5cfbbf7315a978';
export const stabilityDigest='3698014c7c2f6c758287b9154ceb6b57d0b2f1f9f0b7ed8850d27b406f1971db';
export const stabilityLinks=Object.freeze({
  plan:repo+plan+'/docs/EPI-STABILITY-PLAN.md',
  results:repo+publication+'/docs/EPI-STABILITY-RESULTS.md',
  report:repo+publication+'/docs/EPI-STABILITY-RESULTS.json',
  method:repo+publication+'/scripts/fmri_stability.py'
});
export const subsets=Object.freeze({
  full:'Full measurement mask', small:'Shift under ⅙ TR', medium:'Shift from ⅙ to below ⅓ TR',
  large:'Shift from ⅓ through ½ TR', first:'First 71 targets', last:'Last 71 targets', identity:'No shift control'
});
const check=ok=>{if(!ok) throw new Error('Inconsistent phantom stability report or selection.');};
const close=(a,b,tol=1e-8)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<tol;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const same=(a,b)=>a===b||Boolean(a&&b&&typeof a==='object'&&typeof b==='object'&&
  Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&
  Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k])));
const positivePair=xs=>Array.isArray(xs)&&xs.length===2&&xs.every(x=>Number.isFinite(x)&&x>0);
const natural=x=>Number.isInteger(x)&&x>0;
function freeze(x) {
  if(x&&typeof x==='object') {
    Object.values(x).forEach(freeze);
    Object.freeze(x);
  }
  return x;
}

function rows({primary:a,halves,identity}) {
  const bands=a.absoluteShiftBands;
  return {full:a,small:bands.underOneSixth,medium:bands.oneSixthToThird,large:bands.thirdThroughHalf,
    first:halves[0],last:halves[1],identity};
}

function checkRow(r,targets) {
  const {gainRange:g,momentRatioRange:v,pooledStd:sd,varianceChangePct:observed,modeledChangePct:model}=r;
  check(r.status==='measured'&&r.targets===targets&&r.residualDf===targets-3&&natural(r.slices)&&
    natural(r.voxels)&&r.voxels>=r.slices&&[g,v,sd,r.medianSignalToFluctuation].every(positivePair));
  check(Number.isFinite(r.medianPairedRatioChangePct)&&r.medianPairedRatioChangePct>=-100&&
    close(observed,100*((sd[1]/sd[0])**2-1))&&close(r.observedMinusModeledPp,observed-model)&&
    Math.min(observed,model)>=-35&&Math.max(observed,model)<=1e-10);
  check(g[0]<=g[1]&&1+model/100>=g[0]-1e-10&&1+model/100<=g[1]+1e-10&&
    v[0]>=1&&v[0]<=v[1]&&v[1]<=r.residualDf+1e-8);
}

export function reconcileStability(report,base) {
  const {measurements:m,support:s,source,sha256:digests}=report;
  check(report.schema==='cerebro.epi-stability.v1'&&report.protocolCommit===plan&&
    report.previousStudyCommit==='f049735a71247420f338fe5bb640c236fe10ef38'&&
    digests['docs/EPI-WATER-PHANTOM-RESULTS.json']===epiDigest&&
    digests['docs/EPI-STABILITY-PLAN.md']==='ef849fbaf830ae7a35d3f5e25168aa131bd2e93cf45a387691efbab5f86a1f24');
  check(base?.schema==='cerbro-epi-water-phantom-v1'&&source.dataset==='ds000172'&&
    source.release==='1.0.1'&&source.license==='PDDL 1.0'&&
    ['dataset','release','license','sourceCommit','geometry','files','gitAnnexMd5'].every(k=>same(source[k],base[k])));
  check(s.acquisitions===1&&s.additionalAcquisitions===0&&s.participants===0&&s.nativeGrid===true&&
    s.referenceIndex===4&&s.originalMissingDirectionRejected===true&&s.inMemoryDirection==='k'&&
    s.targetSeconds===base.timing.targetSeconds&&same(s.mask,base.mask)&&same(s.timingOrder,['native','timed']));
  const earlier=base.nativeOrders.k;
  check(m.nativeExact===true&&m.identityExact===true&&same(m.attrition,earlier.attrition)&&
    m.adjacentPairs===earlier.pairedDifferences&&positivePair(m.dvars)&&
    m.dvars.every((v,i)=>close(v,earlier.meanDvarsUnshiftedAndTimed[i],1e-7)));
  for(const k of ['gain','momentRatio','residual','timedIntensity','dvars']) {
    const error=m.maximumAbsoluteError[k];
    check(error>=0&&close(error,0,['gain','momentRatio'].includes(k)?1e-8:1e-7));
  }
  const {full,small,medium,large,first,last,identity}=rows(m);
  const bands=[small,medium,large];
  check(full.targets===m.attrition.retained&&full.voxels===base.nativeQc.voxels&&full.slices===20&&
    m.checkedTargetVoxels===full.targets*full.voxels&&m.halves.length===2&&
    Object.keys(full.absoluteShiftBands).length===3);
  for(const r of [full,...bands,identity]) checkRow(r,full.targets);
  for(const r of [first,last]) checkRow(r,full.targets/2);
  check([first,last,identity].every(r=>r.slices===full.slices&&r.voxels===full.voxels)&&
    same(first.gainRange,last.gainRange)&&same(first.momentRatioRange,last.momentRatioRange));
  check(sum(bands.map(r=>r.voxels))===full.voxels&&sum(bands.map(r=>r.slices))===full.slices);
  for(const branch of [0,1]) {
    const weighted=sum(bands.map(r=>r.voxels*r.pooledStd[branch]**2));
    check(close(weighted/full.voxels,full.pooledStd[branch]**2));
  }
  const weight=r=>r.voxels*r.pooledStd[0]**2;
  check(close(sum(bands.map(r=>weight(r)*r.modeledChangePct))/weight(full),full.modeledChangePct));
  for(const key of ['momentRatioRange','gainRange']) {
    check(full[key][0]===Math.min(...bands.map(r=>r[key][0]))&&full[key][1]===Math.max(...bands.map(r=>r[key][1])));
  }
  check(identity.pooledStd.every(x=>x===full.pooledStd[0])&&
    identity.medianSignalToFluctuation.every(x=>x===full.medianSignalToFluctuation[0])&&
    identity.gainRange.every(x=>close(x,1,1e-10))&&identity.momentRatioRange.every(x=>close(x,identity.residualDf))&&
    close(identity.medianPairedRatioChangePct,0)&&close(identity.varianceChangePct,0)&&close(identity.modeledChangePct,0));
  return report;
}

// The parent view supplies the verified earlier report. A failed follow-up leaves that report usable.
export async function verifiedStability(base,text=stabilityReportText) {
  check(typeof text==='string'&&await sha256(text)===stabilityDigest);
  const report=freeze(reconcileStability(JSON.parse(text),base));
  const data=Object.freeze(rows(report.measurements));
  return Object.freeze({report,text,review:(id='full')=>{
    check(typeof id==='string'&&Object.hasOwn(subsets,id));
    return {id,selected:data[id],rows:data};
  }});
}
