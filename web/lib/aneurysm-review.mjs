// Reconcile the two reports without opening any scan, participant, extension or mask in the browser.
import { sha256 } from './science.mjs';
import { indexReportText, extensionReportText } from './aneurysm-review-evidence.mjs';

const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const initialPlan='1dd718828b5736c2336b2a65c39e4cd91d5b5aee';
const followPlan='f218adc9c0c2936b031fbf6cafafe7e46b288933';
const publication='ed7f4741748b1a7f17b9fad67b15bbe30c785a65';
export const aneurysmDigests=Object.freeze({
  original:'00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172',
  followup:'4a2ca35a7b68e1147aad6fbfe96fa340d0dd90d42ec033609e701367d6e62eed'
});
export const aneurysmLinks=Object.freeze({
  originalPlan:repo+initialPlan+'/docs/ANEURYSM-INDEX-PLAN.md',
  originalResults:repo+followPlan+'/docs/ANEURYSM-INDEX-RESULTS.md',
  followPlan:repo+followPlan+'/docs/ANEURYSM-EXTENSIONS-PLAN.md',
  followResults:repo+publication+'/docs/ANEURYSM-EXTENSIONS-RESULTS.md',
  source:repo+followPlan+'/scripts/aneurysm_source.py',
  followCode:repo+publication+'/scripts/aneurysm_extensions.py',
  dataset:'https://doi.org/10.18112/openneuro.ds003949.v1.0.1',
  paper:'https://doi.org/10.1007/s12021-022-09597-0',
  license:'https://creativecommons.org/publicdomain/zero/1.0/'
});

export const cohorts=Object.freeze({primary:'Primary group',replication:'Replication group'});
export const stages=Object.freeze({combined:'Both registration steps',mni2struct:'Template to structural MRI',
  struct2tof:'Structural to vessel MRI'});
const check=valid=>{if(!valid) throw Error('Inconsistent aneurysm review release or selection.');};
const near=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<1e-12;
const unit=x=>Number.isFinite(x)&&x>=0&&x<=1;
const positive=x=>Number.isSafeInteger(x)&&x>0;
const total=(rows,key)=>rows.reduce((acc,row)=>acc+row[key],0);

function reconcileOriginal(a) {
  const {maskAudit:m,repeatRegistration:r,inventory:v}=a;
  check(a.schema==='cerebro-aneurysm-index-v1' && a.plan===initialPlan && a.dataset==='ds003949' &&
    a.release==='1.0.1' && a.license==='CC0' && a.assignment==='unverified');
  check(v.identifiers===284 && v.sessions===296 && v.maskIdentifiers===156 && v.maskSessions===167 &&
    v.masks===198 && v.maskBytes===20947315 && v.repeatIdentifiers===10 &&
    v.selectedMetricFiles===4*v.repeatIdentifiers && a.verifiedInputs===4+v.masks+v.selectedMetricFiles);
  check(m.status==='withheld' && m.eligibleMasks===0 && m.identifiersPassing===0 && m.visitsPassing===0 &&
    m.failedMaskReasons.extensions===151 && m.failedMaskReasons.units===47 &&
    m.failedMaskReasons.extensions+m.failedMaskReasons.units===v.masks &&
    m.repeatVolume.pairs===0 && m.repeatVolume.medianAbsoluteRelativeChange===null &&
    m.checks.checkedCrops===0 && m.checks.maxBrowserScoreDiscrepancy===null && m.completedBootstrapGroups===0);
  for(const [key,size] of [['primary',104],['replication',52],['unknown',156]]) {
    const row=m.groups[key];
    check(row.status==='withheld' && row.expectedIdentifiers===size && row.identifiers===0 &&
      row.visits===0 && row.masks===0 && row.directions===0 && !('means' in row) && !('gap95' in row));
  }
  check(r.status==='measured' && r.pairs===v.repeatIdentifiers && r.offDiagonalPairs===r.pairs*(r.pairs-1));
  for(const record of [r.combined,r.stages.mni2struct,r.stages.struct2tof]) {
    check(unit(record.within) && unit(record.between) && near(record.between-record.within,record.betweenMinusWithin));
  }
  for(const key of ['within','between','betweenMinusWithin'])
    check(near(r.combined[key],(r.stages.mni2struct[key]+r.stages.struct2tof[key])/2));
  const {permutations,noLarger,fraction}=r.exactTail;
  let possible=1;
  for(let i=2;i<=r.pairs;i++) possible*=i;
  check(possible===permutations && positive(noLarger) && noLarger<=possible && near(fraction,noLarger/possible));
}

