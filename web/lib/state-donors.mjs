// A fixed replay of the Desikan fMRI reference-source comparison. Only aggregate terms are available.
import { sha256 } from './science.mjs';
import { STATE_REPLAY, makeStateReview } from './state-replay.mjs';
import { donorReportText } from './state-donors-evidence.mjs';

const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const plan='9fb137241e43e2561395218cfc3aab05aa356986';
const publication='db1ed4759c908883849a79591bfe05ffe895591b';
export const donorDigest='5dfa6ec210b46e1594a81be1f0af9c13a657f70c39d73a633240ccfb2592d8b2';
export const donorLinks=Object.freeze({
  plan:repo+plan+'/docs/STATE-DONORS-PLAN.md',
  results:repo+publication+'/docs/STATE-DONORS-RESULTS.md',
  method:repo+publication+'/scripts/state_donors.py',
  report:repo+publication+'/docs/STATE-DONORS-RESULTS.json',
  paper:'https://doi.org/10.1016/j.neuroimage.2021.117864'
});
const outside={'64Ch1_5T':16,'64Ch7T':9,'256Ch3T':21};
export const donorGroups=Object.freeze({
  '64Ch1_5T':'64 channels, 1.5 T','64Ch7T':'64 channels, 7 T','256Ch3T':'256 channels, 3 T'
});
export const donorScenarios=Object.freeze({
  primary:'Primary · release order',reverse:'Reverse order',
  ...Object.fromEntries(Object.entries(donorGroups).map(([id,label])=>[id,'Omit '+label]))
});
export const donorForecasts=Object.freeze({combined:'History with donors',only:'Donors alone'});
const statistics=['penalty','absoluteDifference','localGain','externalGain'];
const methods=['localOnly','externalOnly','localCombined','externalCombined'];
const check=ok=>{if(!ok) throw new Error('Inconsistent donor comparison or selection.');};
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-12;
const nonnegative=x=>Number.isFinite(x)&&x>=0;
const keys=(a,names)=>a&&Object.keys(a).length===names.length&&names.every(k=>Object.hasOwn(a,k));
const equal=(a,b)=>keys(a,Object.keys(b))&&Object.keys(b).every(k=>a[k]===b[k]);
function freeze(x) {
  if(x&&typeof x==='object') {
    Object.values(x).forEach(freeze);
    Object.freeze(x);
  }
  return x;
}

function verifyRelease(r,base) {
  const methods=r.methodSha256, file='eeg-fmri_connectomes_desikan.zip';
  check(r.schema==='cerbro-state-donors-v1'&&r.protocolCommit===plan&&r.priorProtocolCommit===base.protocolCommit&&
    r.planSha256==='677c389cb519537ee570b40689fa671760f676d379c24e9d705c7a581f3153d7'&&
    methods['docs/STATE-DONORS-PLAN.md']===r.planSha256&&
    methods['docs/STATE-REPLAY-PLAN.md']===base.protocolSha256&&
    methods['scripts/state_replay.py']===base.runnerSha256&&
    methods['scripts/state_donors.py']==='9c1a9f4e9dfed1ab55f540fac06b2908d3424e32fa6e1f6af33d8a8225d8a857'&&
    methods['scripts/connectome.lock.json']==='5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c');
  check(r.doi===base.doi&&r.publicationDoi==='10.1016/j.neuroimage.2021.117864'&&
    equal(r.versions,{python:'3.12.16',numpy:base.numpy,scipy:base.scipy})&&keys(r.files,[file])&&
    equal(r.files[file],{sha256:base.sourceSha256.desikan,md5:'def75312aec82a0520b255889235d413',bytes:33881215}));
  const c=r.coverage;
  check(equal(c.groups,{...outside,'64Ch3T':26})&&c.people===72&&c.sessions===121&&
    c.externalPeople===46&&c.people===base.people+c.externalPeople&&c.sessions===base.sessions+c.externalPeople&&
    c.targetGroup===base.site&&c.repeatedSessions===base.sessions&&c.targets===base.withheldSessions&&
    c.calibrationSessions===base.calibrationSessions&&c.onePriorScan===3&&c.twoPriorScans===23&&
    c.onePriorScan+c.twoPriorScans===c.targets&&c.onePriorScan+2*c.twoPriorScans===c.calibrationSessions&&
    c.atlas==='desikan'&&c.edges===2278&&c.modality==='fmri');
  const {inclusionScenarios,earlierMse,maxErrors}=r.checks;
  const errors=['inclusionMse','inclusionMeanPrediction','inclusionSampling','inclusionContrasts','priorTerms','publishedMse'];
  check(inclusionScenarios===5&&keys(maxErrors,errors)&&errors.every(k=>nonnegative(maxErrors[k])&&
    maxErrors[k]<=(k==='publishedMse'?1e-12:1e-10)));
  for(const order of ['release','reverse']) {
    const prior=makeStateReview({order:order==='release'?'forward':'reverse'},base);
    check(equal(earlierMse[order],prior.result.mse));
  }
}

