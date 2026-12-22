import {cueOverlap} from './cue-overlap.mjs';
import {windowBreakdown} from './sleep-overlap.mjs';
import { evidence as transfer } from './eeg-transfer-evidence.mjs';
import { evidence as cho } from './cho-evidence.mjs';
import { evidence as sleep } from './sleep-evidence.mjs';
import { accuracyTie, cueSensitivity, pairedErrors, reweight } from './paired-errors.mjs';

export const cohorts = {
  cho:['Cho · gain corrected',cho.external],
  graz:['Graz · both days',transfer.external],
  source:['PhysioNet · held out',transfer.sourceTest],
  T:['Graz · day T',transfer.byDay.T],
  E:['Graz · day E',transfer.byDay.E],
  calibrated:['Graz · personal calibration, day E',transfer.calibrated],
  sensitivity:['Cho · original exclusions only',cho.sensitivity]
};
export const modelNames = {
  post:'Local EEG after cue', spatial:'Spatial EEG after cue',
  pre:'Local EEG before cue', earlySpatial:'Spatial EEG before cue',
  muscle:'Muscle after cue', musclePre:'Muscle before cue', sequence:'Cue history only',
  eye:'Eye channels only', transferLocal:'Frozen local EEG', transferSpatial:'Frozen spatial EEG'
};
export const sleepModels = { eeg:'EEG',combined:'EEG and EOG', eog:'EOG',progress:'Recording progress' };
export const sleepScopes = { full:'Full recordings',sleepContext:'Sleep with 30-minute margins' };
export const stages = ['Wake','Stage 1','Stage 2','Stages 3 + 4','REM'];
export const limits = 'Descriptive analysis of pooled counts. The bounds express possible overlap, not sampling uncertainty. Conditional prediction rates stay fixed when the class proportions change. No new participants, retraining or clinical inference.';
const requireValue = ok => { if (!ok) throw Error('Inconsistent sensitivity inputs'); };
function pair(models, a, b) {
  requireValue(a !== b && Object.hasOwn(models,a) && Object.hasOwn(models,b));
  return [models[a].confusion,models[b].confusion];
}
export function motorReport(cohort, a, b, right) {
  requireValue(Object.hasOwn(cohorts,cohort));
  const [title,data] = cohorts[cohort];
  const [before,after] = pair(data.models,a,b);
  const result = cueSensitivity(before,after,right);
  requireValue(result.comparison.n === data.trials);
  const ref = cohort === 'cho' || cohort === 'sensitivity' ? cho : transfer;
  return {schema:'cerbro-cue-sensitivity-v1', cohort, title, participants:data.participants,
    baselineKey:a, alternativeKey:b, baselineMatrix:before, alternativeMatrix:after,
    observedAccuracyTie:accuracyTie(before,after),
    personMeanBalancedChange:data.models[b].balancedAccuracy-data.models[a].balancedAccuracy,
    ...result, overlap:cueOverlap(cohort,a,b,result.comparison), protocol:ref.protocol, attribution:ref.attribution,
    amendment:ref.amendment ?? null, limits};
}

export function sleepReport(scope, a, b, target='observed', wake=null) {
  requireValue(Object.hasOwn(sleepScopes,scope));
  const group = sleep[scope], [before,after] = pair(group.models,a,b);
  const comparison=pairedErrors(before,after);
  requireValue(comparison.n === group.epochs && comparison.rows.length === stages.length);
  const observed=comparison.rows.map(r=>r.support/comparison.n);
  let shares;
  if (target === 'observed') shares=observed;
  else if (target === 'equal') shares=observed.map(()=>1/observed.length);
  else if (target === 'wake') {
    requireValue(Number.isFinite(wake) && wake > 0 && wake < 1);
    shares=observed.map((p,i)=>i ? (1-wake)*p/(1-observed[0]) : wake);
  } else throw Error('Unknown target distribution');
  const baseline=reweight(before,shares), alternative=reweight(after,shares);
  for(const key of [a,b]) {
    const m=group.models[key], check=reweight(m.confusion,observed);
    requireValue(Math.abs(check.macroF1-m.macroF1)<1e-12 && Math.abs(check.accuracy-m.accuracy)<1e-12);
  }
  return {schema:'cerbro-sleep-sensitivity-v1',scope,target,participants:sleep.participants,
    stages,observed,windowComparison:windowBreakdown(a,b),baselineKey:a,alternativeKey:b,baselineMatrix:before,alternativeMatrix:after,
    observedAccuracyTie:accuracyTie(before,after),
    comparison,baseline,alternative,delta:alternative.accuracy-baseline.accuracy,
    macroF1Change:alternative.macroF1-baseline.macroF1,attribution:sleep.attribution,
    doi:sleep.doi,featuresSha256:sleep.featuresSha256,limits};
}
