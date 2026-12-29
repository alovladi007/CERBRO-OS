// Check a single immutable, public aggregate. Avoid loading the much larger original connectivity maps.
import { sha256 } from './science.mjs';
import { centers, verifyContrasts } from './connectome-contrasts.mjs';
import { CONNECTOME_CONTRASTS } from './connectome-contrasts-evidence.mjs';
import { calibrationText } from './connectome-calibration-evidence.mjs';

export const calibrationDigest='525f7fe6fcdba2f7e5a7f6f127a32ba98a037e89d05c14777029fb8eb18af7ff';
export const priorLossDigest='8abcd994e5d0133bcc7b8a3284e4acdad30bc7a71de98156649b104932eba2ba';
const plan='728ee5c8a813edf84e4f69ce65d6422cc38a67c8';
const release='07ce5457aa033d7341e5799bcf6419c2d3a71de1';
const code='98b08c70323ac55a5ba03435b17baf51d0e15cfe';
const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
export const calibrationLinks=Object.freeze({
  plan:repo+plan+'/docs/CONNECTOME-CALIBRATION-PLAN.md',
  results:repo+release+'/docs/CONNECTOME-CALIBRATION-RESULTS.md',
  receipt:repo+release+'/docs/CONNECTOME-CALIBRATION-RESULTS.json',
  operator:repo+code+'/scripts/connectome_calibration.py'
});
export const calibrationScopes=Object.freeze({
  equalCenter:'Equal centers',equalPerson:'Equal people',...centers
});
export const calibrationComparators=Object.freeze({
  trainingMean:'Training mean',original:'Original EEG model',calibratedMismatch:'Wrong EEG, same panel'
});

const names=Object.keys(centers);
const comparisons=Object.keys(calibrationComparators);
const terms=['trainingMean','original','originalMismatch','calibrated','calibratedMismatch',
  'commonCost','withinCost','spread','covariance','correctionEnergy','panelVariance'];
const effects=comparisons.flatMap(key=>[key+'Gain',key+'Reduction']);
const archive='eeg-fmri_connectomes_desikan.zip';
const keys=(obj,list)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===list.length&&list.every(k=>Object.hasOwn(obj,k)));
const sum=items=>items.reduce((a,b)=>a+b,0);
const chooseFour=n=>n*(n-1)*(n-2)*(n-3)/24;
const check=ok=>{if(!ok) throw Error('Inconsistent calibration evidence or selection.');};
const near=(x,y)=>check(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=1e-12);
function freeze(obj) {
  if(obj&&typeof obj==='object') {
    Object.values(obj).forEach(freeze);
    Object.freeze(obj);
  }
  return obj;
}

function verifyTerms({terms:t,effects:e}) {
  keys(t,terms);
  keys(e,effects);
  check(terms.every(k=>Number.isFinite(t[k]))&&effects.every(k=>Number.isFinite(e[k])));
  check(t.trainingMean>1e-14&&t.original>1e-14&&t.calibratedMismatch>1e-14&&t.originalMismatch>=0&&
    t.calibrated>=0&&t.correctionEnergy>=t.panelVariance&&t.panelVariance>=0&&t.spread>=0);
  near(t.original,t.trainingMean+t.commonCost+t.withinCost);
  near(t.withinCost,t.spread-2*t.covariance);
  near(t.originalMismatch-t.original,t.calibratedMismatch-t.calibrated);
  near(t.calibratedMismatch,t.trainingMean+t.correctionEnergy);
  for(const comparator of comparisons) {
    near(e[comparator+'Reduction'],t[comparator]-t.calibrated);
    near(e[comparator+'Gain'],1-t.calibrated/t[comparator]);
  }
}