function verifyScenario(r,id,row) {
  const {mse:m,terms:t,estimates:e}=row;
  const excluded=Object.hasOwn(outside,id)?id:null;
  const donors=Object.entries(outside).filter(([k])=>k!==excluded);
  check(row.order===(id==='reverse'?'reverse':'release')&&row.omitted===excluded&&
    row.localAvailable===r.coverage.targets-1&&row.localDraw===12&&
    equal(row.externalAvailable,Object.fromEntries(donors))&&
    equal(row.externalDraws,Object.fromEntries(donors.map(([k])=>[k,12/donors.length]))));
  check(keys(m,['history','recent',...methods])&&m.history>0&&Object.values(m).every(nonnegative)&&
    keys(t,methods)&&keys(e,statistics));
  for(const key of methods) {
    const {meanPrediction,sampling}=t[key];
    check(nonnegative(meanPrediction)&&nonnegative(sampling)&&near(m[key],meanPrediction+sampling));
  }
  const earlier=r.checks.earlierMse[row.order];
  check(near(m.history,earlier.history)&&near(m.recent,earlier.recent)&&
    near(t.localOnly.meanPrediction,earlier.peers)&&near(t.localCombined.meanPrediction,earlier.combined));
  // The external panel has the same variance for every target, scaled by 1/(k+1)^2.
  const c=r.coverage;
  check(near(t.externalCombined.sampling,t.externalOnly.sampling*(c.onePriorScan/4+c.twoPriorScans/9)/c.targets));
  if(excluded) {
    for(const key of ['history','recent','localOnly','localCombined']) check(m[key]===r.primary.mse[key]);
  }
  if(id==='reverse') check(t.externalOnly.sampling===r.primary.terms.externalOnly.sampling);
  check(near(e.absoluteDifference,m.externalCombined-m.localCombined)&&near(e.penalty,e.absoluteDifference/m.history)&&
    near(e.localGain,1-m.localCombined/m.history)&&near(e.externalGain,1-m.externalCombined/m.history)&&
    near(e.penalty,e.localGain-e.externalGain));
}

function verifyIntervals(r) {
  const j=r.jackknife;
  check(j.deletions===r.coverage.people&&equal(j.byGroup,r.coverage.groups)&&
    j.normalMultiplier===1.959963984540054&&keys(j.statistics,statistics));
  for(const key of statistics) {
    const {se,conditional95:ci,degenerate}=j.statistics[key];
    const point=r.primary.estimates[key];
    check(nonnegative(se)&&degenerate===(se===0)&&Array.isArray(ci)&&ci.length===2&&
      near(ci[0],point-j.normalMultiplier*se)&&near(ci[1],point+j.normalMultiplier*se));
  }
  const {degenerate,conditional95:[lo,hi]}=j.statistics.penalty;
  check(j.favoredReference===(degenerate?'degenerate':lo>0?'local':hi<0?'external':'uncertain'));
}

export function reconcileDonors(report,base=STATE_REPLAY) {
  verifyRelease(report,base);
  check(Array.isArray(report.sensitivity)&&report.sensitivity.length===4);
  const rows=[report.primary,...report.sensitivity];
  Object.keys(donorScenarios).forEach((id,i)=>verifyScenario(report,id,rows[i]));
  verifyIntervals(report);
  return report;
}

export async function verifiedDonors(text=donorReportText,base=STATE_REPLAY) {
  check(typeof text==='string'&&await sha256(text)===donorDigest);
  const report=freeze(reconcileDonors(JSON.parse(text),base));
  const rows=[report.primary,...report.sensitivity];
  function review(id='primary',forecast='combined') {
    check(typeof id==='string'&&Object.hasOwn(donorScenarios,id)&&
      typeof forecast==='string'&&Object.hasOwn(donorForecasts,forecast));
    const row=rows[Object.keys(donorScenarios).indexOf(id)];
    const suffix=forecast==='combined'?'Combined':'Only';
    const selected=['local','external'].map(source=>{
      const key=source+suffix;
      return {source,expected:row.mse[key],...row.terms[key]};
    });
    return {id,forecast,row,selected,intervals:id==='primary'?report.jackknife.statistics:null};
  }
  return Object.freeze({report,text,review});
}
