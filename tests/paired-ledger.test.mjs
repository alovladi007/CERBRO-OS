import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectLedger,saveLedger,applyBallot,ledgerSummary,stillCurrent} from '../web/lib/paired-ledger.mjs';
import {logRun} from '../web/app/js/ui.mjs';
import {store} from '../web/app/js/store.mjs';

const ballot=(...votes)=>({schema:'screening-ballot-v1',votes:votes.map(([key,decision='include'])=>({key,decision}))});
const project=()=>({
  id:'study',papers:['a','b','c','d','__proto__'].map(key=>({key,title:'Study '+key})),
  screening:{a:{decision:'include',stage:'abstract'},b:{decision:'exclude',stage:'full-text',prior:{decision:'include'}}},
  pairedReview:[
    {key:'a',stage:'abstract',first:'include',second:'include',firstReason:'',secondReason:'',resolution:'',reason:''},
    {key:'b',stage:'full-text',first:'include',second:'exclude',resolution:'exclude',reason:'Wrong task',
      firstReason:'',secondReason:'Wrong comparator',futureField:['keep']}
  ],
  signedReviews:[{id:'example',stage:'full-text',priorPairs:[{key:'b',stage:'abstract',first:'include',second:'include'}]}]
});
test('editing extraction retains stage, prior, votes, both reasons, extension fields and application history',()=>{
  for (const key of ['a','b']){
    const p=project(),wanted=structuredClone(p), selected=selectLedger(p,key);
    assert.ok(selected.fixed);
    selected.entry.reason='untrusted display edit';
    const note={extraction:'follow-up',bias:'not masked',certainty:'unclear'};
    Object.assign(wanted.pairedReview.find(row=>row.key===key),note);
    saveLedger(p,selected,note);
    assert.deepEqual(p,wanted);
    assert.throws(()=>saveLedger(p,selected,{extraction:'second edit'}),/changed/);
    const edited=selectLedger(p,key);
    for (const k of ['first','second','resolution','reason'])
      assert.throws(()=>saveLedger(p,edited,{[k]:'other'}),/cannot be changed/);
    assert.deepEqual(wanted,p);
  }
});
test('never pool abstract, full text and ordinary ballots or guess the stage',()=>{
  const p=project();
  applyBallot(p,selectLedger(p,'c'),'first',ballot(['c']));
  const {byStage,agreement}=ledgerSummary(p);
  assert.equal(agreement,null);
  assert.deepEqual(byStage.map(row=>[row.stage,row.paired,row.conflicts]),[
    ['abstract',1,0],['full-text',1,1],['unversioned',0,0]]);
  p.pairedReview.length=1;
  assert.equal(ledgerSummary(p).agreement.paired,1);
  for (const mode of ['full-text',undefined,null]){
    p.pairedReview[0].stage=mode;
    const r=ledgerSummary(p);
    assert.equal(r.agreement,null);
    assert.equal(r.byStage[0].stage,'unresolved');
    assert.equal(r.byStage[0].paired,null);
    assert.ok(selectLedger(p,'a').fixed);
  }
});
test('a partially preserved older application stays protected',()=>{
  const p=project();
  p.pairedReview[0]={key:'a',first:'include',second:'include'};
  assert.ok(selectLedger(p,'a').fixed);
  delete p.screening.b.stage;
  p.pairedReview.pop();
  assert.throws(()=>saveLedger(p,selectLedger(p,'b'),{bias:'test'}),/no paired history/);
  assert.throws(()=>applyBallot(p,selectLedger(p,'b'),'second',ballot(['b'])),/staged/);
});
test('ordinary ballots and explicit adjudication remain available',()=>{
  const p=project();
  applyBallot(p,selectLedger(p,'c'),'first',ballot(['c'],['__proto__']));
  applyBallot(p,selectLedger(p,'c'),'second',ballot(['c','exclude']));
  const s=selectLedger(p,'c'), choices={first:'include',second:'exclude',resolution:'exclude'};
  assert.throws(()=>saveLedger(p,s,choices),/rationale/);
  saveLedger(p,s,{...choices,reason:'Other population'});
  assert.equal(selectLedger(p,'c').entry.reason,'Other population');
  assert.equal(selectLedger(p,'__proto__').entry.first,'include');
  assert.equal({}.first,undefined);
  assert.equal(ledgerSummary(p).byStage.at(-1).conflicts,1);
});
test('mixed ballot failures are atomic, including valid votes preceding a protected entry',()=>{
  for (const bad of [ballot(['d'],['b']),ballot(['d'],['unrecognized']),ballot(['d'],['d']),
    ballot(['d'],['c','exclude']),ballot(['d'],['c','unknown']),{},ballot(),{...ballot(),votes:[null]}]){
    const p=project();
    applyBallot(p,selectLedger(p,'c'),'first',ballot(['c']));
    const before=structuredClone(p);
    assert.throws(()=>applyBallot(p,selectLedger(p,'d'),'first',bad));
    assert.deepEqual(p,before);
  }
});
test('same-ID restoration and delayed ballot changes cannot commit into a stale selection',()=>{
  for (const mutate of [
    p=>structuredClone(p),p=>{p.screening.c={decision:'include'};return p;},
    p=>{p.signedReviews[0].id='other';return p;},
    p=>{p.papers[0].abstract='other';return p;},
    p=>{p.pairedReview[0].extraction='other';return p;}
  ]){
    const original=project(),s=selectLedger(original,'c'),p=mutate(original),snapshot=structuredClone(p);
    assert.equal(stillCurrent(p,s),false);
    assert.throws(()=>applyBallot(p,s,'second',ballot(['c'])),/changed/);
    assert.throws(()=>saveLedger(p,s,{bias:'replacement'}),/changed/);
    assert.deepEqual(p,snapshot);
  }
});
test('duplicate and missing keys are rejected',()=>{
  const p=project();
  assert.throws(()=>selectLedger(p,'x'),/publication/);
  p.papers.push(p.papers[0]);
  assert.throws(()=>selectLedger(p,'a'),/publication/);
  assert.throws(()=>applyBallot(p,selectLedger(p,'c'),'second',ballot(['c'])),/Duplicate/);
  p.pairedReview.push(p.pairedReview[0]);
  assert.throws(()=>ledgerSummary(p),/duplicate/);
});
test('a provenance write hashing across a restore cannot target a replacement project with the same ID',async()=>{
  const prior=store.state;
  try {
    const old=store.project,pending=logRun('example',[],{example:true});
    store.state=structuredClone(prior);
    const result=await pending;
    assert.equal(result.persistence,'project-unavailable');
    assert.equal(old.runs.length,0);
    assert.equal(store.project.runs.length,0);
  } finally{store.state=prior;}
});
