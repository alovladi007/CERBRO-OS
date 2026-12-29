// Rebuild two denominators from adjudicated packets. The local mutable
// ledger may retain only the most recent pair for a citation.
import { verifyReview, EXCLUSIONS, REVIEW_LIMIT } from './signed-review.mjs';
import { sha256 } from './science.mjs';

const check=(v,why)=>{if(!v)throw Error(why);};
const unavailable='Full text unavailable';
const bibliographic=['ref','title','journal','year','doi'];
const sameRecord=(a,b)=>bibliographic.every(k=>a[k]===b[k]) &&
  (!a.abstract || !b.abstract || a.abstract===b.abstract);

async function finalPacket(file) {
  check(file instanceof Blob && file.size>0 && file.size<=REVIEW_LIMIT,
    'Choose an original final review of at most 12 MiB.');
  let data,info;
  try {
    const bytes=new Uint8Array(await file.arrayBuffer());
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    data=JSON.parse(text);
    // The signed-review exporter writes compact JSON. Requiring these bytes
    // also rejects duplicate keys silently discarded by JSON.parse.
    if (bytes.length!==file.size || text!==JSON.stringify(data)) throw Error();
    info=await verifyReview(data);
  } catch {
    throw Error('Could not verify a final review. Use an unedited final decision export from Compare.');
  }
  check(info.batch.issued<=info.closed,'The recorded closing time precedes assignment. Check the coordinator clock.');
  return info;
}

function countStage(info) {
  const n=info.decisions.length, a=info.agreement;
  const included=info.decisions.filter(r=>r.decision==='include').length;
  const reasons=EXCLUSIONS.filter(r=>r!==unavailable || info.batch.stage==='full-text')
    .map(reason=>({reason,count:info.decisions.filter(d=>d.reason===reason).length}));
  const eligibility=info.items.filter(r=>r.first!==r.second).length;
  const reasonsOnly=info.items.filter(r=>r.first===r.second && r.firstReason!==r.secondReason).length;
  check(a.paired===n && a.agreements+eligibility===n && eligibility+reasonsOnly===info.conflicts &&
    reasons.reduce((n,r)=>n+r.count,0)+included===n,'The adjudicated counts do not reconcile.');
  return {records:n,eligible:included,excluded:n-included,reasons,
    initial:{agreed:a.agreements,kappa:a.kappa,eligibilityDisagreements:eligibility,
      reasonOnlyDisagreements:reasonsOnly,adjudicated:info.conflicts}};
}

export const flowText=summary=>JSON.stringify(summary,null,2)+'\n';
export async function screeningFlow(selected) {
  const files=Array.from(selected);
  check(files.length===1 || files.length===2,'Select the title and abstract final, plus a full-text final if any records advanced.');
  // Sequential verification limits the number of transient packet copies.
  const reviews=[];
  for (const file of files) reviews.push(await finalPacket(file));
  const early=reviews.find(r=>r.batch.stage==='abstract');
  const late=reviews.find(r=>r.batch.stage==='full-text');
  check(early && (files.length===1 || late),'Use one title and abstract final and at most one full-text final.');
  const first=countStage(early);
  check(Boolean(late)===(first.eligible>0),first.eligible?
    'A full-text final is required for all records that advanced.':'No records advanced. Select the title and abstract final alone.');
  if (late) {
    check(early.coordinator===late.coordinator,'The coordinator keys differ between stages.');
    check(early.protocolHash===late.protocolHash,'The two stages use different protocol text or versions.');
    check(early.batch.id!==late.batch.id && early.closed<=late.batch.issued,
      'The second batch must be issued after the first review closes. Check the coordinator clock.');
    const eligible=new Map();
    early.decisions.forEach((d,i)=>{if (d.decision==='include')eligible.set(d.ref,early.batch.citations[i]);});
    check(eligible.size===late.batch.citations.length,'The number reviewed at full text differs from the number that advanced.');
    for(const c of late.batch.citations) {
      check(eligible.has(c.ref),'A full-text record did not advance from the selected first stage.');
      check(sameRecord(eligible.get(c.ref),c),'Citation details changed between stages. Check both signed originals.');
      eligible.delete(c.ref);
    }
    check(!eligible.size,'A record is missing from the full-text decisions.');
  }
  const second=late?countStage(late):null;
  const lost=second?.reasons.find(r=>r.reason===unavailable).count || 0;
  const flow={screened:first.records,excludedAtScreening:first.excluded,
    sought:first.eligible,unavailable:lost,assessed:first.eligible-lost,
    excludedAfterAssessment:(second?.excluded??0)-lost,included:second?.eligible??0};
  check(flow.assessed===flow.excludedAfterAssessment+flow.included &&
    flow.screened===flow.excludedAtScreening+flow.unavailable+flow.excludedAfterAssessment+flow.included,
    'The stage totals do not add up.');
  const summary={schema:'cerebro-screening-flow-v1',unit:'citation record',
    flow,abstract:first,fullText:second,
    scope:'Selected signed batches only. Records may describe the same study. Identity, blinding, retrieval, chronology and search completeness require separate checks.'};
  // Keep potentially linkable packet fingerprints separate from the export.
  return {summary,summarySha256:await sha256(flowText(summary)),protocolHash:early.protocolHash,
    coordinator:early.coordinator,abstractDigest:early.digest,fullTextDigest:late?.digest??null};
}
