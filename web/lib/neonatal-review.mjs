// Arithmetic on the released group report only. No recording-level data enter this module.
import {sha256} from './science.mjs';
import {neonatalAgreement as prior} from './neonatal-agreement-evidence.mjs';
import {reconcileNeonatalAgreement} from './neonatal-agreement.mjs';
import {neonatalReviewText} from './neonatal-review-evidence.mjs';

export {neonatalReviewText};
export const neonatalReviewDigest='a66260e452cec80b5cbc95714b4102bd6f7f2c91a3a28d7c9761f24e1baf9cfe';
export const neonatalReviewPlan='5198ddbd0d2469ec79be030ae4976eda95741f89';
const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const release=repo+'942d57318b809578d72571c96624782293d1ec69/docs/NEONATAL-REVIEW-RESULTS.';
export const neonatalReviewLinks=Object.freeze({
  plan:repo+neonatalReviewPlan+'/docs/NEONATAL-REVIEW-PLAN.md',
  paper:release+'md', aggregate:release+'json'
});
const operator='f46df00c9b667faf1ac37f75201bc6985fc94c7a9b7e86309695dffb0fbeaf0e';
const dependencies={
  'docs/NEONATAL-INTERVAL-PLAN.md':'097fe737b69bc6abc3774cbf52ad5d4161ce00ff77eac653768468e88b839b67',
  'docs/NEONATAL-INTERVAL-RESULTS.json':'24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7',
  'docs/NEONATAL-REVIEW-PLAN.md':'fc1de326c6737c81c93b7bb3e6e648613fa3814e2bed084a0f3b967b8df6a355',
  'scripts/neonatal_intervals.py':'a3ee929c865ce7d60784031a611078bf9ee7938c3b9440f5d826c5f581a7c48b'
};
const policies=['proximity','uniform','matched','reverse'];
const contrasts={gainOverMatched:'matched',gainOverUniform:'uniform',gainOverReverse:'reverse'};
const totals=['eligible','dissent','reviewed',...policies];
const budgets=[5,10,20];
const check=ok=>{if(!ok) throw Error('Inconsistent neonatal review release.');};
const keys=(obj,fields)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===fields.length&&fields.every(k=>Object.hasOwn(obj,k)));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-10;
const bounded=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const list=(x,n)=>Array.isArray(x)&&x.length===n&&Object.keys(x).length===n;
const freeze=obj=>{
  if(obj&&typeof obj==='object') {
    Object.values(obj).forEach(freeze);
    Object.freeze(obj);
  }
  return obj;
};

function checkTotals(row,eligible,dissent,p,old,previousP) {
  keys(row,totals);
  check(row.eligible===eligible&&row.dissent===dissent&&bounded(row.reviewed,0,eligible)&&
    near(row.uniform,p*dissent));
  for(const key of policies) {
    // Uniform samples the entire eligible set. The other three share each label's allocated time.
    const mass=key==='uniform'?p*eligible:row.reviewed;
    const before=key==='uniform'?previousP*eligible:(old?.reviewed??0);
    const change=row[key]-(old?.[key]??0);
    check(bounded(row[key],Math.max(0,mass-(eligible-dissent)),Math.min(mass,dissent))&&
      bounded(change,-1e-10,mass-before+1e-10));
  }
}

function checkEstimates(recording,p,old,previousP) {
  keys(recording,[...policies,...Object.keys(contrasts)]);
  for(const [name,stat] of Object.entries(recording)) {
    keys(stat,['mean','interval']);
    const contrast=Object.hasOwn(contrasts,name);
    const valid=x=>bounded(x,contrast?-1:0,1);
    check(valid(stat.mean)&&list(stat.interval,2)&&stat.interval.every(valid)&&stat.interval[0]<=stat.interval[1]);
    if(contrast) {
      const a=recording.proximity, b=recording[contrasts[name]];
      check(near(stat.mean,a.mean-b.mean));
      // The paired difference lies between A-1 and A and between -B and 1-B in every draw.
      // Marginal endpoints cannot reconstruct a paired confidence interval.
      for(const i of [0,1]) check(bounded(stat.interval[i],
        Math.max(a.interval[i]-1,-b.interval[1-i])-1e-10,Math.min(a.interval[i],1-b.interval[1-i])+1e-10));
    } else {
      // Reviewed dissent cannot exceed all dissent in the same recording or resampling draw.
      const u=recording.uniform;
      check(p*stat.mean<=u.mean+1e-10&&stat.interval.every((v,i)=>p*v<=u.interval[i]+1e-10));
    }
    if(old) {
      const before=old[name];
      const current=[stat.mean,...stat.interval], earlier=[before.mean,...before.interval];
      // The same recordings and draws are used at all budgets. Scaling by budget restores
      // the expected fraction of eligible time covered by discoveries in each draw.
      current.forEach((value,i)=>{
        if(name==='uniform') check(near(value,earlier[i]));
        check(bounded(p*value-previousP*earlier[i],(contrast?previousP-p:0)-1e-10,p-previousP+1e-10));
      });
    }
  }
}

