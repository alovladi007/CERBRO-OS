// The receipt contains pooled counts only. The temporary model never enters the browser.
import {sha256} from './science.mjs';
import {replayMatrix,STAGES} from './sleep-review.mjs';
import {evidence as cassette} from './sleep-evidence.mjs';
import {telemetry} from './sleep-telemetry-evidence.mjs';
import {sleepCheckpointText} from './sleep-checkpoint-evidence.mjs';

export const sleepCheckpointDigest='51f1213bc13dc354c764b1f7ee0b16a3962c7e6aa58a35f0bea838e26f6b5256';
const fixed={
  schema:'cerebro-sleep-checkpoint-v1',protocol:'69932cc724fe6a50cc0c87cbe92729b919f8ec5b',
  planSha256:'c66a66314b137cb33939cadcd0cddee2ecceb8cf3225ea2f7a1144d02b0f7c36',
  codeSha256:'8380ba9a31e7b8af6a66c0eb5ccfea604946841c916f5ce8e6216e795a46748c',
  scalarSha256:'0903f44781158d339642817739e259aecd4f11e8ec38fb0226e97b676121d6aa',
  manifestSha256:'ab7df72e9f72afa846b17bed1630c4163b5e7d9771de5449e9bae460a7a9b5a1',
  checkpointSha256:'5ef4f420f46ab58da51dd441dda4e34422a3a91d599e8238600d3e8d46800e82',
  classifier:'Combined EEG and horizontal EOG. Normal equations and augmented QR.',
  absoluteTolerance:1e-8,coefficientBitsEqual:true,samePathScoreBitsEqual:true
};
const check=ok=>{if(!ok) throw Error('Sleep checkpoint evidence does not match the release.');};
const exact=(obj,keys)=>check(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));
const equal=(obj,fields)=>{exact(obj,Object.keys(fields));for(const k of Object.keys(fields)) check(obj[k]===fields[k]);};
const scopes=['full','sleepContext'];
const sum=arr=>arr.reduce((a,b)=>a+b,0);

function scopeCheck(scope,previous) {
  exact(scope,['epochs','agreements','disagreements','confusion']);
  const {confusion:m}=scope, metrics=replayMatrix(m), model=previous.models.combined;
  check(metrics.epochs===scope.epochs && metrics.matched===scope.agreements && metrics.errors===scope.disagreements &&
    scope.epochs===previous.paired.windows && Math.abs(metrics.accuracy-model.accuracy)<1e-12);
  for(let i=0;i<5;i++) {
    const row=previous.paired.stages[i];
    check(m[i].every((v,j)=>v===model.confusion[i][j]) &&
      m[i][i]===row.bothCorrect+row.corrected && sum(m[i])-m[i][i]===row.lost+row.bothWrong);
  }
}

export function reconcileSleepCheckpoint(r,source=cassette,target=telemetry) {
  exact(r,[...Object.keys(fixed),'attribution','license','doi','limits','indexSha256','featuresSha256',
    'transferProtocol','training','evaluation','indexedDigests','audit','trailingSeconds','checkpointBytes',
    'decisions','identicalDecisions','scorePositions','maxScoreSpread','scopes','stages']);
  for(const k of Object.keys(fixed)) check(fixed[k]===r[k]);
  for(const k of ['attribution','license','doi']) check(r[k]===source[k] && r[k]===target[k]);
  check(r.indexSha256===source.indexSha256 && r.indexSha256===target.index &&
    r.featuresSha256===source.featuresSha256 && r.featuresSha256===target.sourceFeatures &&
    r.transferProtocol===target.plan && typeof r.limits==='string' && r.limits.length>0 &&
    Array.isArray(r.stages) && r.stages.length===5 &&
    r.stages.every((s,i)=>s===source.stages[i] && s===target.stages[i]));
  equal(r.training,{people:source.participants,nights:source.nights,epochs:source.full.epochs});
  equal(r.evaluation,{people:target.people,nights:target.nights});
  check(r.training.epochs===408916 && r.training.epochs===sum(source.folds.map(f=>f.epochs)) &&
    r.training.people===78 && r.training.nights===153 && r.evaluation.people===22 && r.evaluation.nights===44 &&
    r.evaluation.nights===r.evaluation.people*2);
  const nights=r.training.nights+r.evaluation.nights;
  equal(r.indexedDigests,{psg:nights,annotations:nights,distinct:2*nights});
  equal(r.audit,target.audit);
  const a=r.audit;
  check(r.trailingSeconds===target.trailingSeconds && r.trailingSeconds===430 &&
    r.decisions===a.epochs-a.unknown-a.amplitude-a.movement && r.decisions===39835 &&
    r.identicalDecisions===r.decisions && r.scorePositions===r.decisions*r.stages.length &&
    r.checkpointBytes===8+32+2*37*r.stages.length*8 &&
    Number.isFinite(r.maxScoreSpread) && r.maxScoreSpread>=0 && r.maxScoreSpread<=r.absoluteTolerance);
  exact(r.scopes,scopes);
  for(const key of scopes) scopeCheck(r.scopes[key],target.scopes[key]);
  const {full,sleepContext:context}=r.scopes;
  check(full.epochs===r.decisions && context.epochs===39741);
  for(let i=0;i<5;i++)
    check(full.confusion[i].every((n,j)=>i===0?n>=context.confusion[i][j]:n===context.confusion[i][j]));
  return true;
}

export async function verifiedSleepCheckpoint(raw=sleepCheckpointText,source=cassette,target=telemetry) {
  check(typeof raw==='string' && raw.length<=8192);
  const a=JSON.stringify(source),b=JSON.stringify(target);
  const [receipt,training,evaluation]=await Promise.all([sha256(raw),sha256(a),sha256(b)]);
  check(receipt===sleepCheckpointDigest &&
    training==='b2824f6041c7a8444cf235c56593005569751cc53eea02f6777f1c81ab4945cd' &&
    evaluation==='c81aa28d770ee7938d62958d1fa573a834dbd890bfe15c82ccb60f142f31437e');
  const r=JSON.parse(raw);
  reconcileSleepCheckpoint(r,JSON.parse(a),JSON.parse(b));
  return r;
}

export function checkpointComparison(report,scope='full',stage='all') {
  check(scopes.includes(scope) && report.identicalDecisions===report.decisions);
  const subset=report.scopes[scope],index=report.stages.indexOf(stage);
  check(stage==='all' || index>=0);
  const n=stage==='all'?subset.epochs:sum(subset.confusion[index]);
  const matched=stage==='all'?subset.agreements:subset.confusion[index][index];
  // All decisions matched globally, hence all decisions in every subset matched too.
  return {reference:index<0?'All reference stages':STAGES[index],epochs:n,identical:n,
    ratingMatches:matched,ratingDisagreements:n-matched,agreement:matched/n};
}

// No untrusted JSON parsing. Compare the complete bytes, including the original exponent notation and LF.
export async function matchesCheckpointReceipt(file) {
  if(!(file instanceof Blob) || file.size!==3163) return false;
  const bytes=new Uint8Array(await file.arrayBuffer()),expected=new TextEncoder().encode(sleepCheckpointText);
  return bytes.length===expected.length && bytes.every((x,i)=>x===expected[i]) &&
    await sha256(sleepCheckpointText)===sleepCheckpointDigest;
}
