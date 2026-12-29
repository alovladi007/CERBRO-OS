import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newProject, normalize } from '../web/app/js/store.mjs';
import { projectForSync } from '../web/app/js/sync-project.mjs';
import { reviewDigest } from '../web/lib/signed-review.mjs';
import { protocolOf } from '../web/lib/review-project.mjs';
import { fieldsFor } from '../web/lib/protocol-fields.mjs';
import { inspectHistory, planRevision, protocolStamp, protocolDiff, removeProtocol } from '../web/lib/protocol-history.mjs';

const id='example-study';
const field={template:'review',title:'Sleep review',question:'Which epochs disagree?',selection:'Two reviewers'};
const request={fields:field,reason:'Local note only',linkedRuns:['private-run-id'],
  evidence:[{title:'Linked citation title',url:'https://example.org/paper'}]};
async function revise(project,req=request) {
  const change=await planRevision(await inspectHistory(project,id),req);
  change.apply(project);
  return change;
}

test('history retains the signed text projection, excludes links and stays local on manual publication',async()=>{
  const p=newProject('Test');
  assert.equal((await inspectHistory(p,id)).rows.length,0);
  await revise(p);
  const old=structuredClone(p.protocols[0]);
  assert.equal(old.version,1);
  assert.deepEqual(old.linkedRuns,request.linkedRuns);
  await revise(p,{fields:{...field,title:'Current draft',selection:'New criteria',question:'Revised question'}});
  const h=await inspectHistory(p,id);
  assert.equal(h.rows.length,2);
  assert.equal(h.rows[0].body.protocolSha256,await reviewDigest(protocolOf(old,fieldsFor(old))));
  assert.equal(h.rows[1].body.previous,h.rows[0].sha256);
  assert(!JSON.stringify(h).includes('private-run-id'));
  assert(!JSON.stringify(h).includes('Linked citation title'));
  const exported=projectForSync(p);
  assert.equal(exported.protocols[0].version,2);
  assert(!JSON.stringify(exported).includes('Local note only'));
  assert(!JSON.stringify(exported).includes('Two reviewers'));
  assert(!Object.hasOwn(exported,'protocolHistory'));
  const restored=normalize(JSON.parse(JSON.stringify({schema:'cerebro-workspace-v2',projects:[p],activeProjectId:p.id})));
  assert.deepEqual((await inspectHistory(restored.projects[0],id)).rows,h.rows);
});

test('template changes show field membership and restore an earlier text under a new version',async()=>{
  const p=newProject('Restore');
  await revise(p);
  const later={fields:{template:'observational',title:'Different',question:field.question,selection:'Inactive text',bias:'Bias log'},
    linkedRuns:['new-run-id'],evidence:[{title:'Current evidence',url:'https://example.org/current'}]};
  await revise(p,later);
  assert(!Object.hasOwn(p.protocols[0],'selection'));
  const h=await inspectHistory(p,id);
  const diff=protocolDiff(...h.rows.map(r=>r.body.protocol));
  assert.deepEqual(diff.find(s=>s.id==='selection'),{
    id:'selection', label:'Study selection',before:'Two reviewers',after:null});
  assert.equal(diff.find(s=>s.id==='bias').before,null);
  assert.equal(diff.find(s=>s.id==='bias').after,'Bias log');
  assert(!diff.some(x=>x.id==='question'));
  const change=await revise(p,{restoredFrom:1,reason:'Return to the original review criteria'});
  assert.equal(change.version,3);
  assert.equal(p.protocols[0].template,'review');
  assert.equal(p.protocols[0].selection,'Two reviewers');
  assert.deepEqual(p.protocols[0].linkedRuns,later.linkedRuns);
  assert.deepEqual(p.protocols[0].evidence,later.evidence);
  const final=await inspectHistory(p,id);
  assert.equal(final.rows[2].body.restoredFrom,1);
  assert.notEqual(final.rows[0].body.protocolSha256,final.rows[2].body.protocolSha256);
  assert.deepEqual(protocolDiff(final.rows[0].body.protocol,final.rows[2].body.protocol),[]);
  await assert.rejects(revise(p,{restoredFrom:3}));
  await assert.rejects(revise(p,{restoredFrom:0}));
  await assert.rejects(revise(p,{restoredFrom:2,fields:{...field}}));
});

test('preexisting drafts retain their actual version without inventing earlier text or dates',async()=>{
  const p=newProject('Imported');
  p.protocols.push({id,version:17,...field});
  const h=await inspectHistory(p,id);
  assert.equal(h.rows.length,1);
  assert.equal(h.rows[0].body.at,null);
  assert.equal(h.rows[0].body.action,'baseline');
  assert.equal(h.rows[0].body.protocol.version,17);
  assert(!Object.hasOwn(p,'protocolHistory'));
  await revise(p,{fields:{...field,title:'New'}});
  assert.deepEqual((await inspectHistory(p,id)).rows.map(r=>r.body.protocol.version),[17,18]);
  const q=newProject('Unnumbered');
  q.protocols.push({id,title:'Imported draft'});
  await revise(q);
  assert.equal(q.protocols[0].version,2);
});

