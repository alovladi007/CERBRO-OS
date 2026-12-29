// Verify a complete development receipt and zero to three separately scored
// cohorts. Never fill a gap with a historical run. Only project checked values.
import { developmentLock, cohortLock } from './encoder-cohort-lock.mjs';
import { evaluation } from './encoder-evaluation.mjs';
import { comparison } from './encoder-comparison.mjs';
import { checkStudy, decodeEncoder, minimumPerClass } from './encoder-report.mjs';
import { pairedErrors } from './paired-errors.mjs';
import { sha256 } from './science.mjs';

export const replayNames=Object.freeze({source:'PhysioNet EEGMMIDB',graz:'Graz',cho:'Cho'});
const confirm=ok=>{ if (!ok) throw Error('This aggregate does not match the reviewed EEG experiment.'); };
const record=o=>o!==null && typeof o==='object' && !Array.isArray(o);
const exact=(o,keys)=>confirm(record(o) && Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k)));
const digest=x=>typeof x==='string' && /^[a-f0-9]{64}$/.test(x);
const count=(x,max=1e13)=>Number.isSafeInteger(x) && x>=0 && x<=max;
const same=(v,pin)=>{
  if (Array.isArray(pin)) {
    confirm(Array.isArray(v) && v.length===pin.length);
    pin.forEach((x,i)=>same(v[i],x));
  } else if (record(pin)) {
    exact(v,Object.keys(pin));
    for (const key of Object.keys(pin)) same(v[key],pin[key]);
  } else confirm(v===pin);
};
function validation(row,limit) {
  exact(row,['maxAbsoluteError','tolerance']);
  confirm(row.tolerance===limit && Number.isFinite(row.maxAbsoluteError) &&
    row.maxAbsoluteError>=0 && row.maxAbsoluteError<=limit);
  return row.maxAbsoluteError;
}
function timing(row) {
  exact(row,['blocks','epochsWithTiming','epochsWithoutTiming','recordedCpuMillis','summedBlockMillis','largestRecordedProcessKiB']);
  const {blocks,epochsWithTiming,epochsWithoutTiming,recordedCpuMillis,summedBlockMillis,largestRecordedProcessKiB}=row;
  confirm(count(blocks,1000) && blocks>0 && count(epochsWithTiming,800) && count(epochsWithoutTiming,800) &&
    epochsWithTiming+epochsWithoutTiming===800);
  for (const x of [recordedCpuMillis,summedBlockMillis]) confirm(count(x,blocks*1e10) && x>=blocks);
  confirm(count(largestRecordedProcessKiB,1e10) && largestRecordedProcessKiB>0);
  return {...row};
}
function development(data,hash) {
  exact(data,['schema','binding','joinSha256','developmentTrials','developmentPeople','protocol','pairs','pairsByFold',
    'verified','epochs','archiveSetSha256','torchReplay','numpyReplay','timingsByFold','pre6100','evaluatedTestPeople']);
  same(data.binding,developmentLock);
  confirm(data.schema==='cerebro-development-join-v1' && data.joinSha256===cohortLock.inputs['scripts/eeg_development_join.py'] &&
    data.developmentTrials===2692 && data.developmentPeople===60 && data.protocol===evaluation.protocol &&
    data.pairs===50 && data.epochs===4000 && digest(data.archiveSetSha256) && data.evaluatedTestPeople===0);
  same(data.verified,{pre:50,post:50});
  same(data.pairsByFold,[10,10,10,10,10]);
  same(data.pre6100,{epochIdentical:true,lossBitsIdentical:true,stateDigestIdentical:true,identicalTensors:21});
  confirm(Array.isArray(data.timingsByFold) && data.timingsByFold.length===5);
  const folds=data.timingsByFold.map(timing);
  const sum=key=>folds.reduce((a,row)=>a+row[key],0);
  return {sha256:hash,archiveSetSha256:data.archiveSetSha256,folds,
    epochsWithTiming:sum('epochsWithTiming'),epochsWithoutTiming:sum('epochsWithoutTiming'),
    recordedCpuMillis:sum('recordedCpuMillis'),summedBlockMillis:sum('summedBlockMillis'),
    peakKiB:Math.max(...folds.map(r=>r.largestRecordedProcessKiB)),
    torchError:validation(data.torchReplay,1e-12),numpyError:validation(data.numpyReplay,1e-6)};
}

