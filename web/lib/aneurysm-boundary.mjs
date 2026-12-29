// Reconcile aggregate-only boundary measurements with the earlier overlap audit.
// These assertions describe this particular frozen release, not generic HD95 identities.
import {sha256} from './science.mjs';
import {aneurysmDigests,cohorts,reconcileAneurysm} from './aneurysm-review.mjs';
import {boundaryReportText} from './aneurysm-boundary-evidence.mjs';

export const boundaryDigest='e5fca2f48671a7e54b69f8f868303572e7d7999ab9bc47b8244d3d2c593b6544';
const plan='0a7f1454608173e4ba78ba3945c7165f12791f4f';
const code='4cae7499f4fe96672e57c3ce457503bd865859d4';
const publication='2a8bbd8bbe13a0992c5c2182500ff4a4b2f72b8b';
const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
export const boundaryLinks=Object.freeze({
  plan:repo+plan+'/docs/ANEURYSM-BOUNDARY-PLAN.md',
  results:repo+publication+'/docs/ANEURYSM-BOUNDARY-RESULTS.md',
  reference:repo+code+'/scripts/aneurysm_boundary.py',
  comparator:repo+code+'/web/lib/lesion-boundaries.mjs'
});
const check=ok=>{if(!ok)throw Error('Inconsistent boundary study release or selection.');};
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-12;
const unit=x=>Number.isFinite(x)&&x>=0&&x<=1;
const exact=(a,b)=>typeof a==='object'&&a!==null&&Object.keys(a).length===Object.keys(b).length&&
  Object.entries(b).every(([k,v])=>Object.hasOwn(a,k)&&a[k]===v);

export function reconcileBoundary(r,{original,followup}){
  const included=reconcileAneurysm(original,followup);
  check(r.schema==='cerebro-aneurysm-boundary-v1'&&r.status==='measured'&&r.scope==='synthetic-index-shifts'&&
    r.plan===plan&&r.planSha256==='833a59a48816725c417176f10f567b656dad0c7df9068564f478f94424c52961'&&
    r.method==='cerbro-voxel-centre-boundaries-v1'&&r.toleranceMm===.5&&r.bootstrapDrawsPerGroup===10_000&&
    r.codeLock==='af6bee841b58c7b4ac85494507b218b7ab9a94126375da67f5b23b88c8a19320'&&
    r.codeSha256['web/lib/lesion-masks.mjs']===followup.codeSha256['lesion-masks.mjs']&&
    r.codeSha256['web/lib/lesion-boundaries.mjs']==='eba38845c4702875d5dc4e2592faa6629d072451e67b7bc9ed9dca0cd0e9be64');
  check(r.exactPriorReplay===true&&r.methodAssignment==='unknown'&&r.originalReportSha256===aneurysmDigests.original&&
    r.followupReportSha256===aneurysmDigests.followup&&
    r.readerReportSha256==='e208b44d23d94fa7e89a01f275534816968e151c471be0f9f0511d06ae52b73e');
  for(const k of ['inputsSha256','dataset','doi','release','license','credit','verifiedInputs'])check(r[k]===original[k]);
  check(exact(r.versions,{...followup.versions,scipy:'1.15.3'})&&r.verifiedListings===Object.keys(original.manifestSha256).length);
  check(exact(r.headers,followup.headers)&&Object.keys(r.groups).length===2);
  const c=r.checks,prior=followup.checks;
  check(c.identities===prior.checkedCrops&&c.affineRejections===prior.rejectedAffineControls&&
    c.exactShiftedForegrounds===prior.shiftedPairs&&c.swaps===prior.shiftedPairs&&
    c.independentComparisons===prior.shiftedPairs&&c.independentComparisons-included.directions===6&&
    c.clippedShifts===1&&c.unclippedStepChecks===prior.shiftedPairs-c.clippedShifts&&
    c.maxDiceDiscrepancy===0&&c.maxDistanceDiscrepancyMm===0);
  for(const key of Object.keys(cohorts)){
    const row=r.groups[key],old=followup.groups[key],m=row.means;
    for(const k of ['expectedIdentifiers','identifiers','visits','masks','directions'])check(row[k]===old[k]);
    check(row.seed===(key==='primary'?394911:394912));
    check([m.missedFraction,m.excessFraction,m.surfaceDice,m.voxelDice].every(unit)&&near(m.voxelDice,old.means.dice));
    const priorStep=(old.means.iStepMm+old.means.jStepMm+old.means.kStepMm)/3;
    check(near(m.stepMm,priorStep)&&near(m.hd95Mm,m.stepMm));
    const interval=row.meanHd95IntervalMm;
    check(Array.isArray(interval)&&interval.length===2&&interval.every(v=>Number.isFinite(v)&&v>=.4&&v<=.55)&&
      interval[0]<m.hd95Mm&&interval[1]>m.hd95Mm);
    // Without clipping, translating the entire boundary preserves both point counts.
    // Then its Dice complement is exactly the average of the two error fractions.
    if(old.means.clipped===0)check(near(1-m.surfaceDice,(m.missedFraction+m.excessFraction)/2));
  }
  return Object.freeze(included);
}

function freeze(value){
  if(value&&typeof value==='object'){
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

export async function verifiedBoundary(prior,text=boundaryReportText){
  check(typeof text==='string'&&await sha256(text)===boundaryDigest);
  for(const key of ['original','followup']){
    const previous=prior[key+'Text'];
    check(typeof previous==='string'&&await sha256(previous)===aneurysmDigests[key]&&
      JSON.stringify(prior[key])===JSON.stringify(JSON.parse(previous)));
  }
  const report=freeze(JSON.parse(text));
  const files=Object.keys(report.codeSha256).sort().map(k=>[k,report.codeSha256[k]]);
  check(await sha256(JSON.stringify(files))===report.codeLock);
  const included=reconcileBoundary(report,prior);
  function select(cohort='primary'){
    check(typeof cohort==='string'&&Object.hasOwn(cohorts,cohort));
    return Object.freeze({cohort,group:report.groups[cohort],report,included});
  }
  return Object.freeze({text,report,included,select});
}
