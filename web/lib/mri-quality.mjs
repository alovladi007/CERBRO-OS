// Receipt-only boundary. Never read a scan, full regional report or private anchor here.
import { sha256 } from './science.mjs';

export const MRI_TOOL='mri-quality', MRI_VERSION='cerebro-mri-qc-v1', MRI_SOURCE='cerebro-mri-source-v1';
const check=(ok,message='This is not a valid MRI project receipt.')=>{if (!ok) throw Error(message);};
const digest=x=>typeof x==='string' && /^[a-f0-9]{64}$/.test(x);
const exact=(obj,keys)=>check(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));
const sorted=obj=>Object.fromEntries(Object.keys(obj).sort().map(k=>[k,obj[k]]));
const encode=obj=>JSON.stringify(sorted(obj));
const countKeys=['inputFrames','sourceRejected','extraGuard','edge','unsupported','retained',
  'regions','adjacentPairs','columns','residualDf'];

export function mriSource(token) {
  exact(token,['schema','commitment']);
  check(token.schema===MRI_SOURCE && digest(token.commitment),'Select the small MRI source receipt only.');
  return Object.freeze({inventorySchema:MRI_SOURCE,id:'mri-'+token.commitment,
    title:'Private MRI acquisition',route:'mri-review',commitment:token.commitment});
}

export function requireMriSource(s) {
  exact(s,['inventorySchema','id','title','route','commitment']);
  const ref=mriSource({schema:s.inventorySchema,commitment:s.commitment});
  check(encode(s)===encode(ref));
  return ref;
}

export async function checkMriQuality(row) {
  exact(row,['schema','source','verification','counts','sha256']);
  check(row.schema===MRI_VERSION && [row.source,row.verification,row.sha256].every(digest) &&
    new Set([row.source,row.verification,row.sha256]).size===3);
  exact(row.counts,countKeys);
  const counts=Object.freeze(sorted(row.counts));
  const {inputFrames:n,sourceRejected:r,extraGuard:g,edge:e,unsupported:u,
    retained:k,regions,adjacentPairs:p,columns,residualDf:df}=counts;
  check(Object.values(counts).every(x=>Number.isSafeInteger(x) && x>=0) &&
    n<=3000 && k>=30 && r+g+e+u+k===n && regions>=2 && regions<=256 &&
    p<=k-1 && p>=Math.max(0,2*k-n-1) && columns>=8 && df>=20 && columns+df===k,
    'Frame, region or residual counts are inconsistent.');
  const body={counts,schema:row.schema,source:row.source,verification:row.verification}, pin=row.sha256;
  check(await sha256(encode(body))===pin,'The quality receipt changed. Repeat the private verification.');
  return Object.freeze(sorted({...body,sha256:pin}));
}

export async function readMriReceipt(file,kind) {
  check(kind==='source'||kind==='quality');
  const cap=kind==='source'?160:1024;
  check(file instanceof Blob && file.size>0 && file.size<=cap,
    'Choose only the small project receipt. Keep the anchor, reports and scans in the private directory.');
  const buffer=await file.arrayBuffer();
  check(buffer.byteLength<=cap);
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buffer);
  let raw;
  try { raw=JSON.parse(text); } catch { throw Error('Choose a valid project receipt in JSON format.'); }
  const verified=kind==='source'?mriSource(raw):await checkMriQuality(raw);
  const expected=kind==='source'?encode({schema:MRI_SOURCE,commitment:verified.commitment}):encode(verified);
  check([expected,expected+'\n',expected+'\r\n'].includes(text),'Use the exact JSON emitted by the private reviewer.');
  return verified;
}

export function mriInput(quality) {
  return Object.freeze({schema:MRI_SOURCE,commitment:quality.source});
}

export async function verifyMriRun(run,source) {
  check(run.tool===MRI_TOOL && run.methodVersion===MRI_VERSION,'Choose a verified MRI quality run.');
  const summary=await checkMriQuality(run.result);
  const token=mriSource(run.input);
  check(summary.source===token.commitment && requireMriSource(source).id===token.id,
    'This run belongs to a different MRI acquisition.');
  check(run.inputSha256===await sha256(JSON.stringify(run.input)) &&
    run.resultSha256===await sha256(JSON.stringify(run.result)) && run.fullResultSha256===undefined,
    'The MRI result fingerprint changed.');
  return summary;
}