function matched(row,base,post,paired,people,minimum) {
  const keys=['bothCorrect','corrected','lost','bothWrong'];
  exact(row,keys);
  const bounds=pairedErrors(base.confusion,post.confusion);
  for(const k of keys) confirm(count(row[k],bounds.n) && row[k]>=bounds[k][0] && row[k]<=bounds[k][1]);
  const correct=m=>m.confusion[0][0]+m.confusion[1][1];
  confirm(keys.reduce((n,k)=>n+row[k],0)===bounds.n && row.bothCorrect+row.lost===correct(base) &&
    row.bothCorrect+row.corrected===correct(post));
  // Each trial has weight 1/(2 * people * trials in that person's class).
  // Both classes occur in every person. The sign of a mixed net count alone
  // gives no sign constraint on the participant-weighted change.
  const largest=Math.max(...bounds.rows.map(r=>r.support))-(people-1)*minimum;
  const lo=1/(2*people*largest), hi=1/(2*people*minimum), eps=1e-12;
  confirm(largest>=minimum && paired.change>=row.corrected*lo-row.lost*hi-eps &&
    paired.change<=row.corrected*hi-row.lost*lo+eps);
  const onlyGains=row.lost===0, onlyLosses=row.corrected===0;
  if (onlyGains) confirm(post.above>=base.above && post.below<=base.below);
  if (onlyLosses) confirm(post.above<=base.above && post.below>=base.below);
  for (const i of [0,1]) {
    // The same bootstrap draws underlie P, B and D=P-B. Every replicate
    // lies between P-1 and P and also between -B and 1-B. Negation reverses
    // percentile order, including the scorer's linear interpolation.
    const p=post.bootstrap95[i], b=base.bootstrap95[1-i], delta=paired.bootstrap95[i];
    confirm(delta>=Math.max(p-1,-b)-eps && delta<=Math.min(p,1-b)+eps);
    if (onlyGains) confirm(delta>=-eps && p>=base.bootstrap95[i]-eps);
    if (onlyLosses) confirm(delta<=eps && p<=base.bootstrap95[i]+eps);
  }
  return {bothCorrect:row.bothCorrect,corrected:row.corrected,lost:row.lost,bothWrong:row.bothWrong};
}

function cohort(data,hash,dev) {
  exact(data,['schema','implementation','cohort','protocol','training','fits','pairedStarts','developmentSha256',
    'archiveSetSha256','developmentReportSha256','referenceSha256','study','joint','resamples','seed','limitations']);
  confirm(data.schema==='cerebro-single-cohort-v1' && typeof data.cohort==='string' && Object.hasOwn(replayNames,data.cohort) &&
    data.protocol===evaluation.protocol && data.fits===100 && data.pairedStarts===50 &&
    data.developmentSha256===developmentLock.developmentSha256 && data.archiveSetSha256===dev.archiveSetSha256 &&
    data.developmentReportSha256===dev.sha256 && data.resamples===10000 && data.seed===742 &&
    data.limitations==='Repeated directional-cue study with known historical results. Intervals condition on the fitted models. No clinical or device validation.');
  same(data.implementation,cohortLock);
  same(data.training,evaluation.training);
  same(data.referenceSha256,evaluation.referenceSha256);
  const k=data.cohort, ref=evaluation.studies[k], old=comparison.cohorts[k];
  const minimum=minimumPerClass[k], study=checkStudy(data.study,ref,minimum);
  const spatial=study.models.spatial;
  confirm(spatial.bootstrap95.every((x,i)=>Math.abs(x-ref.models.spatial.bootstrap95[i])<=1e-12));
  exact(data.joint,['post-pre','post-spatial']);
  const joint={};
  for (const baseline of ['pre','spatial']) {
    const key='post-'+baseline;
    joint[key]=matched(data.joint[key],study.models[baseline],study.models.post,study.differences[key],study.participants,minimum);
  }
  const post=study.models.post.balancedAccuracy;
  return {cohort:k,sha256:hash,study,joint,minusDecember23Points:100*(post-old.workbench),
    minusDecember24Points:100*(post-old.main)};
}

const maxBytes=65536;
async function read(f) {
  if (!f || !count(f.size,maxBytes) || !f.size) throw Error('Each unmodified aggregate JSON must be 1 byte to 64 KiB.');
  const raw=new Uint8Array(await f.arrayBuffer());
  confirm(raw.byteLength===f.size);
  const {data,text}=decodeEncoder(raw);
  confirm(text.charCodeAt(0)!==0xfeff);
  // The scoring reference covers the exact development report bytes, including LF.
  return {data,hash:await sha256(text)};
}

export async function inspectCohorts(joinFile,scoreFiles=[]) {
  const files=Array.from(scoreFiles);
  if (files.length>3) throw Error('Choose at most one evaluation per cohort.');
  try {
    const {data,hash}=await read(joinFile), dev=development(data,hash);
    const studies={};
    for(const file of files) {
      const result=await read(file);
      const study=cohort(result.data,result.hash,dev);
      confirm(!Object.hasOwn(studies,study.cohort));
      studies[study.cohort]=study;
    }
    return {schema:'cerebro-linked-eeg-inspection-v1',development:dev,studies,
      limits:'Local consistency check of aggregate files. It cannot authenticate operators, rerun training, prove independent repetition or verify individual predictions. The participants and historical results were previously studied.',
      missing:Object.keys(replayNames).filter(k=>!Object.hasOwn(studies,k))};
  } catch {
    throw Error('Unable to verify these EEG reports. Choose the unmodified development JSON and complete cohort files from the same rebuild.');
  }
}