function verifyGroup(group,published) {
  keys(group,['people','sessions','orderedComparisons','targetPanels','terms','effects']);
  verifyTerms(group);
  const {people:n,sessions,terms:t,targetPanels,orderedComparisons}=group;
  check(n===published.people&&sessions===published.sessions&&targetPanels===n*chooseFour(n-1)&&
    orderedComparisons===targetPanels*(n-5));
  // Reconstruct the covariance from the earlier wrong and matched losses.
  const pairing=t.originalMismatch-t.original;
  near(t.covariance,pairing*(n-1)/(2*n));
  near(t.commonCost,t.original-t.trainingMean-t.spread+pairing*(n-1)/n);
  // Expected squared deviation under uniform sampling of four distinct peers out of n-1.
  const panelCost=n*(n-5)*t.spread/(4*(n-1)**2);
  const meanCorrection=(n/(n-1))**2*t.spread;
  near(t.panelVariance,panelCost);
  near(t.correctionEnergy,meanCorrection+panelCost);
  near(t.calibrated,t.trainingMean+meanCorrection+panelCost-pairing);
  check(t.covariance**2<=t.spread*t.trainingMean+1e-12);
}

function verifyUncertainty(report) {
  const {assessment:a,jackknife:j,design:d,equalCenter}=report;
  check(d.primary==='equalCenter.effects.trainingMeanGain'&&d.secondary==='equalCenter.effects.originalGain'&&
    d.critical===1.959963984540054&&d.deletions===72&&d.penalty===1&&d.standardDeviationFloor===1e-10&&
    d.interval==='Conditional 95% stratified delete-one-person jackknife'&&
    d.control==='Distinct substituted EEG outside the same panel');
  keys(j,effects);
  for(const key of effects) {
    const {se,ci95}=j[key],point=equalCenter.effects[key];
    keys(j[key],['se','ci95']);
    check(Number.isFinite(se)&&se>=0&&Array.isArray(ci95)&&ci95.length===2);
    near(ci95[0],point-se*d.critical);
    near(ci95[1],point+se*d.critical);
  }
  keys(a,['primaryDirection','conditions','advantage']);
  keys(a.conditions,['positiveOverTrainingMean','positiveOverOriginal','matchedBelowMismatch']);
  const {trainingMeanGain:g,originalGain:u}=j;
  check(a.primaryDirection===(g.se===0?'degenerate':g.ci95[0]>0?'lower-error':
    g.ci95[1]<0?'higher-error':'uncertain'));
  check(a.conditions.positiveOverTrainingMean===(g.se>0&&g.ci95[0]>0)&&
    a.conditions.positiveOverOriginal===(u.se>0&&u.ci95[0]>0)&&
    a.conditions.matchedBelowMismatch===(equalCenter.terms.calibrated<equalCenter.terms.calibratedMismatch)&&
    a.advantage===Object.values(a.conditions).every(Boolean));
}