test('edited history, altered anchors, gaps, duplicate records and cross-project swaps are blocked',async()=>{
  const original=newProject('Original');
  for (let i=0;i<3;i++) await revise(original,{fields:{...field,title:'Draft '+i}});
  for (const mutate of [
    (p,rows)=>{rows[0].body.reason='Changed';},
    (p,rows)=>{rows[0].body.protocol.title='Changed';},
    (p,rows)=>{rows.splice(1,1);},
    (p,rows)=>{rows.pop();},
    (p,rows)=>{rows[0].body.projectId='other';},
    (p,rows)=>{rows[0].body.protocol.sections[0].id='prototype';},
    p=>{p.id='other-project';}, p=>{p.protocols[0].title='Changed externally';},
    p=>{p.protocols.push(p.protocols[0]);}, p=>{p.protocolHistory.push(p.protocolHistory[0]);}
  ]) {
    const p=structuredClone(original);
    mutate(p,p.protocolHistory[0].entries);
    await assert.rejects(inspectHistory(p,id));
  }
  const p=structuredClone(original);
  const record=p.protocolHistory[0].entries.at(-1);
  record.body.action='restore'; record.body.restoredFrom=1;
  record.sha256=await reviewDigest(record.body);
  await assert.rejects(inspectHistory(p,id));
});

test('stale editors and double submission cannot overwrite a newer draft or move it to another project',async()=>{
  const p=newProject('First');
  await revise(p);
  const a=await inspectHistory(p,id), b=await inspectHistory(p,id);
  a.rows[0].body.protocol.title='Edited only in the public view';
  const first=await planRevision(a,{fields:{...field,title:'First edit'}});
  const second=await planRevision(b,{fields:{...field,title:'Second edit'}});
  assert.throws(()=>first.apply(structuredClone(p)),/changed/);
  first.apply(p);
  assert.throws(()=>first.apply(p),/changed/);
  assert.throws(()=>second.apply(p),/changed/);
  assert.equal(p.protocols[0].title,'First edit');
  assert.equal((await inspectHistory(p,id)).rows[0].body.protocol.title,'Sleep review');
  await assert.rejects(planRevision(b,request),/changed/);
  const pending=await inspectHistory(p,id);
  const staged=planRevision(pending,request);
  p.protocols[0].evidence=[{title:'New citation',url:'https://example.org'}];
  await assert.rejects(staged,/changed/);
});

test('bad drafts stop before mutation and deletion removes exactly the selected local history',async()=>{
  const p=newProject('Removal');
  for (const invalid of [{fields:{...field,title:'   '}},{fields:{...field,question:12}},
    {fields:{...field,template:'constructor'}},{fields:field,reason:'a'.repeat(1001)}])
    await assert.rejects(revise(p,invalid));
  assert.equal(p.protocols.length,0);
  await revise(p);
  const stamp=protocolStamp(p,id);
  await revise(p);
  assert.throws(()=>removeProtocol(p,id,stamp),/changed/);
  const other=await planRevision(await inspectHistory(p,'other'),request);
  other.apply(p);
  removeProtocol(p,id,protocolStamp(p,id));
  assert.deepEqual(p.protocols.map(p=>p.id),['other']);
  assert.deepEqual(p.protocolHistory.map(p=>p.id),['other']);
  assert.equal((await inspectHistory(p,id)).rows.length,0);
});

test('only typed protocol text and selected citation fields cross the publication boundary',()=>{
  const p=newProject();
  const draft={id:'a',title:'Present',question:'Q',evidence:[
    {title:'Legacy title',privateNote:'local'},
    {title:'Paper',url:'https://example.org',doi:'10.00/a',sourceData:{notes:'local'}}]};
  p.protocols.push(draft);
  assert.deepEqual(projectForSync(p).protocols[0].evidence,[
    {title:'Legacy title'},{title:'Paper',url:'https://example.org',doi:'10.00/a'}]);
  for(const bad of [{version:'2'},{version:-1},{template:'__proto__'},{template:['rct']},
    {question:{hidden:true}},{linkedRuns:[{run:'secret'}]},{createdAt:['date']},
    {evidence:[{title:'Valid',url:{notes:'secret'}}]}]) {
    assert.throws(()=>projectForSync({...p,protocols:[{...draft,...bad}]}),/Invalid protocol/);
  }
});
