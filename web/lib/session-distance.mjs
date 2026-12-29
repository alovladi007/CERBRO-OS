// Cross-check the relative-distance study against its original paired acquisition release.
import {sha256} from './science.mjs';
import {verifyContrasts} from './connectome-contrasts.mjs';
import {CONNECTOME_CONTRASTS} from './connectome-contrasts-evidence.mjs';
import {sessionDistanceText} from './session-distance-evidence.mjs';

const base='https://github.com/alovladi007/CERBRO-OS/blob/';
const protocol='4a5aece194f83b8f11b38603baefba9e8f8afb67';
const results='fe7404761c702a446fb613ed517fab25fdb0222c';
const method='d1d2a91e8882da24aeb2193644ac2f9d09278c51';
const archive='eeg-fmri_connectomes_desikan.zip';
export const sessionDistanceDigest='ed796f62110fa813e7c4bbdcbebe2c294898f94401c7c10b13d616b5b47c99d6';
export const distanceLinks=Object.freeze({
  plan:base+protocol+'/docs/SESSION-DISTANCE-PLAN.md',
  operator:base+method+'/scripts/session_distance.py',
  results:base+results+'/docs/SESSION-DISTANCE-RESULTS.md',
  receipt:base+results+'/docs/SESSION-DISTANCE-RESULTS.json'
});
export const distanceScenarios=Object.freeze({primary:'Mean squared distance',patternSensitivity:'Correlation distance'});
export const distanceMethods=Object.freeze({position:'Position only',positionPlusEeg:'Position plus EEG',equal:'Equal distance'});
const check=ok=>{if(!ok) throw Error('Inconsistent session-distance study or selection.');};
const exact=(x,names)=>x && typeof x==='object' && !Array.isArray(x) &&
  Object.keys(x).length===names.length && names.every(k=>Object.hasOwn(x,k));
const same=(x,values)=>exact(x,Object.keys(values)) && Object.entries(values).every(([k,v])=>x[k]===v);
const near=(a,b)=>Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<1e-12;
const count=n=>Number.isSafeInteger(n) && n>=0;
const sorted=(a,n)=>Array.isArray(a) && a.length===n && a.every((x,i)=>Number.isFinite(x)&&(!i||x>=a[i-1]));
const freeze=x=>{
  if(x && typeof x==='object') {
    Object.values(x).forEach(freeze);
    Object.freeze(x);
  }
  return x;
};

function validateStudy(row,n) {
  const {metrics:m,errorsAfterAddingEeg:e,largestPair:h,slopes:s,conditional95:ci}=row;
  const models=Object.keys(distanceMethods);
  check(exact(row,['metrics','errorsAfterAddingEeg','largestPair','slopes','conditional95']));
  check(exact(m,[...models,'gain','absoluteDifference','eegOverEqual','positionOverEqual']) &&
    exact(ci,[...models,'gain','absoluteDifference']) && Object.values(ci).every(a=>sorted(a,2)));
  check(exact(h,[...models,'actualTies','outOf']) && h.outOf===n && h.actualTies===0);
  for(const methodName of models) {
    const r=h[methodName];
    check(m[methodName]>1e-14 && m[methodName]<.04 && ci[methodName][0]>0 && ci[methodName][1]<.04);
    check(exact(r,['predictedTies','credits']) && count(r.predictedTies) && r.predictedTies<=n &&
      Number.isFinite(r.credits) && r.credits>=0 && r.credits<=n);
    if(methodName==='equal') check(r.predictedTies===n && near(r.credits,n/3));
    else check(r.predictedTies===0 && count(r.credits));
  }
  check(near(m.gain,1-m.positionPlusEeg/m.position) && near(m.absoluteDifference,m.position-m.positionPlusEeg) &&
    near(m.eegOverEqual,1-m.positionPlusEeg/m.equal) && near(m.positionOverEqual,1-m.position/m.equal));
  check(exact(e,['lower','tied','higher']) && Object.values(e).every(count) && e.lower+e.tied+e.higher===n);
  check(exact(s,['mean','negative','tied','positive']) && Number.isFinite(s.mean) &&
    [s.negative,s.tied,s.positive].every(count) && s.negative+s.tied+s.positive===n);
}