export function reconcileAneurysm(original,followup) {
  reconcileOriginal(original);
  const {headers:h,checks:c,groups:g,coverageFloors:f}=followup;
  const {inventory:v,maskAudit:m}=original;
  check(followup.schema==='cerebro-aneurysm-extensions-v1' && followup.status==='measured' &&
    followup.plan===followPlan && followup.originalReportSha256===aneurysmDigests.original &&
    followup.methodAssignment==='unknown' && followup.bootstrapDrawsPerGroup===10000);
  for(const key of ['dataset','release','license','credit','inputsSha256']) check(original[key]===followup[key]);
  for(const [key,digest] of Object.entries(original.codeSha256)) check(followup.codeSha256[key]===digest);
  check(h.objects===v.masks && h.candidates===m.failedMaskReasons.extensions &&
    h.excludedNoUnits===m.failedMaskReasons.units && h.framedBlocks===h.candidates);
  check(c.checkedCrops===h.candidates && c.unsupportedCrops===0 && c.shiftedPairs===6*c.checkedCrops &&
    c.rejectedAffineControls===3*c.checkedCrops && c.maxBrowserScoreDiscrepancy===0 &&
    Object.keys(followup.candidateExclusions).length===0);
  check(f.primary===50 && f.replication===25 && f.masks===100 && Object.keys(g).length===2);
  const rows=Object.values(g);
  const included={};
  for(const k of ['expectedIdentifiers','identifiers','visits','masks','directions']) included[k]=total(rows,k);
  check(included.expectedIdentifiers===v.maskIdentifiers && included.identifiers===118 && included.visits===129 &&
    included.masks===h.candidates-1 && included.masks>=f.masks && included.directions===6*included.masks);
  for(const key of Object.keys(cohorts)) {
    const row=g[key], {means:x,gap95:interval}=row;
    check(row.status==='measured' && row.expectedIdentifiers===m.groups[key].expectedIdentifiers &&
      positive(row.identifiers) && row.identifiers>=f[key] && row.identifiers<=row.expectedIdentifiers &&
      positive(row.visits) && row.visits>=row.identifiers && positive(row.masks) &&
      row.masks>=row.visits && row.directions===6*row.masks);
    check([x.ceiling,x.dice,x.gap,x.jaccard,x.clipped].every(unit) && x.jaccard<=x.dice &&
      x.dice<=x.ceiling && near(x.ceiling-x.dice,x.gap) && (x.clipped>0 || near(x.ceiling,1)));
    check([x.iStepMm,x.jStepMm,x.kStepMm].every(step=>Number.isFinite(step)&&step>=.01&&step<=100));
    // This paired, frozen report has both intervals inside the common 0–0.20 display range.
    check(Array.isArray(interval) && interval.length===2 && interval.every(unit) &&
      interval[0]<=x.gap && interval[1]>=x.gap && interval[1]<=.2);
  }
  return included;
}

function freeze(value) {
  if(value && typeof value==='object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

export async function verifiedAneurysm(first=indexReportText,second=extensionReportText) {
  check(typeof first==='string' && typeof second==='string' &&
    await sha256(first)===aneurysmDigests.original && await sha256(second)===aneurysmDigests.followup);
  const original=freeze(JSON.parse(first)), followup=freeze(JSON.parse(second));
  const included=freeze(reconcileAneurysm(original,followup));
  function select(cohort='primary',stage='combined') {
    check(typeof cohort==='string' && Object.hasOwn(cohorts,cohort) &&
      typeof stage==='string' && Object.hasOwn(stages,stage));
    const r=original.repeatRegistration;
    const registration=stage==='combined'?r.combined:r.stages[stage];
    return {cohort,stage,group:followup.groups[cohort],registration,exactTail:stage==='combined'?r.exactTail:null};
  }
  function snapshot(cohort,stage) {
    const picked=select(cohort,stage);
    return {schema:'cerebro-aneurysm-review-v1',selection:{cohort:picked.cohort,stage:picked.stage},
      reportSha256:aneurysmDigests,links:aneurysmLinks,original,followup,
      scope:'One public release reused across both reports. Shift errors are synthetic. Annotation method is unknown. Repeat visits give global registration summaries only.'};
  }
  return Object.freeze({original,followup,included,select,snapshot,originalText:first,followupText:second});
}