export function reconcileCalibration(report,paired=CONNECTOME_CONTRASTS) {
  check(verifyContrasts(paired));
  keys(report,['assessment','attribution','centers','checks','codeLock','codeSha256','coverage',
    'dependencySha256','design','doi','equalCenter','equalPerson','files','jackknife','license','limits',
    'planSha256','protocol','publicationDoi','runtime','schema']);
  const {coverage:c,checks:a,dependencySha256:deps}=report;
  check(report.schema==='cerebro-connectome-calibration-v1'&&report.protocol===plan&&
    report.planSha256==='f46892b98dca2583c6ff651d72a234639d9e79a2735f5ef3066c5fa1ab245108'&&
    report.codeLock==='076bda6762f901b17c184b5489485c91248cc6916739a2a95fa221c781151128'&&
    report.license==='CC BY 4.0'&&report.doi===paired.doi&&report.publicationDoi==='10.1016/j.neuroimage.2021.117864'&&
    report.runtime.python==='3.12.16'&&report.runtime.numpy===paired.numpy&&report.runtime.scipy===paired.scipy&&
    report.runtime.numericalThreads===1&&deps['scripts/connectome.lock.json']===paired.manifestSha256&&
    deps['web/lib/connectome-evidence.mjs']==='2d22157ebd99ebcbb1da90e31b112f97929d7e2b56fddb5778b28b631be6466c');
  for(const [key,value] of Object.entries(paired.codeSha256))check(deps['scripts/'+key]===value);
  keys(report.files,[archive]);
  keys(report.files[archive],['bytes','md5','sha256']);
  for(const key of ['bytes','md5','sha256'])check(report.files[archive][key]===paired.files[archive][key]);
  check(a.verifiedPriorLosses===15&&a.originalFoldRefits===4&&a.deletionFoldRefits===288&&
    a.independentPanelGroups===4&&a.commonShiftChecks===4&&a.heldTargetAlterations===4&&
    a.pairedReaderAgreement===true&&a.pairingDifferenceInvariant===true&&a.generated.enumeratedCases===6&&
    a.generated.negativeControls===4&&a.generated.zeroSpread===true&&a.generated.opposingDirection===true);
  const counts=c.pairedSessionsPerPerson;
  keys(counts,['1','2','3']);
  check(counts[1]===46&&counts[2]===3&&counts[3]===23&&c.people===counts[1]+counts[2]+counts[3]&&
    c.sessions===counts[1]+2*counts[2]+3*counts[3]&&c.groups===4&&c.localEegReferences===4&&
    c.atlas==='desikan'&&c.regions===68&&c.edges===c.regions*(c.regions-1)/2&&c.eegMethod==='cohi'&&
    Array.isArray(c.eegBands)&&c.eegBands.join(',')==='delta,theta,alpha,beta,gamma'&&c.eegBands.length===5);
  keys(report.centers,names);
  const rows=names.map(name=>report.centers[name]);
  for(const name of names)verifyGroup(report.centers[name],paired.coverage.centers[name]);
  for(const k of ['people','sessions','targetPanels','orderedComparisons'])check(sum(rows.map(r=>r[k]))===c[k]);
  for(const policy of ['equalCenter','equalPerson']) {
    const row=report[policy];
    keys(row,['terms','effects']);
    verifyTerms(row);
    for(const k of terms) near(row.terms[k],sum(rows.map(r=>r.terms[k]*(policy==='equalCenter'?1/c.groups:r.people/c.people))));
  }
  verifyUncertainty(report);
  return report;
}

export async function verifiedCalibration(text=calibrationText) {
  check(typeof text==='string'&&await sha256(text)===calibrationDigest);
  const report=freeze(reconcileCalibration(JSON.parse(text)));
  check(await sha256(JSON.stringify(report.codeSha256))===report.codeLock);
  check(await sha256(JSON.stringify(report.dependencySha256))==='514a740a39ca968bc868477e52bae1bf089105b3e7f3ced578b8b08a0019e054');
  // Twelve-place quantization is identical for all 15 original losses. The unit test rebuilds
  // this fingerprint directly from the original published model, without a map import here.
  const all=[...names.map(id=>report.centers[id]),report.equalCenter];
  const recovered=all.map(({terms:t})=>[t.trainingMean,t.original,t.originalMismatch].map(v=>Math.round(v*1e12)));
  check(await sha256(JSON.stringify(recovered))===priorLossDigest);
  function review(scope='equalCenter',comparator='trainingMean') {
    for(const [value,choices] of [[scope,calibrationScopes],[comparator,calibrationComparators]])
      check(typeof value==='string'&&Object.hasOwn(choices,value));
    const rows=Object.keys(calibrationScopes).map(key=>{
      const pooled=!Object.hasOwn(centers,key);
      const {terms,effects}=pooled?report[key]:report.centers[key];
      return Object.freeze({key,pooled,label:calibrationScopes[key],terms,
        count:pooled?report.coverage:report.centers[key],reference:terms[comparator],
        gain:effects[comparator+'Gain'],reduction:effects[comparator+'Reduction'],
        gain95:key==='equalCenter'?report.jackknife[comparator+'Gain'].ci95:null,
        reduction95:key==='equalCenter'?report.jackknife[comparator+'Reduction'].ci95:null});
    });
    return Object.freeze({scope,comparator,referenceLabel:calibrationComparators[comparator],rows:Object.freeze(rows),
      selected:rows.find(r=>r.key===scope),primary:scope==='equalCenter'&&comparator==='trainingMean',
      lowerErrors:rows.filter(r=>!r.pooled&&r.gain>0).length});
  }
  return Object.freeze({report,text,review});
}
