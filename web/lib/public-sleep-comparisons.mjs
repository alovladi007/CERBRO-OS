// This menu can load without either report. Each calculation verifies its own
// release and the preceding Telemetry measurements before returning any rows.
const source=Object.freeze(['Sleep-EDF Expanded · Telemetry','1.0.0','Kemp · PhysioNet',
  'ODC-By 1.0','https://doi.org/10.13026/C2X676']);
const stages={wake:['W','Wake'],stage1:['1','Stage 1'],stage2:['2','Stage 2'],
  deep:['3+4','Stages 3 and 4'],rem:['R','REM']};
const stageChoices=Object.fromEntries(Object.entries(stages).map(([key,[,label]])=>[key,label+' versus other stages']));
export const sleepComparisons=Object.freeze({
  sleepCoverage:Object.freeze({title:'Which sleep epochs did the amplitude screen exclude?',route:'sleep-validation',source,
    variants:Object.freeze({all:'All rated exclusions · EOG only versus EEG only',...stageChoices,
      recurrence:'Recurring loss · same versus different people'}),
    limits:'The channel comparison keeps joint losses in the denominator. Stage comparisons pool rated epochs across 44 nights. Recurrence compares the smaller loss rate in each night pair. Pairs reuse recordings. No excluded epoch received a prediction.'}),
  sleepRepeat:Object.freeze({title:'How much did sleep agreement vary between nights?',route:'sleep-validation',source,
    variants:Object.freeze({observed:'Observed agreement gaps',lower:'Equal stage weights · lower bound',
      upper:'Equal stage weights · upper bound'}),
    limits:'Each gap is the absolute difference in agreement with technician ratings on retained epochs. The same 44 nights supply all pairs. The observed contrast’s participant bootstrap interval includes zero. Equal-stage bounds describe one missing stage in one night and can be conservative. They have no confidence level.'})
});

const pairScope=r=>r.matchedPairs+' same-person pairs · '+r.mismatchedPairs+' different-person pairs';

export async function computeSleepComparison({study,variant},{row,contrast,near,check}){
  check(typeof study==='string' && typeof variant==='string' && Object.hasOwn(sleepComparisons,study)
    && Object.hasOwn(sleepComparisons[study].variants,variant));
  if(study==='sleepCoverage'){
    const {verifiedSleepCoverage,sleepCoverageDigest:digest}=await import('./sleep-coverage.mjs');
    const r=await verifiedSleepCoverage();
    if(variant==='all'){
      const {masks,eegOnly,eogOnly,both}=r.patterns.rated,excluded=r.audit.amplitude;
      // Either or both EEG channels, with the eye signal in range. Keep
      // joint EEG and EOG exclusions in the denominator of both shares.
      const eeg=masks[1]+masks[2]+masks[3],eye=masks[4];
      check(eeg===eegOnly && eye===eogOnly && eeg+eye+both===excluded && excluded===r.rated-r.retained);
      return contrast(digest,excluded+' rated exclusions · '+both+' with both signal types outside limits',
        'Share of all rated exclusions (%)','difference',
        row('EEG only',eeg,excluded,100),row('Eye channel only',eye,excluded,100),100*(eogOnly-eegOnly)/excluded);
    }
    if(variant==='recurrence'){
      const c=r.recurrence;
      return contrast(digest,pairScope(c),'Mean smaller loss rate per pair (%)','difference',
        row('Different people',c.mismatchedMinimum.value,null,100),
        row('Same person',c.matchedMinimum.value,null,100),100*c.difference.value);
    }
    // Compare disjoint rated groups. Pool counts before dividing, because
    // the four reference categories contribute different numbers of epochs.
    const [code,label]=stages[variant],index=r.stages.indexOf(code);
    check(index>=0);
    const target=r.stageResults[index],others=r.stageResults.filter((_,i)=>i!==index);
    const total=k=>others.reduce((n,s)=>n+s[k],0);
    const rated=total('rated'),excluded=total('excluded');
    check(others.length===4 && rated>0 && rated+target.rated===r.rated &&
      excluded+target.excluded===r.audit.amplitude);
    const reference=(r.audit.amplitude-target.excluded)/(r.rated-target.rated);
    near(excluded/rated,reference);
    near(target.excluded/target.rated,target.lossRate.value);
    return contrast(digest,r.rated+' rated epochs · '+r.nights+' nights','Share of rated epochs excluded (%)','difference',
      row('Other four stages pooled',excluded,rated,100),
      row(label,target.excluded,target.rated,100),
      100*(target.lossRate.value-reference));
  }
  const {verifiedSleepRepeatability,sleepRepeatabilityDigest:digest,repeatabilityComparison}=
    await import('./sleep-repeatability.mjs');
  const r=await verifiedSleepRepeatability(),m=repeatabilityComparison(r,variant);
  const observed=variant==='observed',lower=variant==='lower';
  // The release already expresses gaps in percentage points. A lower
  // contrast subtracts the upper same-person gap from the lower control gap.
  const same=observed?'Same person':lower?'Same person · upper gap':'Same person · lower gap';
  const other=observed?'Different people':lower?'Different people · lower gap':'Different people · upper gap';
  return contrast(digest,pairScope(r),'Mean absolute agreement gap (points)','difference',
    row(same,m.matched.estimate),row(other,m.mismatched.estimate),m.contrast.estimate);
}

// Appending a separate group preserves the order and the exact published
// arithmetic of the earlier releases. The transfer target is the primary source.
export const transferScopes=Object.freeze({full:'Full recordings',sleepContext:'Sleep context'});
export const transferMixes=Object.freeze({observed:'Observed shares',cassette:'Cassette shares',
  telemetry:'Telemetry shares',equal:'Equal stage shares'});
const profiles=Object.entries(transferScopes).flatMap(([scope,label])=>
  Object.entries(transferMixes).map(([mix,name])=>({scope,mix,id:scope+'-'+mix,label:label+' · '+name})));
export const sleepTransferGroup=Object.freeze({
  title:'How does the sleep stage mix affect the gain from adding EOG?',
  source:Object.freeze(['Sleep-EDF Expanded · Cassette and Telemetry',...source.slice(1)]),
  route:'sleep-transfer',variants:Object.freeze(Object.fromEntries(profiles.map(p=>[p.id,p.label]))),
  limits:'The gain is agreement with human ratings for EEG plus EOG minus EEG alone, in percentage points. These linear models use held-out folds for Cassette and a full refit for Telemetry. Standardization holds within-stage gains fixed. Epochs repeat within people. Missing predictions and causal effects are unresolved.'
});

export async function computeTransfer(variant,{check,row,contrast}) {
  const selected=profiles.find(x=>x.id===variant);
  check(selected);
  const {scope,mix}=selected;
  const {verifiedSleepTransfer,transferProfile}=await import('./sleep-transfer.mjs');
  const report=await verifiedSleepTransfer(),s=report.retained[scope],p=transferProfile(report,scope,mix);
  const measure=(label,group,value)=>mix==='observed'?
    row(label,group.netCorrect,group.epochs,100):row(label,value,null,100);
  return contrast(report.digest,selected.label,'Gain in agreement (pp)','difference',
    measure('Cassette',s.cassette,p.cassette),measure('Telemetry',s.telemetry,p.telemetry),100*p.difference);
}
