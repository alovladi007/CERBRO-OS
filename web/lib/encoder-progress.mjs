// Read only the compact aggregate produced by the paused rebuild inspector.
// This module has no model loader, project storage, merge or scoring path.
import {developmentLock,cohortLock} from './encoder-cohort-lock.mjs';
import {sha256} from './science.mjs';

const schema='cerebro-development-progress-v1';
const protocol='58a79213e8192b7b19ccac95bfa0114fdd422f4c';
const inspectorSha256='ec5ac5506f6062bc3613c8c576be5e5c6ce25a240f8fbc6ae6b7de7a75376ecd';
const joinSha256=cohortLock.inputs['scripts/eeg_development_join.py'];
const check=ok=>{if (!ok) throw Error('Invalid development inventory.');};
const count=(n,limit)=>Number.isSafeInteger(n) && n>=0 && n<=limit;
const ordered=x=>Array.isArray(x)?x.map(ordered):x && typeof x==='object'?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,ordered(x[k])])):x;
const encode=x=>JSON.stringify(ordered(x));
const keys=(o,names)=>check(o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===names.length && names.every(k=>Object.hasOwn(o,k)));

function order(fold) {
  check(count(fold,5) && fold>0);
  return Array.from({length:10},(_,i)=>6090+fold*10+i).flatMap(n=>['pre-'+n,'post-'+n]);
}

function timing(t,fits,epochs) {
  keys(t,['blocks','epochsWithTiming','epochsWithoutTiming','recordedCpuMillis','summedBlockMillis',
    'largestRecordedProcessKiB','tailGapEpochs','sameEpochGaps','finalReceipt']);
  const {blocks,epochsWithTiming:withTime,epochsWithoutTiming:without,recordedCpuMillis:cpu,
    summedBlockMillis:wall,largestRecordedProcessKiB:peak,tailGapEpochs:tail,
    sameEpochGaps:gaps,finalReceipt:final}=t;
  check(typeof final==='boolean' && count(blocks,1000) && count(withTime,epochs) &&
    count(without,epochs) && withTime+without===epochs && count(tail,without) &&
    count(gaps,Math.min(fits,blocks-Number(final),Math.floor((epochs-tail)/40))));
  if (!blocks) {
    check(withTime===0 && tail===epochs && cpu===null && wall===null && peak===null && !final);
  } else {
    check([cpu,wall].every(n=>count(n,blocks*1e10) && n>=blocks) && count(peak,1e10) && peak>0);
    if (final) check(fits===20 && tail===0);
    else if (fits===20 && tail===0) check(gaps>0);
  }
  return {...t};
}

function foldRow(r,index) {
  const fold=index+1,ids=order(fold);
  const {fits,checkpointEpochs:saved}=r;
  check(count(fits,20) && count(saved,40) && (!saved || fits<20));
  const completedEpochs=40*fits+saved;
  const missing=ids.slice(fits+Number(saved>0));
  return {fold,fits,pairs:Math.floor(fits/2),completedEpochs,checkpointEpochs:saved,
    missingFits:missing.length,missing,checkpoint:saved?ids[fits]:null,
    timing:timing(r.timing,fits,completedEpochs)};
}

function summarize(rows) {
  const sum=read=>rows.reduce((a,r)=>a+read(r),0);
  const fits=sum(r=>r.fits),pairs=sum(r=>r.pairs),checkpointEpochs=sum(r=>r.checkpointEpochs);
  const finalReceipts=sum(r=>Number(r.timing.finalReceipt)),sameEpochGaps=sum(r=>r.timing.sameEpochGaps);
  return {fits,pairs,pre:sum(r=>Math.ceil(r.fits/2)),post:sum(r=>Math.floor(r.fits/2)),
    remainingFits:100-fits,remainingPairs:50-pairs,missingFits:sum(r=>r.missing.length),
    partialFits:sum(r=>Number(r.checkpoint!==null)),awaitingFinalization:sum(r=>Number(r.checkpointEpochs===40)),
    finalizedEpochs:40*fits,checkpointEpochs,remainingEpochs:4000-40*fits-checkpointEpochs,
    epochsWithTiming:sum(r=>r.timing.epochsWithTiming),epochsWithoutTiming:sum(r=>r.timing.epochsWithoutTiming),
    finalReceipts,sameEpochGaps,candidateForJoin:fits===100 && finalReceipts===5 && sameEpochGaps===0};
}

export async function inspectProgress(file) {
  try {
    check(file instanceof Blob && file.size>0 && file.size<=16384);
    const bytes=new Uint8Array(await file.arrayBuffer());
    check(bytes.length===file.size);
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    const data=JSON.parse(text);
    check(Array.isArray(data.folds) && data.folds.length===5);
    const folds=data.folds.map(foldRow),totals=summarize(folds);
    // Reconstruct the complete wire record, including the public slot order.
    // No uploaded keys, prose or paths are copied into the inspection.
    const expected={schema,protocol,binding:developmentLock,joinSha256,inspectorSha256,folds,totals};
    const fingerprint=await sha256(encode(expected));
    check(encode({...expected,sha256:fingerprint})+'\n'===text);
    return {folds,totals,sha256:fingerprint};
  } catch {
    throw Error('Use an original progress JSON up to 16 KiB from the pinned five-fold inspector.');
  }
}

export function startsFor(fold,report=null) {
  const ids=order(fold),row=report?.folds[fold-1];
  const window=id=>{
    if (!row) return {id,status:'unknown'};
    if (row.checkpoint===id) return {id,status:row.checkpointEpochs===40?'finalize':'resume',
      saved:row.checkpointEpochs};
    return {id,status:row.missing.includes(id)?'missing':'finalized'};
  };
  return Array.from({length:10},(_,i)=>{
    const pre=window(ids[2*i]),post=window(ids[2*i+1]);
    return {seed:6090+10*fold+i,pre,post,paired:row?pre.status==='finalized' && post.status==='finalized':null};
  });
}

export function worklist(report) {
  return {schema:'cerebro-development-worklist-v1',snapshotSha256:report.sha256,plan:developmentLock.plan,
    totals:{...report.totals},folds:report.folds.map(row=>({
      fold:row.fold,checkpoint:row.checkpoint,checkpointEpochs:row.checkpointEpochs,
      absent:[...row.missing],remainingPairs:startsFor(row.fold,report).filter(s=>!s.paired).map(s=>s.seed),
      timing:{...row.timing}})),
    scope:'Planning only. Recheck the originals at rest. Separate joining, validation and evaluation are required.'};
}