export function reconcileNeonatalReview(r) {
  keys(r,['attribution','bootstrap','budgets','coverage','dependencies','doi','license','limits','operatorSha256',
    'pairRotations','policies','primaryPositiveLowerBound','protocol','schema','sourceSha256','versions','votes']);
  reconcileNeonatalAgreement(prior);
  check(r.schema==='cerebro-neonatal-review-v1'&&r.protocol===neonatalReviewPlan&&r.operatorSha256===operator&&
    same(r.dependencies,dependencies)&&same(r.sourceSha256,prior.files)&&r.doi===prior.doi&&r.license===prior.license&&
    r.attribution==='Stevenson, Tapani, Lauronen and Vanhatalo. Zenodo v4. Aggregated three-reader annotations.'&&
    r.limits==='Retrospective disagreement review only. No ground truth, new reviewers or measured reading time.');
  check(same(r.versions,{implementation:'CPython',numericalThreads:1,
    packages:{mne:'1.10.2',numpy:'2.3.5','scikit-learn':'1.8.0',scipy:'1.17.0'},python:'3.12.16'})&&
    same(r.bootstrap,{draws:10000,percentiles:[0.025,0.975],seed:2609,tolerance:1e-10,unit:'recording'}));
  check(same(r.coverage,prior.coverage)&&same(r.votes,prior.votes)&&same(r.votes,[328983,23230,11353,39259])&&
    r.pairRotations===r.coverage.recordings*3&&same(r.policies,policies)&&list(r.budgets,3));
  const [none,one,two,three]=r.votes;
  const labels=[3*none+one,3*three+two], dissent=one+two;
  const eligible=3*r.coverage.complete-2*dissent;
  check(dissent===34583&&eligible===1139309&&labels[0]+labels[1]===eligible&&
    labels.every((n,i)=>n===prior.all.cells[i][i])&&prior.all.disagreements===2*dissent);
  const active=prior.means.within1.defined;
  const alwaysAgree=3*(r.coverage.recordings-active);
  let old;
  for(const [i,b] of r.budgets.entries()) {
    keys(b,['byAgreedLabel','emptyPairs','fractionalPairs','noSplitPairs','percent','pooledCoverage','pooledYield',
      'primary','recording','totals']);
    check(b.percent===budgets[i]&&b.primary===(b.percent===10)&&list(b.byAgreedLabel,2));
    // A recording with disagreements has at most one pair that always agrees.
    check([b.emptyPairs,b.fractionalPairs,b.noSplitPairs].every(Number.isSafeInteger)&&
      bounded(b.emptyPairs,0,2*active)&&bounded(b.noSplitPairs,alwaysAgree,alwaysAgree+active)&&
      bounded(b.fractionalPairs,b.noSplitPairs,r.pairRotations-b.emptyPairs));
    if(old) check(b.noSplitPairs===old.noSplitPairs&&b.emptyPairs===old.emptyPairs);
    const p=b.percent/100, previousP=(old?.percent??0)/100;
    const t=b.totals;
    checkTotals(t,eligible,dissent,p,old?.totals,previousP);
    check(near(t.reviewed,p*eligible));
    b.byAgreedLabel.forEach((row,j)=>checkTotals(row,labels[j],r.votes[j+1],p,old?.byAgreedLabel[j],previousP));
    for(const k of totals) check(near(t[k],b.byAgreedLabel[0][k]+b.byAgreedLabel[1][k]));
    keys(b.pooledYield,policies);
    keys(b.pooledCoverage,policies);
    for(const k of policies) check(near(b.pooledYield[k],t[k]/t.reviewed)&&near(b.pooledCoverage[k],t[k]/dissent));
    checkEstimates(b.recording,p,old?.recording,previousP);
    // Per recording, uniform yield equals (1-agreement)/(2*agreement). Agreement
    // lies in [1/3,1]. Its mean bounds the new mean by convexity and the endpoint chord.
    const agreement=prior.means.agreement.value;
    check(bounded(b.recording.uniform.mean,(1-agreement)/(2*agreement)-1e-10,1.5*(1-agreement)+1e-10)&&
      policies.every(k=>b.recording[k].mean<=active/r.coverage.recordings+1e-10));
    old=b;
  }
  check(r.primaryPositiveLowerBound===(r.budgets[1].recording.gainOverMatched.interval[0]>0));
  return true;
}

export async function verifiedNeonatalReview(text=neonatalReviewText) {
  // Preserve Python's literal float spellings, indentation and terminal LF in the downloadable artifact.
  check(typeof text==='string'&&text.length===10039&&await sha256(text)===neonatalReviewDigest&&text===neonatalReviewText);
  const report=JSON.parse(text);
  reconcileNeonatalReview(report);
  return freeze(report);
}
