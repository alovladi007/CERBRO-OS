import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {neonatalAgreement} from '../web/lib/neonatal-agreement-evidence.mjs';
import {neonatalReviewText,neonatalReviewDigest,neonatalReviewPlan,neonatalReviewLinks,
  verifiedNeonatalReview,reconcileNeonatalReview} from '../web/lib/neonatal-review.mjs';

const digest=raw=>createHash('sha256').update(raw).digest('hex');
const read=path=>readFile(new URL('../'+path,import.meta.url));
const report=JSON.parse(neonatalReviewText);
const pct=x=>(100*x).toFixed(2);
const interval=stat=>[stat.mean,...stat.interval].map(pct);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-10);

test('byte-exact evidence, frozen operator and published study links',async()=>{
  const raw=await read('docs/NEONATAL-REVIEW-RESULTS.json');
  assert.equal(raw.length,10039);
  assert.deepEqual(Buffer.from(neonatalReviewText),raw);
  assert.equal(neonatalReviewDigest,'a66260e452cec80b5cbc95714b4102bd6f7f2c91a3a28d7c9761f24e1baf9cfe');
  assert.equal(digest(raw),neonatalReviewDigest);
  const r=await verifiedNeonatalReview();
  assert.deepEqual(r,report);
  assert.equal(digest(await read('scripts/neonatal_review.py')),r.operatorSha256);
  for(const [file,hash] of Object.entries(r.dependencies)) assert.equal(digest(await read(file)),hash);
  assert.equal(neonatalReviewPlan,r.protocol);
  assert.ok(neonatalReviewLinks.plan.endsWith('5198ddbd0d2469ec79be030ae4976eda95741f89/docs/NEONATAL-REVIEW-PLAN.md'));
  const release='942d57318b809578d72571c96624782293d1ec69/docs/NEONATAL-REVIEW-RESULTS.';
  assert.ok(neonatalReviewLinks.paper.endsWith(release+'md'));
  assert.ok(neonatalReviewLinks.aggregate.endsWith(release+'json'));
  assert.doesNotMatch(neonatalReviewText,/recordingId|clinical_information|\.edf|subjectId|patientId|eventTimes/);
  assert.throws(()=>{r.budgets[0].recording.proximity.interval[0]=0;},TypeError);
  assert.throws(()=>{r.sourceSha256.any='x';},TypeError);
});

test('votes, rotations, expected decision counts and per-label quotas share one enrollment',()=>{
  assert.equal(reconcileNeonatalReview(report),true);
  const {coverage:c,votes,pairRotations}=report;
  assert.deepEqual(c,neonatalAgreement.coverage);
  assert.deepEqual(report.sourceSha256,neonatalAgreement.files);
  assert.deepEqual(votes,[328983,23230,11353,39259]);
  assert.deepEqual([c.recordings,c.complete,c.ratings,pairRotations],[79,402825,1208475,237]);
  for(const [i,b] of report.budgets.entries()) {
    const t=b.totals, labels=b.byAgreedLabel;
    assert.equal(b.percent,[5,10,20][i]);
    assert.equal(b.primary,i===1);
    assert.deepEqual([b.noSplitPairs,b.emptyPairs,b.fractionalPairs],[77,0,[236,236,230][i]]);
    assert.deepEqual([t.eligible,t.dissent,t.reviewed],[1139309,34583,[56965.45,113930.9,227861.8][i]]);
    assert.deepEqual(labels.map(r=>[r.eligible,r.dissent]),[[1010179,23230],[129130,11353]]);
    for(const k of Object.keys(t)) near(t[k],labels[0][k]+labels[1][k]);
    for(const r of [t,...labels]) near(r.uniform,r.dissent*b.percent/100);
    // Label matching occurs separately for each pair inside a recording.
    for(const r of labels) assert.notEqual(r.matched,r.reviewed*r.dissent/r.eligible);
  }
});

test('recording means, pooled yields and pooled coverage retain their own denominators',()=>{
  const rows=[
    ['11.31','5.74','10.56','17.39',['5.57','4.11','7.05']],
    ['9.44','5.20','8.58','28.28',['4.24','3.08','5.44']],
    ['7.39','4.74','6.48','42.70',['2.66','1.82','3.53']]
  ];
  for(const [i,b] of report.budgets.entries()) {
    const m=b.recording;
    assert.deepEqual([pct(m.proximity.mean),pct(m.matched.mean),pct(b.pooledYield.proximity),
      pct(b.pooledCoverage.proximity),interval(m.gainOverMatched)],rows[i]);
    for(const key of report.policies) {
      near(b.pooledYield[key],b.totals[key]/b.totals.reviewed);
      near(b.pooledCoverage[key],b.totals[key]/b.totals.dissent);
      assert.notEqual(m[key].mean,b.pooledYield[key]);
    }
    assert.equal(b.pooledCoverage.uniform,b.percent/100);
    near(m.gainOverMatched.mean,m.proximity.mean-m.matched.mean);
    near(m.gainOverUniform.mean,m.proximity.mean-m.uniform.mean);
    near(m.gainOverReverse.mean,m.proximity.mean-m.reverse.mean);
    assert.notEqual(m.gainOverMatched.interval[0],m.proximity.interval[0]-m.matched.interval[1]);
  }
  assert.deepEqual(report.bootstrap,{draws:10000,percentiles:[.025,.975],seed:2609,tolerance:1e-10,unit:'recording'});
  const m=report.budgets[1].recording;
  assert.deepEqual(interval(m.uniform),['3.70','2.30','5.34']);
  assert.deepEqual(interval(m.reverse),['5.04','3.39','6.87']);
  assert.equal(report.primaryPositiveLowerBound,m.gainOverMatched.interval[0]>0);
});

