// Timing is a separate hindsight sensitivity. It cannot replace any issued prediction.
import {sha256} from './science.mjs';
import {dallasDigest,reconcileDallas} from './dallas-forecast.mjs';
import {dallasCompleteCaseDigest,reconcileDallasCompleteCase} from './dallas-complete-case.mjs';
import {dallasTimingText} from './dallas-timing-evidence.mjs';

export const dallasTimingDigest='ba597b18edb8e54d29062b736e9eb23ba78204aa25e6517297fa72eb48a087fd';
const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const plan='13519405ff80e05cd3b70abe6edf6e62ed9c7f71';
const method='73284f91d88bca887b7b1aa2a281d5122ab40f04';
const release='54cedd8b2e748c957150a19acbefbf7bc61f2c7a';
export const dallasTimingLinks=Object.freeze({
  plan:repo+plan+'/docs/DALLAS-TIMING-PLAN.md',
  results:repo+release+'/docs/DALLAS-TIMING-RESULTS.md',
  method:repo+method+'/scripts/dallas_timing.py'
});
export const timingChoices=Object.freeze({
  ownMinusMismatched:'Own minus other intervals',
  mismatchedMinusIssued:'Other intervals minus issued',
  ownMinusIssued:'Own interval minus issued'
});
const pairs={
  ownMinusMismatched:['own','mismatched'],
  mismatchedMinusIssued:['mismatched','issued'],
  ownMinusIssued:['own','issued']
};
const check=ok=>{if(!ok)throw Error('Inconsistent Dallas timing release or selection.');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fields=(row,keys)=>check(row&&typeof row==='object'&&!Array.isArray(row)&&
  Object.keys(row).length===keys.length&&keys.every(key=>Object.hasOwn(row,key)));
const rounded=x=>Number.isFinite(x)&&Math.abs(x-Math.round(x*1e6)/1e6)<1e-12;
// Subtracting three independently rounded six-place values can use three half-units.
const reconciles=(x,y,places=3)=>Math.abs(x-y)<=places*.0000005+1e-12;

function checkOutcome(row,key,original,complete){
  fields(row,['unit','observed','missing','observedWithInterval','publishedMedianYears',
    'orderedAssignments','lossMinusPersistence','contrasts']);
  const old=original.outcomes[key],prior=complete.outcomes[key];
  const {observed:n,lossMinusPersistence:loss,contrasts}=row;
  check(row.unit===prior.unit&&n===old.observed&&row.missing===prior.missing&&
    n===row.observedWithInterval&&row.observedWithInterval===old.observedWithInterval&&
    row.publishedMedianYears===old.medianYears&&row.orderedAssignments===n*(n-1));
  fields(loss,['issued','own','mismatched']);
  check(Object.values(loss).every(rounded)&&reconciles(loss.issued,prior.publishedDifference,1));
  fields(contrasts,Object.keys(pairs));
  for(const [name,[first,second]] of Object.entries(pairs)){
    const item=contrasts[name];
    fields(item,['difference','ci95']);
    const {difference,ci95}=item;
    check(rounded(difference)&&reconciles(difference,loss[first]-loss[second]));
    check(Array.isArray(ci95)&&ci95.length===2&&ci95.every(rounded)&&ci95[0]<difference&&ci95[1]>difference);
  }
  check(reconciles(contrasts.ownMinusIssued.difference,
    contrasts.ownMinusMismatched.difference+contrasts.mismatchedMinusIssued.difference));
}

export function reconcileDallasTiming(report,original,complete){
  reconcileDallas(original);
  reconcileDallasCompleteCase(complete,original);
  fields(report,['schema','status','protocol','originalReportSha256','commonReportSha256','codeLock','codeSha256',
    'software','source','design','checks','outcomes','interpretation','limits']);
  const {design:d,checks:c,protocol:p}=report;
  check(report.schema==='cerebro.dallas-timing.v1'&&report.status==='measured'&&p.revision===plan&&
    p.sha256==='9f3aa74b7cbf98e5b865cafdb4b5fc71b458242dc76c132690516bf4a1584050'&&
    report.originalReportSha256===dallasDigest&&report.commonReportSha256===dallasCompleteCaseDigest&&
    report.codeLock==='cc56214f81f8aaf62841341118ac6b4c2122cabec12dae03605639547f91c5e3'&&
    same(report.source,complete.source)&&same(report.software,original.software));
  fields(report.codeSha256,['scripts/dallas_timing.py','tests/test_dallas_timing.py']);
  fields(c,['byteExactEarlierReports','constantIntervalControl','equalPairMargins','independentPointCheck',
    'independentRefitsAndPairSums','noSelfAssignments','originalForecasts','persistenceInvariant']);
  check(c.byteExactEarlierReports===2&&c.independentRefitsAndPairSums===10&&
    ['constantIntervalControl','equalPairMargins','independentPointCheck','noSelfAssignments',
     'originalForecasts','persistenceInvariant'].every(key=>c[key]===true));
  check(d.issued===complete.issued&&d.bothObserved===complete.common&&d.development===complete.design.development&&
    d.penalty===original.design.penalty&&d.nominalYears===original.design.horizonYears&&
    d.rule===complete.design.left&&d.reference===complete.design.right&&
    d.primary==='H.ownMinusMismatched'&&d.descriptive==='C');
  const bootstrap=d.bootstrap;
  check(bootstrap.draws===5000&&bootstrap.seed===4856004&&bootstrap.rng==='PCG64'&&
    bootstrap.pairedAcrossEndpoints===true&&bootstrap.distinctPeopleOnly===true&&bootstrap.refit===true&&
    bootstrap.unit==='participant'&&bootstrap.interpolation==='linear'&&same(bootstrap.percentiles,[2.5,97.5]));
  fields(report.outcomes,['C','H']);
  for(const key of ['H','C'])checkOutcome(report.outcomes[key],key,original,complete);
  return report;
}

function freeze(value){
  if(value&&typeof value==='object'){
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

export async function verifiedDallasTiming(original,complete,text=dallasTimingText){
  check(typeof text==='string'&&await sha256(text)===dallasTimingDigest);
  for(const [prior,digest] of [[original,dallasDigest],[complete,dallasCompleteCaseDigest]])
    check(typeof prior?.text==='string'&&await sha256(prior.text)===digest&&same(JSON.parse(prior.text),prior.report));
  const report=freeze(reconcileDallasTiming(JSON.parse(text),original.report,complete.report));
  check(await sha256(JSON.stringify(report.codeSha256))===report.codeLock);
  function review(key='H',choice='ownMinusMismatched'){
    check((key==='H'||key==='C')&&typeof choice==='string'&&Object.hasOwn(timingChoices,choice));
    const row=report.outcomes[key];
    return Object.freeze({key,choice,row,contrast:row.contrasts[choice],design:report.design,
      primary:key+'.'+choice===report.design.primary});
  }
  return Object.freeze({report,text,review});
}
