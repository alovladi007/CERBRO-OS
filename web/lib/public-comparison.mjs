// A bounded projection of distributed, digest-verified aggregate evidence.
// Never import a path, model, URL, metric or expression supplied by a project.
import {sha256} from './science.mjs';
import {sleepComparisons,computeSleepComparison,sleepTransferGroup,computeTransfer} from './public-sleep-comparisons.mjs';
import {imagingComparisons,computeImagingComparison} from './public-imaging-comparisons.mjs';
import {readerComparisons,computeReaderComparison} from './public-reader-comparisons.mjs';

export const COMPARISON_VERSION = 'public-counts-1';
const check = (ok,reason='The selected calculation cannot be reproduced from this release.') => {
  if (!ok) throw Error(reason);
};
const near = (a,b) => check(Number.isFinite(a) && Math.abs(a-b)<1e-9);
const eeg = ['EEGMMIDB','1.0.0','Schalk · PhysioNet','ODC-By 1.0','https://doi.org/10.13026/C28G6P'];
const chb = ['CHB-MIT scalp EEG','1.0.0','Guttag · PhysioNet','ODC-By 1.0','https://doi.org/10.13026/C2K01R'];
const sleep = ['Sleep-EDF Expanded · Telemetry','1.0.0','Kemp · PhysioNet','ODC-By 1.0','https://doi.org/10.13026/C2X676'];
const freeze = value => {
  if (value && typeof value==='object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

export const COMPARISONS = freeze({
  routing:{title:'Recovery of a channel swap',route:'routing-native',source:eeg,
    variants:{imagery:'Imagery · 1 µV',movement:'Movement · 1 µV',imageryNoisy:'Imagery · 5 µV',movementNoisy:'Movement · 5 µV'},
    limits:'The five-sample delay was a separate endpoint. Both task runs use the same 109 people. Software faults and a synchronized reference cannot establish device performance.'},
  staging:{title:'Eye channel and sleep staging',route:'sleep-transitions',source:sleep,
    variants:{change:'After a stage change',stable:'Stable stage',unpaired:'No adjacent reference'},
    limits:'Epochs are pooled across 44 nights. This weights longer recordings more heavily than the participant-mean comparison. Technician labels define the groups retrospectively.'},
  matching:{title:'Sleep errors after a rated change',route:'sleep-stage-mix',source:sleep,
    variants:{stage:'Match stage and night',stageQuarter:'Also match recording quarter'},
    limits:'These are published means across participants with supported comparisons. The unmatched epochs have no stable comparator. Individual participant errors cannot be reconstructed.'},
  budget:{title:'Sleep review workload',route:'sleep-review-budget',source:sleep,
    variants:{marginUniform:'Small margin versus uniform',disagreementUniform:'Disagreement first versus uniform',
      disagreementMargin:'Disagreement first versus small margin'},
    limits:'Means give each person equal weight and cover disagreements with historical ratings among retained epochs. Uniform sampling is an exact expectation. No review by another human was measured.'},
  selection:{title:'CHB-MIT event frequency',route:'chb-enrichment',source:chb,
    variants:{rate:'Selected versus eligible files'},
    limits:'This calculation uses summary clocks. It concerns selection of recordings and provides no estimate of alarm quality.'},
  alarms:{title:'Alarm burden on selected recordings',route:'event-review',source:chb,
    variants:{burden:'All selected files versus background files'},
    limits:'The 15 background files are included in the 30 selected files. Their rates are dependent. The selection is enriched for annotated events. No clinical interpretation.'},
  reconstruction:{title:'Reconstruction of a missing electrode',route:'masked-residual',source:eeg,
    variants:{post:'After cue · bipolar',pre:'Before cue · bipolar',original:'After cue · original montage',control:'After cue · rotated control'},
    limits:'These are development recordings. The primary uncertainty interval for the paired difference in mean squared error includes zero. The relative reduction is descriptive.'},
  centers:{title:'EEG and fMRI differences at unseen centers',route:'connectome-contrasts',
    source:['Paired EEG and fMRI','1','Wirsich et al. · Zenodo','CC BY 4.0','https://doi.org/10.5281/zenodo.3905103'],
    variants:{desikan:'Desikan · zero difference',destrieux:'Destrieux · zero difference',mismatch:'Desikan · mismatched people'},
    limits:'The 691 person pairs reuse 72 people across four centers. The primary interval includes zero. Both atlases reuse the same source sessions.'},
  calibration:{title:'Personal and donor calibration',route:'imagery-calibration',source:eeg,
    variants:{one:'Blend versus one personal run',donor:'Blend versus donors alone',two:'Blend versus two personal runs'},
    limits:'The same 40 development targets contributed the test cues. Donors stayed fixed. Some people declined with blending, and the one-run blend did not clearly outperform donors alone.'},
  phantom:{title:'Slice order in scanner quality control',route:'epi-phantom',
    source:['Water phantom MRI','1.0.1','Hsu et al. · OpenNeuro ds000172','PDDL 1.0','https://openneuro.org/datasets/ds000172/versions/1.0.1'],
    variants:{aligned:'After rigid realignment',native:'Original voxel grid'},
    limits:'One water phantom scan lacks an explicit slice direction. The reversed order is a sensitivity check. Lower DVARS alone cannot identify the acquisition order.'},
  neonatal:{title:'Weighting neonatal observer agreement',route:'neonatal-agreement',
    source:['Neonatal EEG observer labels','v4','Stevenson, Tapani, Lauronen and Vanhatalo · Zenodo','CC BY 4.0','https://doi.org/10.5281/zenodo.4940267'],
    variants:{positiveAgreement:'Positive ratings',agreement:'All ratings',negativeAgreement:'Negative ratings'},
    limits:'All pairs reuse the same three observers and seconds. Positive agreement is undefined in 22 recordings with no positive label. Agreement cannot identify which reviewer is correct.'},
  aneurysm:{title:'Overlap loss after a one-voxel shift',route:'aneurysm-review',
    source:['Lausanne aneurysm masks','1.0.1','Di Noto et al. · OpenNeuro ds003949','CC0 1.0','https://doi.org/10.18112/openneuro.ds003949.v1.0.1'],
    variants:{primary:'Primary group',replication:'Replication group'},
    limits:'The shifts are simulated on real masks. Only complete identifiers enter after the revised header review. Both groups use the same source. The gap does not measure disagreement between human readers.'},
  ivygap:{title:'Tumor overlap loss beyond volume differences',route:'ivygap-agreement',
    source:['IvyGAP paired tumor measurements','2','Pati et al. · TCIA IvyGAP-Radiomics','CC BY 3.0','https://doi.org/10.7937/9j41-7d44'],
    variants:{ET:'Enhancing tumor',NET:'Nonenhancing tumor',ED:'Edema',TC:'Tumor core'},
    limits:'The two expert-approved workflows also differ in registration. Unavailable and zero-overlap pairs can bias the comparison. All whole-tumor rows failed a consistency check and remain withheld.'},
  dallas:{title:'Error in forecasts of later recall and MRI',route:'dallas-forecast',
    source:['Dallas Lifespan Brain Study','1.3.0 with 1.2.0 recall','Park et al. · OpenNeuro ds004856','CC0 1.0','https://doi.org/10.18112/openneuro.ds004856.v1.3.0'],
    variants:{Caddition:'Recall · add MRI',Haddition:'MRI · add recall',
      Cjoint:'Recall · both vs persistence',Hjoint:'MRI · both vs persistence',
      Csingle:'Recall · one vs persistence',Hsingle:'MRI · one vs persistence',
      Cgroup:'Recall · group slope vs persistence',Hgroup:'MRI · group slope vs persistence',
      Cpersonal:'Recall · personal slope vs persistence',Hpersonal:'MRI · personal slope vs persistence'},
    limits:'Smaller error is better. Only observed visits are compared. The same people can contribute to both outcomes. The amended analysis used recall from release 1.2.0 because the 1.3.0 workbook failed. Review missing-visit bounds and uncertainty before interpreting the estimate.'},
  cork:{title:'Timing of quiet seconds in neonatal EEG',route:'cork-continuity',
    source:['Cork neonatal EEG continuity','2.0','O’Toole et al. · Zenodo','CC BY 4.0','https://doi.org/10.5281/zenodo.7477575'],
    variants:{observed:'Quiet pairs above expectation',shuffled:'Shuffled seconds',
      observedMinusShuffled:'Observed minus shuffled',level:'Amplitude',
      paired:'Infants in both groups',first:'First hour',complete:'Complete hours',
      hz200:'200 Hz recordings',hz256:'256 Hz recordings'},
    limits:'Groups share infants. Each person receives equal weight within a grade group. The consensus grade covers an hour. Relative quietness within a minute does not identify clinical suppression. Check paired intervals and missing seconds in the full study.'},
  donorPanels:{title:'Reference panels in withheld fMRI sessions',route:'state-replay',
    source:['Paired EEG and fMRI','1','Wirsich et al. · Zenodo','CC BY 4.0','https://doi.org/10.5281/zenodo.3905103'],
    variants:{primary:'Release order',reverse:'Reversed order','64Ch1_5T':'Omit 64 channels at 1.5 T',
      '64Ch7T':'Omit 64 channels at 7 T','256Ch3T':'Omit 256 channels at 3 T'},
    limits:'Both forecasts combine a person’s history and 12 donors. Only one group had repeat visits. The primary interval for the local advantage includes zero. Acquisition, population and processing differences may coincide.'},
  intervalReview:{title:'When do three neonatal observers mark the same interval?',route:'neonatal-agreement',
    source:['Neonatal EEG observer labels','v4','Stevenson, Tapani, Lauronen and Vanhatalo · Zenodo','CC BY 4.0','https://doi.org/10.5281/zenodo.4940267'],
    variants:{reversal:'One third versus reversal',any:'Any shared time versus one third',half:'Half versus one third'},
    limits:'Each of 57 active recordings has the same weight. Agreement is undefined for the other 22. Observers can disagree on boundaries. Reversing a single reader preserves the other pair and is a timing control only. There is no clinical reference truth.'},
  motionResidual:{title:'Residual displacement after digital phantom motion',route:'epi-phantom',
    source:['Water phantom MRI','1.0.1','Hsu et al. · OpenNeuro ds000172','PDDL 1.0','https://openneuro.org/datasets/ds000172/versions/1.0.1'],
    variants:{translationLow:'Small translations',translationHigh:'Large translations',
      rotationLow:'Small rotations',rotationHigh:'Large rotations'},
    limits:'Six controlled digital transformations use one acquired frame, two signs per axis. Errors are RMS distances on the measurement mask. No physical movement, independent scanner replication or participant was studied.'},
  ...sleepComparisons,...imagingComparisons,...readerComparisons,
  sleepTransfer:sleepTransferGroup
});

function selection(input) {
  check(input && typeof input==='object' && !Array.isArray(input) &&
    Object.keys(input).length===2 && Object.hasOwn(input,'study') && Object.hasOwn(input,'variant'));
  const {study,variant} = input;
  check(typeof study==='string' && typeof variant==='string' && Object.hasOwn(COMPARISONS,study)
    && Object.hasOwn(COMPARISONS[study].variants,variant),'Choose a supported published comparison and condition.');
  return {study,variant};
}

export function primarySource(input) {
  const {study,variant}=selection(input);
  if (study==='routing') return variant.startsWith('movement')?'movement':'imagery';
  return ({calibration:'imagery',reconstruction:'imagery',staging:'telemetry',matching:'telemetry',budget:'telemetry',alarms:'chb',
    donorPanels:'paired',intervalReview:'neonatal',motionResidual:'water-phantom',
    sleepCoverage:'telemetry',sleepRepeat:'telemetry',sleepTransfer:'telemetry',centerCalibration:'paired',
    visitTiming:'dallas',readerBudget:'neonatal',corkChoices:'cork',
    selection:'chb',centers:'paired',phantom:'water-phantom',neonatal:'neonatal',aneurysm:'aneurysm',ivygap:'ivygap',dallas:'dallas',cork:'cork'})[study];
}

// A link names a public entry only. Never carry a search, project, file or run in it.
export function comparisonPath(input) {
  const {study,variant}=selection(input);
  return '#research-labs/reproduce/'+primarySource(input)+'/'+study+'/'+variant;
}

export function comparisonCatalog(sourceId='', path=[], query='') {
  if (typeof sourceId!=='string' || !Array.isArray(path) || typeof query!=='string') return null;
  const [study,variant]=path;
  if (path.length) {
    if (path.length!==2 || !sourceId) return null;
    try {
      if (primarySource({study,variant})!==sourceId) return null;
    } catch { return null; }
  }
  const terms=[...new Set(query.trim().toLowerCase().split(/\s+/))];
  const groups=[];
  for (const [id,{title,source,variants}] of Object.entries(COMPARISONS)) {
    const options=[];
    for (const [key,label] of Object.entries(variants)) {
      const primary=primarySource({study:id,variant:key});
      if (sourceId && primary!==sourceId) continue;
      const text=[title,source[0],primary,label].join(' ').toLowerCase();
      if (terms.every(term=>text.includes(term))) options.push([key,label]);
    }
    if (options.length) groups.push({id,title,options});
  }
  return groups;
}

// A row preserves the original numerator and denominator. Directly reported
// measurements have no denominator to reconstruct and use null.
const row = (label,numerator,denominator=null,scale=1) => {
  check(Number.isFinite(numerator) && (denominator===null || (Number.isSafeInteger(denominator) && denominator>0)));
  return {label,numerator,denominator,scale,value:numerator*scale/(denominator??1)};
};
const formulas = {
  difference:['Second minus first','percentage points'],
  reduction:['100 × (1 − second ÷ first)','%'],
  ratio:['Second ÷ first','×'],
  alarm:['Second minus first','alarms/hour'],
  overlap:['Second minus first','Dice units'],
  C:['Second minus first','words'],
  H:['Second minus first','parts per thousand of baseline intracranial volume'],
  pairs:['Second minus first','pairs/min'],
  amplitude:['Second minus first','µV'],
  displacement:['Second minus first','mm'],
  dvars:['Second minus first','DVARS units']
};
function contrast(digest,scope,metric,type,first,second,expected) {
  const [formula,unit]=formulas[type];
  const effect=type==='reduction'?100*(1-second.value/first.value):
    type==='ratio'?second.value/first.value:second.value-first.value;
  check(Number.isFinite(effect) && /^[a-f0-9]{64}$/.test(digest));
  if (expected!==undefined) near(effect,expected);
  return {digest,scope,metric,first,second,formula,effect,unit};
}

const operators={row,contrast,near,check};
async function compute({study,variant}) {
  if (study==='sleepTransfer') return computeTransfer(variant,operators);
  if (Object.hasOwn(sleepComparisons,study)) return computeSleepComparison({study,variant},operators);
  if (Object.hasOwn(imagingComparisons,study)) return computeImagingComparison({study,variant},operators);
  if (Object.hasOwn(readerComparisons,study)) return computeReaderComparison({study,variant},operators);
  if (study==='routing') {
    const {readNative,nativeDigest}=await import('./routing-native.mjs');
    const {report:r}=await readNative();
    const run=variant.startsWith('movement')?'03':'08';
    const test=r.results[run][variant.endsWith('Noisy')?'noisy':'fault'];
    return contrast(nativeDigest,r.people+' people · run '+run,'Both swap channels recovered (%)','difference',
      row('Absolute margin',test.absolute.swap,r.people,100),row('Relative margin',test.relative.swap,r.people,100),
      test.paired.swap.changePP);
  }
  if (study==='staging') {
    const {verifiedTransitions,digest}=await import('./sleep-transitions.mjs');
    const {report:r}=await verifiedTransitions();
    const group=r.groups[variant];
    const hits=matrix=>matrix.reduce((n,values,i)=>n+values[i],0);
    return contrast(digest,r.people+' people · '+group.epochs+' rated epochs','Pooled correct epochs (%)','difference',
      row('EEG only',hits(group.confusion.eeg),group.epochs,100),
      row('EEG and eye channel',hits(group.confusion.combined),group.epochs,100));
  }
  if (study==='matching') {
    const {verifiedStageMix,stageMixDigest}=await import('./sleep-stage-mix.mjs');
    const r=await verifiedStageMix(), {total,estimates:x}=r[variant];
    return contrast(stageMixDigest,total.supported+' of '+total.changes+' changes with comparators',
      'Mean participant error (%)','difference',
      row('Stable, standardized',x.standardizedStableError.value,null,100),
      row('After change, matched',x.supportedChangeError.value,null,100),100*x.adjustedExcess.value);
  }
  if (study==='budget') {
    const {verifiedReviewBudget,reviewBudgetDigest}=await import('./sleep-review-budget.mjs');
    const r=await verifiedReviewBudget(), lower=variant==='disagreementMargin'?'margin':'uniform',
      upper=variant==='marginUniform'?'margin':'disagreement';
    const labels={margin:'Small margin',uniform:'Uniform expectation',disagreement:'Disagreement first'};
    const score=name=>row(labels[name],r.means[name].coverage,null,100);
    return contrast(reviewBudgetDigest,r.people+' people · '+r.nights+' nights',
      'Mean share of disagreements found (%)','difference',score(lower),score(upper),
      r.comparisons[variant].difference*100);
  }
  if (study==='selection') {
    const {readCHBEnrichment}=await import('./chb-enrichment.mjs');
    const {report:r,sha256:digest}=await readCHBEnrichment();
    const {eligible:a,observed:b}=r.designs;
    return contrast(digest,r.people+' people · summary seconds','Annotated events per hour','ratio',
      row('Eligible files',a.events,a.seconds,3600),row('Selected files',b.events,b.seconds,3600),r.contrast.rateRatio.estimate);
  }
  if (study==='alarms') {
    const {readCHBSignalEvidence}=await import('./chb-signal-evidence.mjs');
    const {report:r,sha256:digest}=await readCHBSignalEvidence();
    const e=r.evaluation,b=e.background;
    return contrast(digest,e.people+' people · observed seconds','False alarms per hour','alarm',
      row('All selected files',e.falseAlarms,e.exposure.seconds,3600),row('Background files',b.falseAlarms,b.seconds,3600),
      b.falseAlarmsPerHour-e.falseAlarmsPerHour);
  }
  if (study==='reconstruction') {
    const {verifyResidual,readCondition,residualDigest}=await import('./masked-residual.mjs');
    const r=await verifyResidual();
    const m=readCondition(r,variant==='pre'?'pre':'post',variant==='original'?'original':'bipolar',variant==='control');
    near(m.combined-m.ridge,m.paired.mean);
    return contrast(residualDigest,r.people+' people · '+r.trials+' development trials','Mean squared error','reduction',
      row('Ridge',m.ridge),row('Ridge with neural correction',m.combined));
  }
  if (study==='centers') {
    const {makeContrastReview}=await import('./connectome-contrasts.mjs');
    const {report,pooled:m}=makeContrastReview({atlas:variant==='destrieux'?'destrieux':'desikan',
      comparator:variant==='mismatch'?'mismatch':'zero'});
    const digest=await sha256(JSON.stringify(report));
    check(digest==='476c9961fb417deb64ddeb2aa4a1530a9153b419a49d625a65987878392374b0');
    return contrast(digest,m.people+' people · '+m.personPairs+' dependent pairs','Mean squared error','reduction',
      row(variant==='mismatch'?'Mismatched people':'Zero difference',m.referenceMse),row('Cross-center model',m.mse),100*m.selectedGain);
  }
  if (study==='calibration') {
    const {verifiedImageryCalibration,imageryCalibrationDigest}=await import('./imagery-calibration.mjs');
    const r=await verifiedImageryCalibration(), scores=r.models.post;
    const a=variant==='two'?'personalTwo':variant==='donor'?'donor':'personal';
    const b=variant==='two'?'blendTwo':'blend';
    return contrast(imageryCalibrationDigest,r.targets+' targets · '+r.testTrials+' later cues',
      'Mean balanced accuracy (%)','difference',
      row(variant==='donor'?'Donors alone':'Personal model',scores[a].value,null,100),
      row('Equal blend',scores[b].value,null,100),r.contrasts.post[b+'-'+a].value*100);
  }
  if (study==='neonatal') {
    const {verifiedNeonatalAgreement,neonatalAgreementDigest}=await import('./neonatal-agreement.mjs');
    const r=await verifiedNeonatalAgreement();
    const [[a,b],[c,d]]=r.all.cells;
    const specific=variant!=='agreement';
    const matched=specific?2*(variant==='positiveAgreement'?d:a):a+d;
    const denominator=matched+b+c;
    const m=r.means[variant];
    return contrast(neonatalAgreementDigest,m.defined+' of '+r.coverage.recordings+' recordings with a defined measure',
      specific?'Specific agreement (%)':'Agreement (%)','difference',
      row('Equal recordings',m.value,null,100),row('Pooled pairs',matched,denominator,100),
      100*(r.all.pooled[variant]-m.value));
  }
  if (study==='aneurysm') {
    const {verifiedAneurysm,aneurysmDigests}=await import('./aneurysm-review.mjs');
    const {group:g}=(await verifiedAneurysm()).select(variant);
    return contrast(aneurysmDigests.followup,g.identifiers+' complete identifiers · '+g.masks+' masks',
      'Mean Dice across identifiers','overlap',
      row('Translated mask',g.means.dice),row('Ceiling from volumes',g.means.ceiling),g.means.gap);
  }
  if (study==='ivygap') {
    const {verifiedIvygapAgreement,ivygapAgreementDigest,ivygapRegion}=await import('./ivygap-agreement.mjs');
    const r=await verifiedIvygapAgreement(),g=ivygapRegion(r,variant);
    check(g.status==='reported' && g.counts.failed===0 && r.regions.WT.status==='withheld');
    return contrast(ivygapAgreementDigest,g.counts.validated+' of '+r.coverage.paired+' paired people',
      'Mean loss in Dice overlap','overlap',
      row('Minimum from volumes',g.means.mismatch.value),row('Observed loss',g.means.loss.value),g.means.residual.value);
  }
  if (study==='dallas') {
    const {verifiedDallas,dallasDigest}=await import('./dallas-forecast.mjs');
    const d=await verifiedDallas(), key=variant[0];
    const {outcome,labels,contrast:c}=d.review(key,variant.slice(1));
    return contrast(dallasDigest,outcome.observed+' of '+outcome.issued+' eligible people with follow-up',
      'Mean absolute error',key,row(labels[c.right],outcome.rules[c.right].mae),
      row(labels[c.left],outcome.rules[c.left].mae),c.delta);
  }
  if (study==='cork') {
    const {verifiedCorkContinuity,corkContinuityDigest,corkComparison}=await import('./cork-continuity.mjs');
    const r=await verifiedCorkContinuity(),primary=Object.hasOwn(r.primary.measures,variant);
    const {support:s,status,values:v}=primary?corkComparison(r,'primary',variant):corkComparison(r,variant);
    check(status==='reported' && s.grade1.people+s.grades23.people-s.both===s.either);
    return contrast(corkContinuityDigest,s.either+' infants · '+s.both+' in both groups',
      variant==='level'?'Mean of individual amplitude summaries':'Mean adjacent-pair contrast',
      variant==='level'?'amplitude':'pairs',row('Grade 1',v.grade1.value),
      row('Grades 2–3',v.grades23.value),v.difference.value);
  }
  if (study==='donorPanels') {
    const {verifiedDonors,donorDigest}=await import('./state-donors.mjs');
    const d=await verifiedDonors(),x=d.review(variant).row;
    const gain=mse=>100*(1-mse/x.mse.history);
    const outside=gain(x.mse.externalCombined),local=gain(x.mse.localCombined);
    near(local,100*x.estimates.localGain);
    near(outside,100*x.estimates.externalGain);
    return contrast(donorDigest,d.report.coverage.targets+' held-out sessions · '+x.localDraw+' donors per panel',
      'Mean squared error reduction over history (%)','difference',
      row('External reference panel',outside),row('Local reference panel',local),100*x.estimates.penalty);
  }
  if (study==='intervalReview') {
    const {verifiedNeonatalIntervals,neonatalIntervalDigest}=await import('./neonatal-intervals.mjs');
    const r=await verifiedNeonatalIntervals(),third=r.rules.third.recordingMean;
    const reversal=variant==='reversal';
    const a=reversal?r.control.recordingMean:third,b=reversal?third:r.rules[variant].recordingMean;
    check(a.defined===b.defined && a.undefined===b.undefined);
    return contrast(neonatalIntervalDigest,a.defined+' active recordings · '+a.undefined+' undefined',
      'Mean fraction of marked intervals assigned to trios (%)','difference',
      row(reversal?'Reversal control':'At least one third',a.value,null,100),
      row(reversal?'At least one third':variant==='half'?'At least half':'Any common time',b.value,null,100),
      reversal?r.control.differencePoints.value:undefined);
  }
  if (study==='motionResidual') {
    const {verifiedEpi}=await import('./epi-phantom.mjs');
    const {verifiedMotion,motionDigest}=await import('./epi-motion.mjs');
    const motion=await verifiedMotion((await verifiedEpi()).report);
    const kind=variant.startsWith('rotation')?'rotation':'translation';
    const level=variant.endsWith('Low')?'low':'high';
    const {group}=motion.review(kind,'X',level);
    check(group.length===6 && group.every(c=>c.fit && c.status==='improved'));
    const sum=fn=>group.reduce((acc,item)=>acc+fn(item),0);
    return contrast(motionDigest,'One water phantom frame · six digital movements',
      'Mean RMS displacement (mm)','displacement',
      row('After realignment',sum(c=>c.fit.rmsMm),group.length),
      row('Before realignment',sum(c=>c.baselineRmsMm),group.length),
      sum(c=>c.fit.improvementMm)/group.length);
  }
  check(study==='phantom');
  const {verifiedEpi,epiDigest}=await import('./epi-phantom.mjs');
  const x=(await verifiedEpi()).review(variant,1);
  return contrast(epiDigest,'One scanner phantom · '+x.pairedDifferences+' frame differences','Mean DVARS','dvars',
    row('Increasing slice index',x.dvars.increasing),row('Reversed order',x.dvars.reversed),x.dvars.difference);
}

export async function publicComparison(request) {
  const input=selection(request);
  const {title,source,route,limits,variants}=COMPARISONS[input.study];
  const [dataset,version,credit,license,url]=source;
  const {digest,...result}=await compute(input);
  const record={kind:'aggregate',dataset,version,credit,license,url,route,study:title,
    condition:variants[input.variant],inventoryId:primarySource(input),evidenceSha256:digest};
  return freeze({methodVersion:COMPARISON_VERSION,input,result,source:record,limits});
}

export async function verifyComparisonRun(run,sourceId) {
  check(run.tool==='public-comparison' && run.methodVersion===COMPARISON_VERSION);
  check(primarySource(run.input)===sourceId,'The calculation uses a different primary source. Choose its study in the plan.');
  const data=await publicComparison(run.input);
  const hash=x=>sha256(JSON.stringify(x));
  check(await hash(data.input)===run.inputSha256 && await hash(data.result)===run.resultSha256 &&
    await hash(data)===run.fullResultSha256 && JSON.stringify(data.result)===JSON.stringify(run.result),
    'The saved comparison does not match the installed evidence. Review this release and rerun.');
  return data;
}
