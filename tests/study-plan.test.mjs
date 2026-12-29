import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRun} from '../web/app/js/provenance.mjs';
import {newProject,normalize,createWorkspaceStore} from '../web/app/js/store.mjs';
import {fieldsFor} from '../web/app/js/views/protocols.mjs';
import {projectFingerprint,projectForSync} from '../web/app/js/sync-project.mjs';
import {protocolOf} from '../web/lib/review-project.mjs';
import {reviewDigest} from '../web/lib/signed-review.mjs';
import {makeReview,REVIEW_VERSION} from '../web/lib/sleep-review.mjs';
import {inventory} from '../web/lib/study-inventory.mjs';
import {homePlanReview} from '../web/app/js/views/study-plan.mjs';
import {studySources,inspectStudyPlans,prepareStudyEdit,applyStudyEdit,overviewGroups} from '../web/lib/study-plan.mjs';

const view=p=>inspectStudyPlans(p,fieldsFor);
const draft=()=>({id:'protocol-a',version:2,template:'review',title:'EEG evidence',
  question:'How many measurements were checked?',selection:'Review two records.',
  linkedRuns:['outside-selection'],evidence:[{title:'not frozen'}]});
const request={action:'freeze',sourceId:'chb',protocolId:'protocol-a',analysis:'Count first-recording events'};
async function project() {
  const p=newProject('Research');
  p.protocols.push(draft());
  p.runs.push(await createRun('event-audit',{token:'input-private'},{observed:17},
    {resultData:{record:'full-output-private'}}));
  return p;
}
async function update(p,action) {
  const ticket=await prepareStudyEdit(await view(p),action);
  applyStudyEdit(p,ticket);
  return ticket.id;
}
const plan=p=>update(p,request);
const link=(p,planId)=>update(p,{action:'link',planId,runId:p.runs[0].id,attested:true});
const item=async p=>(await view(p)).plans[0];

test('sources come from the shipped inventory, retain counts and label known and unspecified versions',()=>{
  const sources=studySources();
  assert.deepEqual(sources.map(x=>x.id),inventory().studies.map(x=>x.id));
  for (const s of sources) {
    const original=inventory().studies.find(x=>x.id===s.id);
    for (const key of ['title','cohort','credit','license','url','counts']) assert.deepEqual(s[key],original[key]);
    assert.throws(()=>{s.counts.bad=1;},TypeError);
  }
  assert.equal(sources.find(s=>s.id==='dandi-001544').version,'0.260827.1410');
  assert.equal(sources.find(s=>s.id==='brainvision').version,'1.0.0');
  assert.equal(sources.find(s=>s.id==='brainvision').metadata,true);
  for (const id of ['baseline','imagery','movement','telemetry','cassette','chb'])
    assert.equal(sources.find(s=>s.id===id).version,'1.0.0',id);
  assert.equal(sources.find(s=>s.id==='graz-a').version,null);
  assert.equal(sources.find(s=>s.id==='graz-a').doi,null);
  assert.equal(sources.find(s=>s.id==='paired').version,'Zenodo v1');
});

test('a frozen plan retains the exact signed-review protocol projection and a separate source fingerprint',async ()=>{
  const p=await project();
  const original=structuredClone(p.protocols);
  const id=await plan(p);
  const row=await item(p), s=row.entry.snapshot;
  assert.equal(s.id,id);
  assert.equal(s.projectId,p.id);
  assert.equal(row.status,'analysis');
  assert.deepEqual(p.protocols,original);
  const expected=protocolOf(draft(),fieldsFor(draft()));
  assert.deepEqual(s.protocol,expected);
  assert.equal(s.protocolSha256,await reviewDigest(expected));
  assert.equal(s.sourceSha256,await reviewDigest(studySources().find(x=>x.id==='chb')));
  assert.equal(row.entry.head,await reviewDigest(s));
  assert.equal(s.source.doi,'10.13026/C2K01R');
  assert.equal(s.source.counts['selected channel samples'],491288576);
  assert.throws(()=>{s.protocol.sections[0].value='different';},TypeError);
  assert.doesNotMatch(JSON.stringify(p.studyPlans),/outside-selection|not frozen|input-private/);
  p.protocols[0].linkedRuns=[];
  assert.equal((await item(p)).status,'analysis');
});

