// Public counts can check the pooled arithmetic. Person-level resampling stays offline.
import {stageMix} from './sleep-stage-mix-evidence.mjs';
import {transitions} from './sleep-transitions-evidence.mjs';
import {verifiedTransitions} from './sleep-transitions.mjs';
import {telemetry} from './sleep-telemetry-evidence.mjs';
import {sha256} from './science.mjs';

export const stageMixDigest='87955a43217514c252762792caaffb7136efb621f48ccd06875f6de08e69ab9d';
const protocol='6959007574f4902e34df608f85554a77c8bc9a00';
const keys=['stage','stageQuarter'];
const counts=['changes','changeErrors','supported','supportedErrors','unsupported','stable','stableErrors',
  'comparators','comparatorErrors','unpaired','unpairedErrors','supportedNights','supportedStrata'];
const estimates=['support','lowerBound','upperBound','supportedChangeError','standardizedStableError',
  'supportedVsAllStable','adjustedExcess','supportShift','weightingShift'];
const check=ok=>{if(!ok) throw Error('Sleep stage comparisons do not match the published evidence.');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const exact=(x,names)=>check(x && typeof x==='object' && !Array.isArray(x) &&
  Object.keys(x).length===names.length && names.every(k=>Object.hasOwn(x,k)));
const close=(a,b)=>check(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<1e-12);
const sum=xs=>xs.reduce((a,b)=>a+b,0);

function validateCounts(c,strataPerNight) {
  exact(c,counts);
  check(counts.every(k=>Number.isSafeInteger(c[k]) && c[k]>=0 && c[k]<=39835));
  check(c.changes===c.supported+c.unsupported && c.supportedErrors<=c.supported &&
    c.supportedErrors<=c.changeErrors && c.changeErrors-c.supportedErrors<=c.unsupported &&
    c.unpairedErrors<=c.unpaired && c.comparators<=c.stable && c.comparatorErrors<=c.comparators &&
    c.comparatorErrors<=c.stableErrors && c.stableErrors-c.comparatorErrors<=c.stable-c.comparators);
  check(c.supportedNights<=44 && c.supportedNights<=c.supportedStrata &&
    c.supportedStrata<=strataPerNight*c.supportedNights && c.supportedStrata<=c.supported &&
    c.supportedStrata<=c.comparators && Boolean(c.supportedStrata)===Boolean(c.supported) &&
    Boolean(c.supportedStrata)===Boolean(c.comparators));
}

function validateEstimates(rows,names) {
  exact(rows,names);
  for(const name of names) {
    const item=rows[name];
    exact(item,['value','bootstrap95']);
    const lower=name==='support' || name.endsWith('Error') ? 0 : -1;
    check(Array.isArray(item.bootstrap95) && item.bootstrap95.length===2 &&
      item.bootstrap95[0]<=item.bootstrap95[1] &&
      [item.value,...item.bootstrap95].every(x=>Number.isFinite(x) && x>=lower && x<=1));
  }
}

export function reconcileStageMix(r,prior=transitions,study=telemetry) {
  check(r.schema==='cerebro-sleep-stage-mix-v1' && r.protocol===protocol &&
    r.transferPlan===study.plan && r.transitionPlan===prior.protocol &&
    r.features===prior.features && r.index===prior.index && r.doi===prior.doi &&
    r.license===prior.license && r.attribution===study.attribution && same(r.stages,prior.stages) &&
    r.nights===44 && r.nights===prior.nights && r.people===22 && r.people===prior.people &&
    r.epochs===prior.epochs && r.trailingSeconds===study.trailingSeconds &&
    r.model==='combined' && r.scope==='full' && r.bootstrap.unit==='participant' &&
    r.bootstrap.draws===10000 && r.bootstrap.seed===820);
  exact(r.audit,['epochs','unknown','movement','amplitude']);
  check(Object.keys(r.audit).every(k=>r.audit[k]===study.audit[k]) &&
    r.epochs===r.audit.epochs-r.audit.unknown-r.audit.movement-r.audit.amplitude);
  const crude=r.crude;
  validateEstimates(crude,['changeError','stableError','crudeExcess']);
  close(crude.changeError.value-crude.stableError.value,crude.crudeExcess.value);
  for(const key of keys) {
    const {total,byStage,estimates:x}=r[key], parts=key==='stage'?1:4;
    check(Array.isArray(byStage) && byStage.length===5);
    validateCounts(total,5*parts);
    check(total.changes+total.stable+total.unpaired===r.epochs && total.supportedNights===r.nights);
    for(const [i,row] of byStage.entries()) {
      validateCounts(row,parts);
      for(const [group,field,wrong] of [['change','changes','changeErrors'],['stable','stable','stableErrors'],
        ['unpaired','unpaired','unpairedErrors']]) {
        const matrixRow=prior.groups[group].confusion.combined[i];
        check(row[field]===sum(matrixRow) && row[wrong]===row[field]-matrixRow[i]);
      }
      const broad=r.stage.byStage[i];
      for(const name of ['supported','supportedErrors','supportedNights','comparators','comparatorErrors'])
        check(row[name]<=broad[name]);
      check(row.supported-row.supportedErrors<=broad.supported-broad.supportedErrors &&
        row.comparators-row.comparatorErrors<=broad.comparators-broad.comparatorErrors);
    }
    for(const name of counts.filter(k=>k!=='supportedNights')) close(total[name],sum(byStage.map(row=>row[name])));
    validateEstimates(x,estimates);
    close(x.upperBound.value-x.lowerBound.value,1-x.support.value);
    close(x.supportedChangeError.value-x.standardizedStableError.value,x.adjustedExcess.value);
    close(x.supportedChangeError.value-crude.stableError.value,x.supportedVsAllStable.value);
    close(x.supportedVsAllStable.value+x.weightingShift.value,x.adjustedExcess.value);
    close(crude.crudeExcess.value+x.supportShift.value,x.supportedVsAllStable.value);
    check(x.lowerBound.value<=x.upperBound.value &&
      x.lowerBound.bootstrap95.every((v,i)=>v<=x.upperBound.bootstrap95[i]) &&
      x.lowerBound.value>=crude.changeError.value-1 && x.upperBound.value<=crude.changeError.value &&
      x.support.value<=r.stage.estimates.support.value);
  }
  return true;
}

export async function verifiedStageMix(input=stageMix) {
  // Snapshot before awaiting so a caller cannot change the report during verification.
  const serialized=JSON.stringify(input), report=JSON.parse(serialized);
  const {report:prior}=await verifiedTransitions();
  reconcileStageMix(report,prior);
  check(await sha256(serialized)===stageMixDigest);
  return report;
}

export function stageMixCounts(report,design,stage='all') {
  check(keys.includes(design) && ['all','0','1','2','3','4'].includes(stage));
  const c=stage==='all' ? report[design].total : report[design].byStage[Number(stage)];
  return {...c,pooledSupport:c.changes ? c.supported/c.changes : null};
}
