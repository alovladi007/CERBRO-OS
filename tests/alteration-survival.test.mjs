import test from 'node:test';
import assert from 'node:assert/strict';
import {compareSurvival} from '../web/lib/alteration-survival.mjs';
const clinical='#metadata\nPATIENT_ID\tOS_MONTHS\tOS_STATUS\na\t1\t1:DECEASED\nb\t2\t0:LIVING\nc\t3\t1\nd\t4\t0\ne\t1\t1\nf\tNA\t1';
const calls='PATIENT_ID,ALTERATION_STATUS\na,altered\nb,altered\nc,unaltered\nd,unaltered\nf,altered\nz,unknown';
test('joins by patient, counts exclusions and preserves censoring',()=>{
  const r=compareSurvival(clinical,calls);
  assert.deepEqual(r.excluded,{unknownAlteration:1,missingOutcome:1,unmatchedCalls:1});
  assert.deepEqual(r.strata.map(s=>[s.n,s.events,s.median]),[[2,1,1],[2,1,3]]);
  assert.ok(Math.abs(r.comparison.chi2-1)<1e-8);
});
test('rejects duplicate identifiers, invalid statuses and negative follow-up',()=>{
  assert.throws(()=>compareSurvival(clinical,calls+'\na,unknown'),/duplicate/);
  assert.throws(()=>compareSurvival(clinical,calls.replace('a,altered','a,untested')),/Invalid alteration/);
  assert.throws(()=>compareSurvival(clinical.replace('a\t1','a\t-1'),calls),/OS_MONTHS/);
});
test('all censored produces no comparison or median',()=>{
  const r=compareSurvival(clinical.replaceAll('1:DECEASED','0').replace('c\t3\t1','c\t3\t0'),calls);
  assert.equal(r.comparison,null);assert.ok(r.strata.every(s=>s.median===null));
});
