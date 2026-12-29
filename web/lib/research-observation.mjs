// An observer records actions deliberately. No telemetry, profile detection or user identifiers.
import { checkReview, makeReview, MAX_REVIEW_BYTES } from './sleep-review.mjs';
import { sha256 } from './science.mjs';

export const TASK = Object.freeze({cohort:'telemetry',scope:'full',model:'combined',stage:4});
export const MAX_BYTES = 32768;
export const PHASES = Object.freeze(['found','inspected','exported','reopened','assessed']);
export const STOPS = Object.freeze(['access','navigation','comparison','interruption','withdrawal']);
const problem = () => { throw Error('Check the observation plan, task and event order.'); };
const need = ok => { if(!ok)problem(); };
const record = value => value && typeof value==='object' && !Array.isArray(value);
const exact = (value,names) => record(value) && Object.keys(value).length===names.length &&
  names.every(key=>Object.hasOwn(value,key));
const natural = value => Number.isSafeInteger(value) && value>=0;
const hex = value => typeof value==='string' && /^[0-9a-f]{64}$/.test(value);
export const serialize = item => JSON.stringify(item,null,2)+'\n';

async function seal(body) {
  return {...body,sha256:await sha256(JSON.stringify(body))};
}
function decode(text) {
  need(typeof text==='string' && text.length<=MAX_BYTES && new TextEncoder().encode(text).length<=MAX_BYTES);
  let obj;
  try { obj=JSON.parse(text); } catch { problem(); }
  // Only files in the exported format. Also reject duplicate fields and silent conversions.
  need(record(obj) && serialize(obj)===text);
  return obj;
}

export async function newPlan(size,mode,round=crypto.randomUUID()) {
  need(Number.isInteger(size) && size>=5 && size<=10 && ['rehearsal','pilot'].includes(mode));
  need(typeof round==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(round));
  const task=await makeReview(TASK);
  return seal({schema:'cerebro-observer-plan-v1',round,size,mode,target:task.sha256});
}

export async function loadPlan(text) {
  const p=decode(text);
  need(typeof p.round==='string');
  const plan=await newPlan(p.size,p.mode,p.round);
  need(text===serialize(plan));
  return plan;
}

function checkSlot(plan,slot) {
  need(hex(plan.sha256) && hex(plan.target) && Number.isInteger(slot) && slot>=1 && slot<=plan.size);
}

export function status(events) {
  need(Array.isArray(events) && events.length<=250);
  let elapsed=0,step=0,failures=0,assistance=0,matchedAt=null,stop=null,lastFailure=null;
  const times={};
  for(const event of events) {
    need(exact(event,['action','ms']) && !stop && step<PHASES.length);
    const {action,ms}=event;
    need(natural(ms) && ms>=elapsed && ms<=86400000 && typeof action==='string');
    elapsed=ms;
    if (action==='help') { assistance++;continue; }
    if (STOPS.includes(action)) { stop=action;continue; }
    if (['wrong-selection','unreadable','rejected'].includes(action)) {
      need(step===2 || step===3);
      failures++;
      lastFailure=ms;
      continue;
    }
    need(PHASES[step]===action);
    times[action]=ms;
    if(step===3)matchedAt=ms;
    step++;
  }
  const complete=step===PHASES.length;
  return {next:stop || complete ? null : PHASES[step],complete,stop,elapsed,times,failures,assistance,matchedAt,
    unresolved:failures>0 && matchedAt===null,
    recoveryMillis:failures>0 && matchedAt!==null ? matchedAt-lastFailure : null};
}

// Confirm both submitted settings and all 25 counts against the installed evidence.
// A same-content export cannot establish which person or browser produced it.
export async function inspectFile(plan,bytes) {
  if(!(bytes instanceof Uint8Array) || !bytes.length || bytes.length>MAX_REVIEW_BYTES)return 'unreadable';
  let raw;
  try { raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes); } catch { return 'unreadable'; }
  try {
    const result=await checkReview(raw);
    if(JSON.stringify(result,null,2)!==raw)return 'rejected';
    return result.sha256===plan.target?'matched':'wrong-selection';
  } catch { return 'rejected'; }
}

export async function finish(plan,slot,events) {
  const copy=events.map(event=>({...event}));
  const p=await loadPlan(serialize(plan));
  checkSlot(p,slot);
  const state=status(copy);
  need(state.next===null && state.elapsed>0);
  return seal({schema:'cerebro-observer-attempt-v1',plan:p.sha256,slot,events:copy});
}

const stats = values => {
  const a=values.filter(v=>v!==null).sort((x,y)=>x-y);
  const n=a.length;
  return {measured:n,medianMillis:n ? (a[(n-1)>>1]+a[n>>1])/2 : null};
};
const total = (states,field) => states.reduce((n,s)=>n+s[field],0);

export async function summarize(plan,files) {
  const p=await loadPlan(serialize(plan));
  need(Array.isArray(files) && files.length>=1 && files.length<=p.size);
  const states=[],seen=new Set();
  for(const text of files) {
    const item=decode(text);
    need(Array.isArray(item.events) && !seen.has(item.slot));
    const expected=await finish(p,item.slot,item.events);
    need(text===serialize(expected));
    seen.add(expected.slot);
    states.push(status(expected.events));
  }
  const complete=states.filter(s=>s.complete);
  const reproduced=states.filter(s=>s.matchedAt!==null);
  const all=states.length===p.size;
  const independent=complete.filter(s=>!s.assistance && !s.failures);
  // No slot-level times, dates, file names, random tokens or private plan digest in the export.
  return {schema:'cerebro-observer-summary-v1',mode:p.mode,taskSha256:p.target,planned:p.size,
    recorded:states.length,missing:p.size-states.length,complete:complete.length,reopened:reproduced.length,
    stopped:states.length-complete.length,withoutHelpOrErrors:independent.length,
    completionFraction:all?complete.length/p.size:null,cleanFraction:all?independent.length/p.size:null,
    fileFailures:total(states,'failures'),sessionsWithErrors:states.filter(s=>s.failures>0).length,
    unresolved:states.filter(s=>s.unresolved).length,helpRequests:total(states,'assistance'),
    timeToReopen:stats(reproduced.map(s=>s.matchedAt)),timeToFinish:stats(complete.map(s=>s.elapsed)),
    lastErrorToReopen:stats(reproduced.map(s=>s.recoveryMillis)),
    method:'observer-recorded',independenceVerified:false,clinicalEvaluation:false};
}