test('attested saved results progress through review, follow-up, local checking, reopening and terminal withdrawal',async ()=>{
  const p=await project(), planId=await plan(p);
  const run=structuredClone(p.runs[0]);
  const change=(action,note)=>update(p,{action,planId,note});
  await assert.rejects(change('check'));
  await assert.rejects(update(p,{action:'link',planId,runId:run.id}),/Confirm/);
  await assert.rejects(change('follow-up','Before an analysis'));
  await link(p,planId);
  const linked=await item(p);
  assert.equal(linked.status,'review');
  assert.equal(linked.entry.history[0].body.attested,true);
  assert.equal(linked.link.resultSha256,createHash('sha256').update(JSON.stringify(run.result)).digest('hex'));
  assert.equal(linked.link.recordSha256,createHash('sha256').update(JSON.stringify(run)).digest('hex'));
  assert.equal(linked.link.fullResultSha256,run.fullResultSha256);
  assert.equal(linked.link.inputRetained,true);
  assert.doesNotMatch(JSON.stringify(p.studyPlans),/input-private|full-output-private|"observed":17/);
  await assert.rejects(link(p,planId));
  await assert.rejects(change('follow-up',' '),/reason/);
  await change('follow-up','Check endpoint alignment.');
  assert.equal((await item(p)).status,'follow-up');
  await change('check','Alignment reviewed.');
  assert.equal((await item(p)).status,'checked');
  await assert.rejects(change('check'));
  await change('follow-up','Additional check');
  await assert.rejects(change('withdraw',''),/reason/);
  await change('withdraw','New design');
  assert.equal((await item(p)).status,'withdrawn');
  await assert.rejects(change('check'),/withdrawn/);
  assert.deepEqual(p.runs,[run]);
  assert.equal(p.studyPlans[0].history.length,5);
});

test('run summaries, retained inputs and evidence metadata are checked without accepting missing or duplicate identities',async ()=>{
  for (const mutate of [r=>r.result.observed++,r=>r.input.token='changed']) {
    const p=await project(), id=await plan(p);
    mutate(p.runs[0]);
    await assert.rejects(link(p,id),/fingerprint/);
    assert.equal((await item(p)).status,'analysis');
  }
  for (const mutate of [p=>p.runs.pop(),p=>p.runs.push({...p.runs[0]}),p=>p.runs[0].tool='replaced',
    p=>p.runs[0].methodVersion='new',p=>p.runs[0].fullResultSha256='1'.repeat(64),
    p=>p.runs[0].result.observed++,p=>p.runs[0].input.token='changed',p=>p.runs[0].resultSha256='2'.repeat(64)]) {
    const p=await project(), planId=await plan(p);
    await link(p,planId);
    mutate(p);
    const status=await item(p);
    assert.equal(status.status,'blocked');
    assert.equal(status.phase,'review');
    await assert.rejects(update(p,{action:'check',planId}));
    await update(p,{action:'withdraw',planId,note:'Unable to verify.'});
    assert.equal((await item(p)).status,'withdrawn');
  }
});

test('omitted inputs remain explicitly unverifiable, and missing or legacy fingerprints cannot be linked',async ()=>{
  const p=await project();
  p.runs.unshift(await createRun('local-eeg',{large:'private'},{value:6},{fingerprintOnly:true,summary:{samples:123}}));
  p.runs.push({id:'old',tool:'legacy',result:{value:6}});
  const planId=await plan(p);
  assert.equal((await view(p)).runs.length,2);
  await assert.rejects(update(p,{action:'link',planId,runId:'old',attested:true}));
  await link(p,planId);
  assert.equal((await item(p)).link.inputRetained,false);
  p.runs[0].input.summary.samples++;
  assert.equal((await item(p)).status,'blocked');
});

