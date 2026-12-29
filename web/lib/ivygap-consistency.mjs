// This follow-up checks arithmetic compatibility only. The original WT stop is immutable.
import {sha256} from './science.mjs';
import {verifiedIvygapAgreement} from './ivygap-agreement.mjs';
import {ivygapConsistencyText} from './ivygap-consistency-evidence.mjs';

const plan='285522de994de0ca3725af55cbd8ecb98d87fd98';
const release='d0647a195bf7d373e1627dfea16d1475d213dbc3';
const source='https://github.com/alovladi007/CERBRO-OS/blob/';
export const consistencyDigest='0327ca7328fa7a7e97ea47ca53dd8f7c44b8fd83c72d5ea3c9e0ec3278205c2b';
export const consistencyLinks=Object.freeze({
  plan:source+plan+'/docs/IVYGAP-CONSISTENCY-PLAN.md',
  results:source+release+'/docs/IVYGAP-CONSISTENCY-RESULTS.md',
  operator:source+release+'/scripts/ivygap_consistency.py',
  receipt:source+release+'/docs/IVYGAP-CONSISTENCY-RESULTS.json'
});
export const outcomes=Object.freeze({
  localFailure:'A region failed in isolation',hierarchyFailure:'Joint hierarchy failed',
  neither:'Neither rule fit',binaryOnly:'Binary union only',pooledOnly:'Pooled same-label only',both:'Both rules fit'
});
const check=ok=>{if(!ok) throw Error('Invalid IvyGAP audit or counting rule.');};
const keys=(o,names)=>o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===names.length && names.every(k=>Object.hasOwn(o,k));
const same=(o,ref)=>keys(o,Object.keys(ref)) && Object.keys(ref).every(key=>o[key]===ref[key]);

function freeze(o) {
  if(o && typeof o==='object') {
    Object.values(o).forEach(freeze);
    Object.freeze(o);
  }
  return o;
}

function verifyPartition(partition,n) {
  check(keys(partition,['status','support','counts','reachingAdditions']) &&
    partition.status==='reported' && partition.support===n && n===28);
  const c=partition.counts;
  check(keys(c,Object.keys(outcomes)));
  const values=Object.values(c);
  check(values.every(x=>Number.isSafeInteger(x) && x>=0) && values.reduce((s,x)=>s+x,0)===n);
  check(partition.reachingAdditions===n-c.localFailure-c.hierarchyFailure &&
    partition.reachingAdditions===c.neither+c.binaryOnly+c.pooledOnly+c.both);
  check(c.binaryOnly===0 && c.both===0 && c.pooledOnly===n);
}

// Reconcile the two studies before using the separately pinned aggregate.
// The browser cannot reproduce the per-row rational proofs without the private CSV.
export function reconcileConsistency(audit,agreement) {
  check(audit?.schema==='cerebro-ivygap-consistency-v1' && audit.protocol===plan &&
    audit.codeSha256==='1295a2415976c4b82de847bc3f0ee6cc83427ad9bedc136b1b7aee35d7538eb3' &&
    audit.supportingSha256['IVYGAP-CONSISTENCY-PLAN.md']==='ebcac14c668881133bd13e13cc57202d13e43a297aed31f20fbce6904f479f79');
  check(['collection','source','version','doi','descriptor','license','released','policy'].every(k=>audit[k]===agreement[k]));
  check(same(audit.coverage,agreement.coverage) && same(audit.digests,agreement.digests));
  check(same(audit.prior,{protocol:agreement.protocol,stop:agreement.stop,amendment:agreement.amendment,
    aggregateReproduced:true,failedIdentities:agreement.regions.WT.counts.failed,
    wholeTumor:agreement.regions.WT.status,pairedContrast:agreement.contrast.status}) &&
    audit.prior.wholeTumor==='withheld' && audit.prior.pairedContrast==='withheld' &&
    audit.prior.failedIdentities===audit.coverage.table && audit.coverage.table===29);
  check(same(audit.checks,{countingRuleChecks:8,impossibleRegionalChecks:2,integerMergeChecks:2624,maximumDomain:5}) &&
    same(audit.runtime,{implementation:'CPython',numericalThreads:1,numpy:'2.3.5',python:'3.12.16'}));
  check(keys(audit.results,['primary','excluded','specificity']));
  const {excluded,primary,specificity}=audit.results;
  check(same(excluded,{zeroDice:1,missing:0,nonpositive:0}) &&
    keys(specificity,['missing','matchedPrimary','constrained']) && specificity.missing===0);
  const support=audit.coverage.table-excluded.zeroDice-excluded.missing-excluded.nonpositive;
  verifyPartition(primary,support);
  verifyPartition(specificity.matchedPrimary,support-specificity.missing);
  verifyPartition(specificity.constrained,support-specificity.missing);
  check(Object.keys(outcomes).every(k=>primary.counts[k]===specificity.matchedPrimary.counts[k] &&
    primary.counts[k]===specificity.constrained.counts[k]));
  return true;
}

export async function verifiedConsistency(agreement,raw=ivygapConsistencyText) {
  check(typeof raw==='string' && raw.length<16384);
  const [base,digest]=await Promise.all([verifiedIvygapAgreement(agreement),sha256(raw)]);
  check(digest===consistencyDigest);
  const report=JSON.parse(raw);
  reconcileConsistency(report,base);
  return freeze({report,raw});
}

// Exactly the generated controls from the protocol. The foreground labels are
// ET, NET and ED. Background contributes to neither overlap numerator.
export function countingExample(rule,example) {
  check(['binary','pooled'].includes(rule) && ['disagree','agree'].includes(example));
  const labels=extra=>['ET','ET','NET','NET','ED','ED',...(example==='disagree'?[extra]:[]),'BG','BG'];
  const a=labels('ET'),b=labels('NET');
  const included=a.map((name,i)=>name!=='BG' && b[i]!=='BG' && (name===b[i] || rule==='binary'));
  const matched=included.filter(Boolean).length;
  const tumor=a.filter(x=>x!=='BG').length;
  check(matched===(rule==='pooled'?6:tumor) && tumor===b.filter(x=>x!=='BG').length);
  return freeze({a,b,included,tumor,matched});
}
