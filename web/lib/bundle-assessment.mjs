// Signed, portable decisions over a specific bundle. Nothing is sent to a server.
import { verifyProjectBundle, serializeBundle, MAX_RUNS } from './project-bundle.mjs';
import { ASSESSMENTS, reviewDigest, signCalculationAssessment, checkCalculationAssessment } from './signed-review.mjs';

export const MAX_RECEIPT=8192;
export { ASSESSMENTS };
const check=(ok,message)=>{if(!ok)throw Error(message||'Invalid calculation review.');};
const pin=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
const unique=rows=>new Set(rows).size===rows.length;

async function targets(input,expected) {
  check(pin(expected),'Use the expected bundle SHA-256.');
  const bundle=await verifyProjectBundle(input,expected);
  const {protocolSha256,runs}=bundle.payload;
  const digests=await Promise.all(runs.map(reviewDigest));
  check(runs.length>=1 && runs.length<=MAX_RUNS && unique(digests));
  return {bundle:bundle.sha256,protocol:protocolSha256,digests};
}

function validate(input,target) {
  const {body}=input;
  check(body.bundle===target.bundle && body.protocol===target.protocol &&
    body.runs.length===target.digests.length && body.runs.every((r,i)=>r.digest===target.digests[i]),
    'This assessment identifies different evidence. Compare the bundle, protocol and selected runs.');
}

function decode(value) {
  const error='Choose an original UTF-8 calculation assessment up to 8 KiB.';
  check((typeof value==='string' || value instanceof Uint8Array) && value.length>0 && value.length<=MAX_RECEIPT,error);
  try {
    const raw=typeof value==='string'?value:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(value);
    const packet=JSON.parse(raw);
    const pending=[[packet,0]];
    let size=0;
    while (pending.length) {
      const [v,depth]=pending.pop();
      if (++size>128 || depth>6) throw Error();
      if (v && typeof v==='object') for (const x of Object.values(v)) pending.push([x,depth+1]);
    }
    check(new TextEncoder().encode(raw).length<=MAX_RECEIPT && serializeBundle(packet)===raw);
    return packet;
  } catch { throw Error(error); }
}

export async function makeAssessment(keys,input,expected,choices) {
  check(Array.isArray(choices) && choices.length>0 && choices.length<=MAX_RUNS,'Assess every calculation.');
  const decisions=Array.from(choices);
  check(decisions.every(code=>typeof code==='string' && Object.hasOwn(ASSESSMENTS,code)),
    'Choose one assessment for every calculation.');
  const target=await targets(input,expected);
  check(decisions.length===target.digests.length,'The number of assessments does not match this bundle.');
  const rows=target.digests.map((digest,i)=>({digest,assessment:decisions[i]}));
  const packet=await signCalculationAssessment(keys,target.bundle,target.protocol,rows);
  const raw=serializeBundle(packet);
  const verified=await checkCalculationAssessment(decode(raw));
  validate(verified,target);
  return {raw,reviewer:verified.reviewer,at:verified.body.at};
}

export async function compareAssessments(input,expected,receipts) {
  check(Array.isArray(receipts) && [1,2].includes(receipts.length),'Select one or two assessments.');
  const prepared=Array.from(receipts,r=>{
    check(r && pin(r.reviewer),'Enter the reviewer key fingerprint received separately.');
    return {packet:decode(r.raw),reviewer:r.reviewer};
  });
  check(unique(prepared.map(item=>item.reviewer)),'Two reviews require different reviewer keys.');
  const target=await targets(input,expected);
  const verified=[];
  for(const {packet,reviewer} of prepared) {
    const assessment=await checkCalculationAssessment(packet);
    check(assessment.reviewer===reviewer,'The signature belongs to a different reviewer key.');
    validate(assessment,target);
    verified.push(assessment.body);
  }
  const results=target.digests.map((digest,i)=>{
    const decisions=verified.map(body=>body.runs[i].assessment);
    return {index:i+1,digest,decisions,disagreement:new Set(decisions).size>1,
      needsReview:decisions.some(v=>v!=='checked')};
  });
  return {bundle:target.bundle,protocol:target.protocol,results,
    reviews:prepared.map(({reviewer},i)=>({reviewer,at:verified[i].at})),
    disagreementCount:verified.length===2?results.filter(r=>r.disagreement).length:null,
    followUpCount:results.filter(r=>r.needsReview).length};
}