test('changed, missing or duplicated protocols keep the old snapshot and source drift cannot rebind',async ()=>{
  for (const modify of [p=>p.protocols[0].question='Changed',p=>p.protocols[0].selection='Another comparator',
    p=>p.protocols[0].version++,p=>p.protocols[0].id='new-id',p=>p.protocols=[],p=>p.protocols.push(draft())]) {
    const p=await project(), id=await plan(p);
    modify(p);
    const row=await item(p);
    assert.equal(row.status,'blocked');
    assert.equal(row.entry.snapshot.protocol.version,2);
    assert.equal(row.entry.snapshot.protocol.sections[0].value,draft().question);
    await assert.rejects(link(p,id));
  }
  const p=await project(), planId=await plan(p);
  const entry=p.studyPlans[0];
  // Simulate an intact earlier inventory version with a different recording count.
  entry.snapshot.source.counts['listed recordings']--;
  entry.snapshot.sourceSha256=await reviewDigest(entry.snapshot.source);
  entry.head=entry.snapshotSha256=await reviewDigest(entry.snapshot);
  const old=await item(p);
  assert.equal(old.status,'blocked');
  assert.match(old.issues[0],/inventory entry/);
  await assert.rejects(link(p,planId));
});

test('alterations of snapshots, content hashes and chained events are quarantined individually',async ()=>{
  const p=await project(), planId=await plan(p);
  await link(p,planId);
  await update(p,{action:'check',planId,note:'Checked'});
  for (const tamper of [x=>x.snapshot.projectId='foreign',x=>x.snapshot.source.credit='Other',
    x=>x.snapshot.source.counts['listed recordings']++,x=>x.snapshot.protocol.version++,
    x=>x.snapshot.protocol.sections[0].value='changed',x=>x.snapshot.analysis='other',
    x=>x.snapshotSha256='f'.repeat(64),x=>x.history.reverse(),x=>x.history.pop(),
    x=>x.history[0].body.attested=false,x=>x.history[0].body.run.id='next',x=>x.history[1].body.note='Approved',
    x=>x.history[1].body.previous='f'.repeat(64),x=>x.head='0'.repeat(64),x=>x.extra=true]) {
    const edited=structuredClone(p);
    tamper(edited.studyPlans[0]);
    assert.equal((await item(edited)).status,'invalid');
    await assert.rejects(update(edited,{action:'withdraw',planId,note:'ignore'}));
  }
  p.studyPlans.push(null);
  assert.deepEqual((await view(p)).plans.map(x=>x.status),['checked','invalid']);
  p.studyPlans.push(structuredClone(p.studyPlans[0]));
  assert.ok((await view(p)).plans.every(x=>x.status==='invalid'));
  p.studyPlans={unexpected:true};
  await assert.rejects(view(p),/cannot be read/);
});

test('stale UI selections, edits during hashing, replayed tickets and cross-project writes fail closed',async ()=>{
  const p=await project(), other=await project();
  const before=await view(p);
  p.protocols[0].question='Different question';
  await assert.rejects(prepareStudyEdit(before,request),/changed/);
  const board=await view(p);
  const a=await prepareStudyEdit(board,request), b=await prepareStudyEdit(board,request);
  assert.throws(()=>applyStudyEdit(other,a),/changed/);
  assert.throws(()=>applyStudyEdit(p,a));
  applyStudyEdit(p,b);
  assert.throws(()=>applyStudyEdit(p,b));
  await assert.rejects(prepareStudyEdit(board,request));
  other.studyPlans=structuredClone(p.studyPlans);
  assert.equal((await item(other)).status,'invalid');
  const planId=b.id;
  const ticket=await prepareStudyEdit(await view(p),{action:'link',planId,runId:p.runs[0].id,attested:true});
  p.runs[0].result.observed++;
  assert.throws(()=>applyStudyEdit(p,ticket),/changed/);
  assert.equal((await item(p)).status,'analysis');
  const one=await view(p);
  const inFlight=prepareStudyEdit(one,request);
  p.updatedAt='later';
  await assert.rejects(inFlight,/changed/);
});

test('backups round-trip local plans while sync projection and fingerprint omit the entire queue',async ()=>{
  const store=createWorkspaceStore(), p=await project();
  store.state.projects=[p,newProject('Other')];
  store.state.activeProjectId=p.id;
  const prior=await projectFingerprint(p);
  const planId=await plan(p);
  await link(p,planId);
  await update(p,{action:'follow-up',planId,note:'project-local-only'});
  p.updatedAt='2026-12-09T00:00:00.000Z';
  assert.equal(await projectFingerprint(p),prior);
  assert.doesNotMatch(JSON.stringify(projectForSync(p)),/project-local-only|studyPlans|input-private|Count first-recording/);
  const restored=normalize(JSON.parse(store.exportJSON()));
  assert.deepEqual(restored.projects[0].studyPlans,p.studyPlans);
  assert.equal((await item(restored.projects[0])).status,'follow-up');
  assert.equal((await view(restored.projects[1])).plans.length,0);
});

