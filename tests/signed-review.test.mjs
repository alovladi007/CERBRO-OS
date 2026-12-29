import test from 'node:test';
import assert from 'node:assert/strict';
import { createReviewKey, readAssignment, issueAssignments, returnBallot, compareBallots,
  closeReview, verifyReview, citationOf, reviewKeyId, reviewDigest } from '../web/lib/signed-review.mjs';

const protocol = {title:'Example review',version:7,template:'review',
  sections:[{id:'question',label:'Question',value:'Which reports fit the review?'}]};
const reject = 'Wrong population';
const setup = async () => {
  const [coordinator,a,b] = await Promise.all(Array.from({length:3},createReviewKey));
  const citations=await Promise.all([0,1,2,3].map(i=>citationOf({key:'sensitiveId'+i,title:'Record '+i,year:1998,
    abstract:'privateAbstract',note:'excludedNote',url:'privateUrl',screening:'excludedVerdict'})));
  const assignments=await issueAssignments(coordinator,protocol,citations,'full-text');
  const include=i=>({ref:citations[i].ref,decision:'include',reason:null});
  const exclude=(i,reason=reject)=>({ref:citations[i].ref,decision:'exclude',reason});
  const votes = [[include(0),exclude(1),include(2),exclude(3)],[include(0),exclude(1),exclude(2),exclude(3,'Duplicate')]];
  const returns=await Promise.all([a,b].map((keys,i)=>returnBallot(keys,assignments[i],votes[i])));
  const resolutions=[{vote:include(2),rationale:'Confirmed eligibility in methods.'},
    {vote:exclude(3,'Duplicate'),rationale:'Same report as the first included record.'}];
  return {coordinator,a,b,citations,assignments,votes,returns,resolutions};
};

test('signed packets isolate decisions and identify disagreement about reasons as well as eligibility',async()=>{
  const {coordinator,assignments,returns,resolutions} = await setup();
  assert.equal(coordinator.privateKey.extractable,false);
  const text=JSON.stringify(assignments);
  for (const name of ['privateAbstract','excludedNote','privateUrl','sensitiveId','excludedVerdict','decision','privateKey']) assert.ok(!text.includes(name));
  const info=await readAssignment(assignments[0]);
  assert.equal(info.coordinator,await reviewKeyId(coordinator));
  assert.equal(info.protocolHash,await reviewDigest(protocol));
  const comparison=await compareBallots(returns.slice().reverse());
  assert.equal(comparison.agreement.paired,4);
  assert.equal(comparison.agreement.conflicts,1);
  assert.equal(comparison.agreement.kappa,.5);
  assert.equal(comparison.conflicts,2);
  const final=await closeReview(coordinator,returns,resolutions);
  const result=await verifyReview(JSON.parse(JSON.stringify(final)));
  assert.deepEqual(result.decisions.map(x=>x.decision),['include','exclude','include','exclude']);
  assert.equal(result.decisions[3].reason,'Duplicate');
  assert.equal(result.digest,await reviewDigest(final));
  assert.equal(result.batch.protocol.version,7);
});

test('an assignment cannot be swapped, edited, self-signed or returned twice by one key',async()=>{
  const {coordinator,a,b,citations,assignments,votes,returns,resolutions} = await setup();
  const changed=structuredClone(assignments[0]);
  changed.body.batch.protocol.version++;
  await assert.rejects(readAssignment(changed),/signature/);
  await assert.rejects(returnBallot(coordinator,assignments[0],votes[0]),/coordinator/);
  await assert.rejects(compareBallots([returns[0],returns[0]]),/distinct/);
  await assert.rejects(compareBallots([returns[0],await returnBallot(a,assignments[1],votes[1])]),/same reviewer/);
  const newer=await issueAssignments(coordinator,protocol,citations,'full-text');
  await assert.rejects(compareBallots([returns[0],await returnBallot(b,newer[1],votes[1])]),/differs/);
  await assert.rejects(compareBallots([returns[0],{assignment:newer[1],ballot:returns[1].ballot}]),/another assignment/);
  await assert.rejects(closeReview(a,returns,resolutions),/coordinator/);
  await assert.rejects(closeReview(coordinator,returns,resolutions.slice(1)),/every disagreement/);
  const final=await closeReview(coordinator,returns,resolutions);
  final.body.resolutions[1].vote.decision='include';
  await assert.rejects(verifyReview(final),/signature/);
});

