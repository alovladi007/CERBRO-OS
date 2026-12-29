import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReviewKey, citationOf, issueAssignments, returnBallot, closeReview, REVIEW_LIMIT } from '../web/lib/signed-review.mjs';
import { screeningFlow, flowText } from '../web/lib/screening-flow.mjs';
import { flowMarkup } from '../web/app/js/views/screening-flow.mjs';

const protocol={title:'Unshared project',version:3,template:'review',
  sections:[{id:'question',label:'Question',value:'Confidential question?'}]};
const keys=()=>Promise.all(Array.from({length:3},createReviewKey));
const file=o=>new Blob([JSON.stringify(o)]);
const sources=async()=>Promise.all([0,1,2,3,4,5].map(i=>citationOf({key:'local-'+i,title:'Unshared title '+i,
  year:'1990',doi:'10.1234/cohort-'+i,journal:'Private periodical',abstract:'private passage'},true)));
const wrong='Wrong comparator',lost='Full text unavailable',other='Wrong population';
async function signed([manager,a,b],items,stage,left,right=left,selected=left,plan=protocol) {
  const assignments=await issueAssignments(manager,plan,items,stage);
  const vote=(r,i)=>({ref:items[i].ref,decision:r?'exclude':'include',reason:r||null});
  const first=await returnBallot(a,assignments[0],left.map(vote));
  const second=await returnBallot(b,assignments[1],right.map(vote));
  const resolutions=selected.flatMap((r,i)=>left[i]===right[i]?[]:[{vote:vote(r,i),rationale:'Confidential rationale'}]);
  return closeReview(manager,[first,second],resolutions);
}
async function fixture() {
  const [ids,papers]=await Promise.all([keys(),sources()]);
  const early=await signed(ids,papers,'abstract',[wrong,0,0,0,0,wrong],[wrong,wrong,0,0,0,other]);
  const later=papers.slice(1,5).reverse().map(x=>({...x,abstract:''}));
  const late=await signed(ids,later,'full-text',[0,lost,wrong,0],[0,0,other,0]);
  return {ids,papers,early,later,late};
}
test('Both signed stages reconcile by reference after reordering and optional abstract omission',async()=>{
  const {early,late}=await fixture();
  const a=await screeningFlow([file(early),file(late)]);
  assert.deepEqual(a,await screeningFlow([file(late),file(early)]));
  const s=a.summary;
  assert.deepEqual(s.flow,{screened:6,excludedAtScreening:2,sought:4,unavailable:1,
    assessed:3,excludedAfterAssessment:1,included:2});
  assert.equal(s.abstract.initial.agreed,5);
  assert.equal(s.fullText.initial.agreed,3);
  assert.equal(s.abstract.initial.eligibilityDisagreements,1);
  assert.equal(s.fullText.initial.reasonOnlyDisagreements,1);
  assert.equal(s.abstract.initial.adjudicated,2);
  assert.equal(s.fullText.initial.adjudicated,2);
  assert.equal(s.fullText.reasons.find(r=>r.reason===lost).count,1);
  assert.equal(s.abstract.reasons.some(r=>r.reason===lost),false);
  assert.equal(createHash('sha256').update(flowText(s)).digest('hex'),a.summarySha256);
  assert.doesNotMatch(flowText(s),/private|cohort-|local-|unshared|confidential|[a-f0-9]{64}|rationale|signature|reviewer/i);
  const markup=flowMarkup(a);
  assert.match(markup,/unavailable/);
  assert.match(markup,/Cohen/);
  assert.doesNotMatch(markup,/Unshared|private passage|Confidential|cohort-/);
});
test('No full text needed, all unavailable, and all included yield distinct denominators',async()=>{
  const ids=await keys(),papers=(await sources()).slice(0,2);
  const none=file(await signed(ids,papers,'abstract',[other,wrong]));
  const first=file(await signed(ids,papers,'abstract',[0,0]));
  const missing=file(await signed(ids,papers,'full-text',[lost,lost]));
  const all=file(await signed(ids,papers,'full-text',[0,0]));
  const x=await screeningFlow([none]);
  assert.equal(x.summary.fullText,null);
  assert.equal(x.summary.flow.sought,0);
  assert.equal(x.summary.abstract.initial.kappa,null);
  assert.match(flowMarkup(x),/Undefined/);
  await assert.rejects(screeningFlow([none,all]),/No records advanced/);
  const y=(await screeningFlow([first,missing])).summary;
  assert.equal(y.flow.assessed,0);
  assert.equal(y.flow.unavailable,2);
  assert.equal(y.flow.excludedAfterAssessment,0);
  const z=await screeningFlow([first,all]);
  assert.equal(z.summary.flow.included,2);
  assert.match(flowMarkup(z),/No records were excluded/);
});
test('No substituted, missing or changed record can count as the second stage',async()=>{
  const {ids,papers,early,later}=await fixture();
  for (const [c,why] of [[later.slice(1),/number reviewed/],[[papers[0],...later.slice(1)],/did not advance/],
      ...['doi','title','year','journal','abstract'].map(k=>[[{...later[0],[k]:'changed'},...later.slice(1)],/details changed/])]) {
    const late=await signed(ids,c,'full-text',c.map(()=>0));
    await assert.rejects(screeningFlow([file(early),file(late)]),why);
  }
});
test('Only compatible, ordered protocol stages pass even with two genuinely signed decisions',async()=>{
  const {ids,early,later,late,papers}=await fixture();
  const alternate=await keys(),all=later.map(()=>0);
  for (const [first,second,reason] of [
    [early,await signed(alternate,later,'full-text',all),/coordinator keys/],
    [early,await signed(ids,later,'full-text',all,all,all,{...protocol,version:4}),/protocol/],
    [early,await signed(ids,later,'full-text',all,all,all,{...protocol,title:'new title'}),/protocol/],
    [await signed(ids,papers,'abstract',[wrong,0,0,0,0,wrong]),late,/coordinator clock/]])
    await assert.rejects(screeningFlow([file(first),file(second)]),reason);
  const changedReaders=await signed([ids[0],alternate[1],alternate[2]],later,'full-text',all);
  assert.equal((await screeningFlow([file(early),file(changedReaders)])).summary.flow.included,4);
});
test('Incomplete stages, duplicate keys, format changes, invalid bytes and tampered ballots cannot yield counts',async()=>{
  const {early,late}=await fixture();
  const stale=structuredClone(late);
  stale.body.resolutions[0].rationale='submitted text';
  const a=file(early),f=file(late),t=JSON.stringify(late);
  for (const data of [[],[a],[f],[a,a],[f,f],[a,f,f],[a,file(stale)],[a,file(early.body.packets[0])],
      [a,new Blob(['\ufeff',t])],[a,new Blob([t+'\n'])],[a,new Blob([t.replace('{','{"key":"old",')])],
      [a,new Blob([new Uint8Array([255])])],[a,{size:REVIEW_LIMIT+1}],[a,new Blob([])]])
    await assert.rejects(screeningFlow(data));
});
