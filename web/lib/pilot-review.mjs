// Local, read-only summary. No file API, browser state, network or durable identifiers here.
import { pilotRelease, pilotDigest } from './pilot-release.mjs';
import { jobSummary, decode } from './team-metrics.mjs';
import { sha256 } from './science.mjs';

export const MAX_BYTES=2097152;
export const MAX_RECEIPTS=1000;
const check=ok=>{if(!ok)throw Error('The submitted evidence did not pass the release checks.');};
const equal=(a,b)=>a && b && typeof a==='object' && !Array.isArray(a) &&
  Object.keys(a).length===Object.keys(b).length && Object.keys(b).every(k=>Object.hasOwn(a,k) && a[k]===b[k]);

export async function reviewRelease(source=pilotRelease) {
  const snapshot=JSON.stringify(source);
  check(await sha256(snapshot)===pilotDigest);
  const result=JSON.parse(snapshot);
  const {schema,methods,firstChecks,checks,expanded,restored,replay}=result;
  check(schema==='cerebro-pilot-release-v3' && new Set(methods.map(m=>m.kind)).size===methods.length);
  check(firstChecks.selectionSha256===checks.selectionSha256 && firstChecks.ok===false && checks.ok===true);
  for(const run of [firstChecks,checks]) {
    check(run.schema==='cerebro-private-qualification-v1' && run.methods.length===run.selectedMethods &&
      run.methods.length===checks.methods.length && run.skipped===0 && run.passed+run.failed===run.selectedMethods);
    check(run.methods.every(({suite,runtime},i)=>suite===checks.methods[i].suite && runtime===checks.methods[i].runtime));
    for(const status of ['passed','failed']) check(run.methods.filter(v=>v.status===status).length===run[status]);
  }
  check(checks.failed===0 && firstChecks.failed===1 &&
    firstChecks.methods.find(m=>m.status==='failed')?.suite==='test_camri_validation');
  check(expanded.schema===checks.schema && expanded.selectionSha256!==checks.selectionSha256 && expanded.ok===true &&
    expanded.failed===0 && expanded.skipped===0 && expanded.selectedMethods===expanded.methods.length &&
    expanded.selectedMethods===checks.selectedMethods+2 && expanded.passed===expanded.selectedMethods);
  check(expanded.methods.every((v,i)=>v.status==='passed' && (i>=checks.selectedMethods ||
    v.suite===checks.methods[i].suite && v.runtime===checks.methods[i].runtime)));
  check(expanded.methods.at(-2).suite==='test_state_donors' && expanded.methods.at(-1).suite==='test_sleep_context_budget');
  check(restored.originalFilesStable && restored.restoredFilesStable && restored.additionalTrainingEpochs===0 &&
    restored.publishedSummaryReproduced && restored.encryptedReadback && !restored.crossHost && !restored.independentOperator);
  check(replay.methodPin===methods.find(m=>m.kind===replay.method)?.pin && replay.restoredReceiptMatches &&
    replay.generatedTeam && !replay.humanReview && replay.interruptionRequested && replay.attempts===2 &&
    replay.state==='verified' && replay.usage.interruptedCpuMicros>0 && replay.usage.settledCost===null);
  return result;
}

function parse(files) {
  check(Array.isArray(files) && files.length>0 && files.length<=MAX_RECEIPTS);
  let size=0;
  const jobs=[];
  for(const file of files) {
    check(file instanceof Uint8Array && file.length>0 && (size+=file.length)<=MAX_BYTES);
    const data=decode(file);
    if(data?.schema==='cerebro-pilot-window-v1') {
      check(files.length===1 && Array.isArray(data.receipts) && data.receipts.length<=MAX_RECEIPTS);
      return data;
    }
    const items=Array.isArray(data)?data:[data];
    check(items.length && items.length+jobs.length<=MAX_RECEIPTS);
    jobs.push(...items);
  }
  return jobs;
}

async function analyze(files,methods) {
  const value=parse(files);
  const sample=Array.isArray(value);
  const ids=(sample?value:value.receipts).map(r=>r.id).sort();
  const encoded=JSON.stringify(ids);
  const commitment=await sha256(encoded);
  const summary=jobSummary(value,{methods,equal,
    checkSource:kind=>check(methods.some(method=>method.kind===kind)),
    digest:text=>{check(text===encoded);return commitment;}});
  return {ids,summary,start:sample?null:value.start,end:sample?null:value.end};
}

const difference=(a,b,scale=1)=>a==null || b==null?null:(a-b)*scale;
function comparison(now,prior) {
  const a=now.summary,b=prior.summary;
  check(now.start && prior.end && Date.parse(prior.end)<=Date.parse(now.start));
  const seen=new Set(prior.ids);
  check(!now.ids.some(id=>seen.has(id)));
  const sameMethods=JSON.stringify(Object.keys(a.byMethod))===JSON.stringify(Object.keys(b.byMethod));
  const fullyClosed=[a,b].every(s=>s.reconciled && s.terminalFraction===1);
  return {sameMethods,fullyClosed,
    verifiedChangePP:fullyClosed && sameMethods ? difference(a.verifiedCompletion,b.verifiedCompletion,100) : null,
    accessChange:difference(a.access?.exceptions,b.access?.exceptions),
    setupMedianChangeMillis:difference(a.setup?.medianMillis,b.setup?.medianMillis),
    resumeMedianChangeMillis:difference(a.resume?.medianMillis,b.resume?.medianMillis)};
}

export async function reviewPilot(currentFiles,earlierFiles=[]) {
  check(Array.isArray(earlierFiles));
  const {methods}=await reviewRelease();
  const current=await analyze(currentFiles,methods);
  const earlier=earlierFiles.length?await analyze(earlierFiles,methods):null;
  const changes=earlier?comparison(current,earlier):null;
  // Only combined operating metrics may leave the calculation. No dates,
  // contact details, filenames, identifiers, raw events, evidence pins or method inputs.
  return {schema:'cerebro-pilot-review-v1',release:pilotDigest,
    sample:current.start===null,current:current.summary,earlier:earlier?.summary??null,changes};
}

export function expenseString(micros,currency) {
  if(micros==null)return 'Unknown';
  check(typeof micros==='string' && /^(0|[1-9]\d{0,17})$/.test(micros) && /^[A-Z]{3}$/.test(currency));
  const str=micros.padStart(7,'0');
  return currency+' '+str.slice(0,-6)+'.'+str.slice(-6);
}