test('structural validation rejects drift independently of the release hash',()=>{
  for(const edit of [
    r=>r.rows=[],r=>r.protocol='old',r=>r.schema='',r=>r.operatorSha256='',r=>r.dependencies={},
    r=>r.sourceSha256['annotations_2017.mat']='',r=>r.license='',r=>r.doi='',r=>r.attribution='',r=>r.limits='',
    r=>r.coverage.recordings--,r=>r.coverage.ratings--,r=>r.coverage.missingRatings[1]++,r=>r.votes[2]--,
    r=>r.pairRotations--,r=>r.versions.python='other',r=>r.versions.numericalThreads++,
    r=>r.bootstrap.unit='pair',r=>r.bootstrap.seed++,r=>r.bootstrap.draws--,r=>r.bootstrap.percentiles.reverse(),
    r=>r.policies.reverse(),r=>r.budgets.reverse(),r=>r.budgets.pop(),r=>r.primaryPositiveLowerBound=false
  ]) {
    const r=structuredClone(report);
    edit(r);
    assert.throws(()=>reconcileNeonatalReview(r),/Inconsistent/,String(edit));
  }
  for(const edit of [
    b=>b.primary=false,b=>b.percent=11,b=>b.noSplitPairs--,b=>b.emptyPairs++,b=>b.fractionalPairs=10,
    b=>b.byAgreedLabel.reverse(),b=>b.byAgreedLabel[0].eligible++,b=>b.byAgreedLabel[0].reviewed++,
    b=>b.byAgreedLabel[1].reverse++,b=>b.byAgreedLabel[1].uniform++,b=>b.totals.reviewed++,
    b=>b.totals.dissent++,b=>b.totals.matched++,b=>b.totals.uniform++,b=>b.totals.reverse=-1,
    b=>b.pooledCoverage=b.pooledYield,b=>b.pooledYield.matched=b.recording.matched.mean,
    b=>b.recording.proximity.mean=b.pooledYield.proximity,b=>b.recording.reverse.mean=NaN,
    b=>b.recording.gainOverMatched.mean*=100,b=>b.recording.gainOverUniform.mean++,
    b=>b.recording.gainOverReverse.interval.reverse(),b=>b.recording.gainOverMatched.interval[0]=0,
    b=>b.recording.matched.interval[1]=2,b=>b.recording.matched.interval.pop(),
    b=>b.recording.uniform.interval[0]+=.001,b=>b.recording.gainOverReverse.interval[1]=.25,
    b=>b.recording.proximity.interval[0]=.03,b=>b.recording.uniform.individuals=[]
  ]) {
    const r=structuredClone(report);
    edit(r.budgets[1]);
    assert.throws(()=>reconcileNeonatalReview(r),/Inconsistent/,String(edit));
  }
});

test('the primary gate uses only the 10% matched lower endpoint and requires a strict increase',()=>{
  const r=structuredClone(report);
  r.budgets[1].recording.gainOverMatched.interval[0]=0;
  r.primaryPositiveLowerBound=false;
  assert.equal(reconcileNeonatalReview(r),true);
  r.budgets[1].recording.gainOverMatched.interval[0]=-.001;
  assert.equal(reconcileNeonatalReview(r),true);
  r.budgets[1].recording.gainOverMatched.interval[0]=.001;
  assert.throws(()=>reconcileNeonatalReview(r),/Inconsistent/);
});

test('only exact release bytes pass when a plausible paired interval cannot be rederived',async()=>{
  const edit=neonatalReviewText.replace('0.030830850918765248','0.031830850918765248');
  assert.equal(edit.length,neonatalReviewText.length);
  assert.notEqual(digest(edit),neonatalReviewDigest);
  assert.equal(reconcileNeonatalReview(JSON.parse(edit)),true);
  for(const text of [edit,null,{},new Uint8Array(),JSON.stringify(report),neonatalReviewText.trimEnd(),
    neonatalReviewText+' ',neonatalReviewText.replaceAll('\n','\r\n')])
    await assert.rejects(verifiedNeonatalReview(text),/Inconsistent/);
});