export function reconcileSessionDistance(r,prior=CONNECTOME_CONTRASTS) {
  check(verifyContrasts(prior) && r.schema==='cerebro-session-distance-v1' && r.protocol===protocol &&
    r.planSha256==='e20cdbe6e94f2d33f1484de26c5240f1896eacf740a2ef3810b91502862ae13a' &&
    r.license==='CC BY 4.0' && r.doi===prior.doi && r.publicationDoi==='10.1016/j.neuroimage.2021.117864' &&
    r.atlas==='desikan' && r.acquisition===prior.coverage.repeatCenter);
  check(exact(r.files,[archive]) && same(r.files[archive],prior.files[archive]) &&
    Object.keys(r.methodSha256).length===11 &&
    r.methodSha256['connectome.lock.json']===prior.manifestSha256 &&
    r.methodSha256['state_replay.py']==='4e74f1628c988dfad9e263d70e33d836953639a2a8d39bedb949a486922b3ccc' &&
    r.methodSha256['FMRI-REPEATABILITY.md']==='9ba36d8dfb6fd436ea7d15c4e2cc71bd7b4d4dab3db3c4bef9aa5eec1b0bdf71' &&
    r.methodSha256['session_distance.py']==='efaefd801dedbacd74de5bf09c2d9c30f3279040234a2a60ed003513d20454b8' &&
    Object.entries(prior.codeSha256).every(([key,value])=>r.methodSha256[key]===value));
  const c=r.coverage, n=c.triplets, repeat=prior.coverage.centers[r.acquisition];
  check(c.people===repeat.people && c.sessions===repeat.sessions && c.priorPairs===repeat.sessionPairs &&
    c.people===n+c.twoSessionPeopleExcluded && c.sessions===n*3+c.twoSessionPeopleExcluded*2 &&
    c.priorPairs===c.dependentPairs+c.twoSessionPeopleExcluded && c.pairedSessions===n*3 &&
    c.dependentPairs===n*3 && n===23 && c.peoplePerTrainingFold===n-1 && c.regions===68 &&
    c.edges===c.regions*(c.regions-1)/2 && c.edges===prior.results.desikan.edges &&
    Array.isArray(c.eegBands) && c.eegBands.join(',')==='delta,theta,alpha,beta,gamma');
  const {bootstrap:b,permutation:p,checks:v,screen}=r;
  check(b.draws===10_000 && b.seed===3905121 && b.unit==='person' && b.rejected===0 &&
    b.interpolation==='linear' && b.percentiles.join(',')==='2.5,97.5');
  check(v.pairedReaderAgreement===true && v.commonOrderInvariance===true && v.heldTargetsAltered===n &&
    v.explicitBootstrapDrawsPerAnalysis===32 && v.explicitPermutations===32 &&
    Math.abs(v.priorWithinMse.eeg-.00050851)<=5.1e-9 && Math.abs(v.priorWithinMse.fmri-.04249738)<=5.1e-9);
  check(same(v.generated,{sharedPositions:true,positiveAndNegativeCoupling:true,mismatchDetected:true,
    excludeAllCopies:true,tiedMaxima:true,rejectedInvalidInputs:5}));
  check(r.method.tieTolerance===1e-12 && r.method.minimumDenominator===1e-14 &&
    r.method.permutationPercentiles.join(',')==='2.5,50,97.5');
  for(const key of Object.keys(distanceScenarios)) validateStudy(r[key],n);
  check(p.draws===19_999 && p.seed===3905122 && count(p.atLeast) && p.atLeast<=p.draws &&
    near(p.upperTail,(p.atLeast+1)/(p.draws+1)) && Number.isFinite(p.mean) && sorted(p.quantiles,3));
  const ok={beatsEqual:r.primary.metrics.eegOverEqual>0,positiveLowerBound:r.primary.conditional95.gain[0]>0,
    permutation:p.upperTail<=.05};
  check(same(screen,{...ok,passed:Object.values(ok).every(Boolean)}));
  return true;
}

export function distanceComparison(report,scenario,baseline) {
  check(typeof scenario==='string' && Object.hasOwn(distanceScenarios,scenario) && ['position','equal'].includes(baseline));
  const row=report[scenario], m=row.metrics;
  const gain=1-m.positionPlusEeg/m[baseline], interval=baseline==='position'?row.conditional95.gain:null;
  check(near(gain,baseline==='position'?m.gain:m.eegOverEqual));
  return {scenario,baseline,row,gain,interval,primary:scenario==='primary' && baseline==='position'};
}

export async function verifiedSessionDistance(raw=sessionDistanceText) {
  check(typeof raw==='string' && raw.length<=16*1024 && await sha256(raw)===sessionDistanceDigest);
  const report=JSON.parse(raw);
  reconcileSessionDistance(report);
  return freeze({report,raw});
}
