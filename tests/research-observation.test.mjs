import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newPlan, loadPlan, inspectFile, status, finish, serialize, summarize, TASK, MAX_BYTES } from '../web/lib/research-observation.mjs';
import { makeReview } from '../web/lib/sleep-review.mjs';

const plan=await newPlan(5,'rehearsal');
const success=['found','inspected','exported','reopened','assessed'];
const trace=(actions,tick=1000)=>actions.map((action,i)=>({action,ms:(i+1)*tick}));
const attempt=async(slot,actions,tick)=>serialize(await finish(plan,slot,trace(actions,tick)));
const completed=await attempt(1,success);
const recovered=await attempt(2,['help','found','inspected','wrong-selection','exported','rejected','reopened','assessed'],2000);
const unresolved=await attempt(3,['found','inspected','exported','rejected','comparison']);
const noAccess=await attempt(4,['access']);
const noDecision=await attempt(5,[...success.slice(0,4),'interruption']);

test('a fixed observer plan binds a mode, a fresh round, an exact public comparison and 5–10 slots',async()=>{
  assert.deepEqual(await loadPlan(serialize(plan)),plan);
  assert.equal(plan.target,(await makeReview(TASK)).sha256);
  assert.notEqual(plan.sha256,(await newPlan(5,'rehearsal')).sha256);
  for(const size of [0,4,5.1,11,'5',null])await assert.rejects(newPlan(size,'pilot'));
  await assert.rejects(newPlan(8,'unreviewed'));
  await assert.rejects(newPlan(9,'pilot','private name'));
  for(const change of [{size:6},{mode:'pilot'},{extra:'name'},{sha256:'0'.repeat(64)}]){
    await assert.rejects(loadPlan(serialize({...plan,...change})));
  }
});

test('recheck both complete sleep exports and reject a changed selection, count, duplicate field and oversize bytes',async()=>{
  const encode=review=>Buffer.from(JSON.stringify(review,null,2));
  const correct=await makeReview(TASK);
  assert.equal(await inspectFile(plan,encode(correct)),'matched');
  assert.equal(await inspectFile(plan,encode(await makeReview({...TASK,stage:3}))),'wrong-selection');
  const duplicate=encode(correct).toString().replace('{','{"schema":"other",');
  assert.equal(await inspectFile(plan,Buffer.from(duplicate)),'rejected');
  correct.matrix[4][1]++;
  assert.equal(await inspectFile(plan,encode(correct)),'rejected');
  for(const data of [Buffer.alloc(MAX_BYTES+1),Buffer.from([255]),Buffer.alloc(0),123]){
    assert.equal(await inspectFile(plan,data),'unreadable');
  }
});

test('events cannot skip review steps, backdate, fail the wrong step or continue after a stop',async()=>{
  for(const events of [trace(['assessed']),trace(['access','help']),trace(['rejected']),
    trace(['found','exported']),trace([...success,'help']),trace(['private label']),trace(['found','found']),
    [{ms:3,action:'found',label:'private'}], [{action:'found',ms:40},{action:'help',ms:39}],
    [{action:'help',ms:Infinity}],trace(Array(251).fill('help'))]){
    assert.throws(()=>status(events));
    await assert.rejects(finish(plan,1,events));
  }
  for(const slot of [6,0,1.5,'1'])await assert.rejects(finish(plan,slot,trace(success)));
  await assert.rejects(finish(plan,1,trace(success,0)));
  await assert.rejects(finish(plan,1,trace(['found'])));
  await assert.rejects(finish(plan,1,trace(['access'],86400001)));
});

test('distinguish reopening from assessment and preserve failures in the elapsed-time denominators',async()=>{
  const partial=await summarize(plan,[completed,recovered]);
  assert.equal(partial.completionFraction,null);
  assert.equal(partial.cleanFraction,null);
  assert.equal(partial.missing,3);
  const full=await summarize(plan,[completed,recovered,unresolved,noAccess,noDecision]);
  assert.deepEqual([full.complete,full.reopened,full.stopped,full.withoutHelpOrErrors],[2,3,3,1]);
  assert.equal(full.completionFraction,0.4);
  assert.equal(full.cleanFraction,0.2);
  assert.equal(full.fileFailures,3);
  assert.equal(full.sessionsWithErrors,2);
  assert.equal(full.unresolved,1);
  assert.equal(full.helpRequests,1);
  assert.deepEqual(full.timeToReopen,{measured:3,medianMillis:4000});
  assert.deepEqual(full.timeToFinish,{measured:2,medianMillis:10500});
  assert.deepEqual(full.lastErrorToReopen,{measured:1,medianMillis:2000});
  for(const value of [plan.round,plan.sha256,JSON.parse(completed).sha256,'"events"','"slot"']){
    assert.ok(!serialize(full).includes(value));
  }
  const none=await summarize(plan,[noAccess]);
  assert.deepEqual(none.timeToFinish,{measured:0,medianMillis:null});
  assert.equal(none.independenceVerified,false);
});

test('reject duplicate slots, mixed rounds, rehearsal results in a pilot, altered or unrecognized files',async()=>{
  const other=await newPlan(5,'pilot');
  const duplicate=await attempt(1,['access']);
  const foreign=serialize(await finish(other,2,trace(success)));
  const changed=JSON.parse(completed);
  changed.events[2].ms++;
  for(const files of [[],[completed,duplicate],[completed,completed],[completed,foreign],[serialize(changed)],
    ['a'.repeat(MAX_BYTES+1)],[serialize({...JSON.parse(completed),operator:'private'})],[completed.trim()]]){
    await assert.rejects(summarize(plan,files));
  }
  await assert.rejects(summarize(other,[recovered]));
});