test('rejects duplicate references, added content, missing votes and wrong reason codes',async()=>{
  const {coordinator,a,citations,assignments,votes} = await setup();
  await assert.rejects(issueAssignments(coordinator,protocol,[citations[0],citations[0]]),/Duplicate/);
  await assert.rejects(issueAssignments(coordinator,{...protocol,privateNotes:'no'},citations));
  await assert.rejects(issueAssignments(coordinator,protocol,[{...citations[1],link:'no'}]));
  await assert.rejects(returnBallot(a,assignments[0],votes[0].slice(1)),/each/);
  await assert.rejects(returnBallot(a,assignments[0],votes[0].slice().reverse()),/sequence/);
  votes[0][1].reason=null;
  await assert.rejects(returnBallot(a,assignments[0],votes[0]),/reason/);
  const [abstract] = await issueAssignments(coordinator,protocol,citations);
  votes[0][1].reason='Full text unavailable';
  await assert.rejects(returnBallot(a,abstract,votes[0]),/reason/);
  assert.equal((await citationOf({title:'T',key:'k',abstract:'opt-in'},true)).abstract,'opt-in');
});

import { protocolOf, prepareCitations, planApplication, applyPlan } from '../web/lib/review-project.mjs';
const fieldsFor=()=>[['title','Title'],['question','Question']];
test('verified screening updates only matching projects while preserving extraction data and stage history',async()=>{
  const [coordinator,a,b]=await Promise.all(Array.from({length:3},createReviewKey));
  const draft={title:'Protocol',version:2,template:'review',question:'What is eligible?',linkedRuns:['excluded']};
  const project={id:'p1',updatedAt:'t1',papers:[{key:'one',title:'Study A'},{key:'two',title:'Study B'}],
    screening:{},pairedReview:[{key:'one',extraction:'previous extraction'}],protocols:[draft]};
  async function run(stage) {
    const citations=await prepareCitations(project,stage,false);
    const prompts=await issueAssignments(coordinator,protocolOf(draft,fieldsFor(draft)),citations,stage);
    const votes=citations.map((c,i)=>({ref:c.ref,decision:stage==='full-text'||i?'exclude':'include',
      reason:stage==='full-text'?'Full text unavailable':i?'Wrong population':null}));
    const packets=await Promise.all([a,b].map((k,i)=>returnBallot(k,prompts[i],votes)));
    return closeReview(coordinator,packets,[]);
  }
  const final=await run('abstract');
  const plan=await planApplication(final,project,fieldsFor);
  assert.throws(()=>applyPlan({...project,id:'p2'},plan),/changed/);
  assert.throws(()=>applyPlan({...project,updatedAt:'t2'},plan),/changed/);
  await assert.rejects(planApplication(final,{...project,protocols:[{...draft,version:3}]},fieldsFor),/protocol/);
  await assert.rejects(planApplication(final,{...project,papers:project.papers.slice(1)},fieldsFor),/records/);
  await assert.rejects(planApplication(final,{...project,screening:{one:{decision:'maybe'}}},fieldsFor),/overwrite/);
  applyPlan(project,plan);
  assert.equal(project.pairedReview[0].extraction,'previous extraction');
  assert.equal(project.screening.one.decision,'include');
  assert.equal(project.screening.two.reason,'Wrong population');
  await assert.rejects(planApplication(final,project,fieldsFor),/already applied/);
  const next=await planApplication(await run('full-text'),project,fieldsFor);
  assert.equal(next.rows.length,1);
  applyPlan(project,next);
  assert.equal(project.screening.one.reason,'Full text unavailable');
  assert.equal(project.screening.one.prior.decision,'include');
  assert.equal(project.screening.two.stage,'abstract');
  assert.equal(project.signedReviews.length,2);
  assert.equal(project.signedReviews[1].priorPairs[0].extraction,'previous extraction');
});