test('unavailable sources, malformed choices and blank or unnumbered questions cannot seed plans',async ()=>{
  const p=await project();
  await assert.rejects(update(p,{...request,sourceId:'not-in-inventory'}));
  await assert.rejects(update(p,{...request,analysis:'a'.repeat(501)}));
  for (const draft of [{question:''},{question:'  '},{version:0},{title:[]},{id:'x/path'}]) {
    const copy=structuredClone(p);
    Object.assign(copy.protocols[0],draft);
    assert.equal((await view(copy)).protocols.length,0);
    await assert.rejects(plan(copy));
  }
});

test('the shipped Sleep Telemetry replay links its saved summary and records the full review fingerprint',async ()=>{
  const p=newProject('Sleep review');
  p.protocols.push({...draft(),title:'Sleep Telemetry',question:'How many epochs match the reference stage?'});
  const planId=await update(p,{...request,sourceId:'telemetry',analysis:'Compare full-night stage counts'});
  const review=await makeReview({cohort:'telemetry',scope:'full',model:'combined',stage:1});
  const {recipe,sha256,source,result}=review;
  p.runs.push(await createRun('sleep-review',{recipe,sha256},{
    state:'pending',dataset:source.dataset,study:source.study,windows:result.epochs,
    accuracy:result.accuracy,macroF1:result.macroF1
  },{methodVersion:REVIEW_VERSION,resultData:review}));
  await link(p,planId);
  const row=await item(p);
  assert.equal(row.status,'review');
  const frozen=row.entry.snapshot.source;
  assert.equal(frozen.doi,source.doi);
  assert.equal(frozen.title,source.study);
  assert.equal(frozen.counts['retained epochs'],result.epochs);
  assert.equal(row.link.fullResultSha256,createHash('sha256').update(JSON.stringify(review)).digest('hex'));
  assert.doesNotMatch(JSON.stringify(p.studyPlans),/"matrix"|"accuracy"|"recipe"/);
});


test('the project home reports verified queue stages without history or run details',async()=>{
  const p=await project();
  assert.deepEqual(overviewGroups(await view(p)),[]);
  p.protocols[0].title='<img src=x> test';
  const a=await plan(p);
  await link(p,a);
  await update(p,{action:'follow-up',planId:a,note:'private text'});
  const b=await plan(p);
  await plan(p);
  const board=await view(p);
  const groups=overviewGroups(board);
  assert.deepEqual(groups.map(s=>[s.status,s.count]),[['follow-up',1],['analysis',2]]);
  assert.equal(groups[0].first.version,2);
  assert.equal(groups[0].first.release,'1.0.0');
  const content=await homePlanReview(p);
  assert.match(content,/Study queue · 3 open/);
  assert.match(content,/href="#overview\/plan\/follow-up"/);
  assert.match(content,/Protocol v2/);
  assert.match(content,/&lt;img/);
  assert.doesNotMatch(content,/<img|private text|input-private|protocol-a|full-output-private/);
  for(const id of [p.id,a,b,p.runs[0].id]) assert.ok(!content.includes(id));
  assert.throws(()=>overviewGroups(structuredClone(board)));
  await update(p,{action:'check',planId:a,note:'private check'});
  assert.throws(()=>overviewGroups(board),/changed/);
  const closed=overviewGroups(await view(p)).find(g=>g.status==='checked');
  assert.deepEqual(closed,{status:'checked',count:1});
});
test('a damaged history gives no title and a changed protocol returns to the top of the queue',async()=>{
  const p=await project();
  await plan(p);
  await plan(p);
  p.protocols[0].version++;
  p.studyPlans[0].snapshot.protocol.title='unverified title';
  const groups=overviewGroups(await view(p));
  assert.deepEqual(groups.map(g=>g.status),['invalid','blocked']);
  assert.deepEqual(groups[0],{status:'invalid',count:1});
  assert.equal(groups[1].first.version,2);
  const content=await homePlanReview(p);
  assert.doesNotMatch(content,/unverified title/);
  assert.match(content,/History problem/);
  assert.match(content,/Records changed/);
});
