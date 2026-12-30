// Recalculate what the published binary confusion tables permit. No trial
// alignments, model calls or private data are present in this module.
import { encoder } from './encoder-results.mjs';
import { evaluation } from './encoder-evaluation.mjs';
import { pairedErrors } from './paired-errors.mjs';
import { sha256 } from './science.mjs';

export const auditDigest = '4956588da65b12f9c2322991893fb5f7d7c31f702db08294d91a7ebee6c39e12';

function check(ok) {
  if (!ok) throw Error('The installed EEG comparison differs from the reviewed audit.');
}

// Bound the number of trials with at least one different prediction. For a
// pair, the corrected and lost minima occur together, as do the maxima.
function side(pair, third) {
  const {support:trials,baseline:a,alternative:b,corrected,lost,bothCorrect} = pair;
  const correct = [a,b];
  if (!third) return {trials,correct,disagreements:[0,1].map(i=>corrected[i]+lost[i])};
  // Independently of the Python closed form, enumerate every feasible first
  // pair's overlap. A third answer changes the count only on unanimous trials.
  const hits = third.alternative, misses = trials-hits;
  correct.push(hits);
  let low = trials, high = 0;
  for (let overlap=bothCorrect[0]; overlap<=bothCorrect[1]; overlap++) {
    const mixed = a+b-2*overlap, wrong = trials-mixed-overlap;
    low = Math.min(low,mixed+Math.max(0,overlap-hits)+Math.max(0,wrong-misses));
    high = Math.max(high,mixed+Math.min(overlap,misses)+Math.min(wrong,hits));
  }
  return {trials,correct,disagreements:[low,high]};
}

export function compareCallMatrices(matrices) {
  check(Array.isArray(matrices) && [2,3].includes(matrices.length) &&
    matrices.every(m=>Array.isArray(m) && m.length===2));
  const {rows,n} = pairedErrors(matrices[0],matrices[1]);
  check(n<=10000); // The largest supported cohort has 9,676 trials.
  const third = matrices.length===3 ? pairedErrors(matrices[0],matrices[2]).rows : null;
  const [left,right] = rows.map((row,i)=>side(row,third?.[i]));
  return {left,right,disagreements:[0,1].map(i=>left.disagreements[i]+right.disagreements[i])};
}

// The audit contains only ASCII strings, integer counts, booleans and arrays.
// Use the same sorted JSON format (including the final LF) as the Python receipt.
function canonical(value) {
  return JSON.stringify(value,(_key,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v,2)+'\n';
}

function windows(studies) {
  const {participants,trials,models} = studies[0];
  for (const study of studies) {
    check(study.participants===participants && study.trials===trials &&
      canonical(study.models.spatial)===canonical(models.spatial));
    for (const key of ['pre','post'])
      check(pairedErrors(models.spatial.confusion,study.models[key].confusion).n===trials);
  }
  return Object.fromEntries(['pre','post'].map(k=>[k,compareCallMatrices(studies.map(s=>s.models[k].confusion))]));
}

// Accept the result of checkedRebuild(). Reconstruct both historical module
// formats in memory so that the Python source fingerprints can also be checked
// in an offline browser without a network read of either file.
export async function checkedCohortAudit(rebuild, workbench=encoder, main=evaluation) {
  const {inspection,developmentDigest,sourceDigest,source} = rebuild;
  const repeated = inspection.studies.source;
  check(inspection.development.sha256===developmentDigest && repeated.sha256===sourceDigest &&
    Object.keys(inspection.studies).join(',')==='source' && inspection.missing.join(',')==='graz,cho');
  check(source.protocol===main.protocol && source.protocol===workbench.protocol &&
    source.developmentSha256===main.innerReplay.trainingSha256 && source.developmentSha256===workbench.trainingSha256);
  check(canonical(repeated.study)===canonical(workbench.studies.source) &&
    canonical(repeated.joint)===canonical(workbench.joint.source));

  const first = 'export const encoder = '+JSON.stringify(workbench)+';\n';
  const second = '// Aggregate output of scripts/eeg_encoder_score.py, run December 24, 2026 at commit ff1de84.\n'+
    '// All 100 pre-specified fits were complete before scoring. No recordings, weights or per-person values.\n'+
    'export const evaluation = '+JSON.stringify(main,null,1)+';\n';
  const cohorts = {};
  for (const key of ['source','graz','cho']) {
    const a = workbench.studies[key], b = main.studies[key];
    cohorts[key] = {participants:a.participants,trials:a.trials,...windows([a,b])};
  }
  const a = workbench.studies.source, b = main.studies.source, c = repeated.study;
  const [workbenchModuleSha256,mainModuleSha256] = await Promise.all([sha256(first),sha256(second)]);
  const text = canonical({
    schema:'cerebro-eeg-cross-run-audit-v1',protocol:source.protocol,
    workbenchModuleSha256,mainModuleSha256,joinSha256:developmentDigest,sourceSha256:sourceDigest,
    rebuildMissing:inspection.missing,reducedSourceFieldsAgree:true,
    historical:{order:['2026-12-23','2026-12-24'],cohorts},
    sourceRepeat:{order:['2026-12-23','2026-12-29'],...windows([a,c])},
    sourceThreeRuns:{order:['2026-12-23','2026-12-24','2026-12-29'],...windows([a,b,c])},
    limits:'Conditional bounds from binary cue counts alone, assuming the same labeled trials. '+
      'They do not identify individual changes, authenticate models or repeat scoring.'
  });
  check(await sha256(text)===auditDigest);
  return {text,report:JSON.parse(text)};
}
