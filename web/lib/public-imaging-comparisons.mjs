// Menu metadata loads without study data. Each calculation verifies its own installed aggregate.
const groups={
  centerCalibration:{
    title:'Local EEG references for held-center fMRI',
    route:'connectome-contrasts',
    source:['Paired EEG and fMRI','1','Wirsich et al. · Zenodo','CC BY 4.0','https://doi.org/10.5281/zenodo.3905103'],
    variants:{
      mean:'Equal centers · training mean (primary)',
      original:'Equal centers · original EEG model',
      mismatch:'Equal centers · wrong EEG with same panel',
      peopleMean:'Equal people · training mean',
      peopleOriginal:'Equal people · original EEG model',
      peopleMismatch:'Equal people · wrong EEG with same panel'
    },
    limits:'Positive reduction favors calibration. Four local EEG references reduced error against the original model overall, yet every center lost to the training mean. The equal-center mismatch interval includes zero. Its absolute pairing difference is inherited from the original model. Equal-person results are descriptive. No clinical or new-site validation.'
  },
  visitTiming:{
    title:'Follow-up timing and apparent forecast error',
    route:'dallas-forecast',
    source:['Dallas Lifespan Brain Study','1.3.0 with 1.2.0 recall','Park et al. · OpenNeuro ds004856','CC0 1.0','https://doi.org/10.18112/openneuro.ds004856.v1.3.0'],
    variants:{
      Hmatch:'MRI · own vs other intervals (primary)',
      Hdistribution:'MRI · other intervals vs issued',
      Htotal:'MRI · own interval vs issued',
      Cmatch:'Recall · own vs other intervals',
      Cdistribution:'Recall · other intervals vs issued',
      Ctotal:'Recall · own interval vs issued'
    },
    limits:'Only the 4.5-year horizon was known at issue. Actual intervals use hindsight. For both outcomes the 95% interval for matching includes zero. Recall is descriptive. Subtracting six-decimal errors can differ by 0.000001 from the separately rounded paired estimate. Negative differences favor the second row. Only observed visits enter. No clinical use.'
  }
};
for(const group of Object.values(groups)){
  Object.freeze(group.source);
  Object.freeze(group.variants);
  Object.freeze(group);
}
export const imagingComparisons=Object.freeze(groups);

const calibrationChoices={
  mean:['equalCenter','trainingMean'],original:['equalCenter','original'],mismatch:['equalCenter','calibratedMismatch'],
  peopleMean:['equalPerson','trainingMean'],peopleOriginal:['equalPerson','original'],
  peopleMismatch:['equalPerson','calibratedMismatch']
};
const timingChoices={
  match:['ownMinusMismatched','mismatched','own'],
  distribution:['mismatchedMinusIssued','issued','mismatched'],
  total:['ownMinusIssued','issued','own']
};
const horizonLabels={issued:'Issued 4.5 years',own:'Own interval',mismatched:'Other intervals'};
const sign=(n,places)=>(n>0?'+':'')+n.toFixed(places).replace('-','−');

async function centerCalibration(variant,{row,contrast,near,check}) {
  const {verifiedCalibration,calibrationDigest}=await import('./connectome-calibration.mjs');
  const study=await verifiedCalibration();
  const [policy,comparator]=calibrationChoices[variant];
  const {selected,referenceLabel}=study.review(policy,comparator);
  const {centers,coverage,assessment}=study.report;
  const balanced=policy==='equalCenter';
  // Panel and session counts are dependent. Each center or each person gets one vote.
  const pool=key=>Object.values(centers).reduce((total,{terms,people})=>
    total+terms[key]*(balanced?1:people),0)/(balanced?coverage.groups:coverage.people);
  near(pool(comparator),selected.reference);
  near(pool('calibrated'),selected.terms.calibrated);
  near(pool('originalMismatch')-pool('original'),pool('calibratedMismatch')-pool('calibrated'));
  check(assessment.primaryDirection==='higher-error'&&!assessment.advantage&&
    Object.values(centers).every(r=>r.terms.calibrated>r.terms.trainingMean));
  const uncertainty=balanced?'95% interval '+selected.gain95.map(x=>sign(100*x,3)+'%').join(' to '):
    'Descriptive point estimate';
  const scope=selected.label+' · '+coverage.groups+' groups · '+coverage.people+' people · '+
    coverage.sessions+' sessions · '+uncertainty;
  return contrast(calibrationDigest,scope,'Mean squared error','reduction',
    row(referenceLabel,selected.reference),row('Four local EEG references',selected.terms.calibrated),
    100*selected.gain);
}

async function visitTiming(variant,{row,contrast,near,check}) {
  const {verifiedDallas}=await import('./dallas-forecast.mjs');
  const {verifiedDallasCompleteCase}=await import('./dallas-complete-case.mjs');
  const {verifiedDallasTiming,dallasTimingDigest}=await import('./dallas-timing.mjs');
  const original=await verifiedDallas();
  const complete=await verifiedDallasCompleteCase(undefined,original.text);
  const timing=await verifiedDallasTiming(original,complete);
  const key=variant[0];
  const [name,first,second]=timingChoices[variant.slice(1)];
  const {row:outcome,contrast:published,design}=timing.review(key,name);
  const {observed,missing,orderedAssignments,lossMinusPersistence:loss}=outcome;
  check(observed+missing===design.issued&&orderedAssignments===observed*(observed-1)&&
    observed>complete.report.common&&design.nominalYears===4.5);
  // The release rounds each arm and each paired estimate separately. Preserve the
  // exact published arms, and show the reported estimate and interval alongside.
  const units=value=>Math.round(1e6*value);
  const delta=units(loss[second])-units(loss[first]);
  near(delta/1e6,loss[second]-loss[first]);
  check(Math.abs(delta-units(published.difference))<=1);
  const scope=(key==='H'?'MRI':'Recall')+' · '+observed+' of '+design.issued+' held-out people · '+
    orderedAssignments+' dependent pairs · Published difference '+sign(published.difference,6)+
    ' · 95% interval '+published.ci95.map(x=>sign(x,6)).join(' to ');
  return contrast(dallasTimingDigest,scope,'Mean absolute error minus persistence',key,
    row(horizonLabels[first],loss[first]),row(horizonLabels[second],loss[second]),delta/1e6);
}

export async function computeImagingComparison(input,helpers) {
  const {check}=helpers;
  check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===2&&
    Object.hasOwn(input,'study')&&Object.hasOwn(input,'variant'));
  const {study,variant}=input;
  check(typeof study==='string'&&Object.hasOwn(imagingComparisons,study)&&typeof variant==='string'&&
    Object.hasOwn(imagingComparisons[study].variants,variant),'Choose a listed imaging comparison.');
  return study==='centerCalibration'?centerCalibration(variant,helpers):visitTiming(variant,helpers);
}
