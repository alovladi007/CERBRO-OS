import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRun } from '../web/app/js/provenance.mjs';
import { newProject, createWorkspaceStore, normalize } from '../web/app/js/store.mjs';
import { projectForSync, projectFingerprint } from '../web/app/js/sync-project.mjs';
import { makeProjectBundle, serializeBundle } from '../web/lib/project-bundle.mjs';
import { tTestSampleSize } from '../web/lib/science.mjs';
import { NOTEBOOK_SCHEMA, verifyNotebook, prepareNotebookEntry, notebookChanges, notebookLinks,
  notebookChoices, notebookMarkdown, hashNotebookFile, MAX_FILE_BYTES, EXPORT_FIELDS } from '../web/lib/research-notebook.mjs';

const text = 'PRIVATE_LOCAL_SENTINEL';
const draft = {date:'2026-02-12',title:'Imaging session',question:'Can this be reproduced?',
  procedure:'Small generated tests',observations:'Two checks passed.',nextSteps:'Repeat independently.'};
const hash = value => createHash('sha256').update(value).digest('hex');
const sorted = value => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])])) : value;
function independent(project,row) {
  const {sha256,...body} = row;
  return hash(JSON.stringify(sorted({schema:NOTEBOOK_SCHEMA,projectId:project.id,body})));
}
async function commit(project,fields=draft,entry=null) {
  const change = await prepareNotebookEntry(project,fields,{entry,head:project.researchNotebook?.head ?? null});
  change.apply(project);
  return change.record;
}

async function fixture() {
  const p = newProject('Private project');
  p.protocols.push({id:'p1',version:2,title:'Protocol '+text,question:'Which approach?'});
  p.runs.push(await createRun('measure',{rows:text},{total:4,hidden:text}),
    await createRun('review',{private:text},{summary:'Withheld'},{fingerprintOnly:true,resultData:{raw:text}}));
  return {p,fields:{...draft,protocolId:'p1',runIds:p.runs.map(r=>r.id),
    data:{label:'Analysis input',sha256:hash('data')},figure:{label:'Private figure',sha256:hash('plot')}}};
}

test('dated, interleaved amendments retain both chains and the original local text',async()=>{
  const p = newProject();
  assert.equal((await verifyNotebook(p)).head,null);
  const initial = await commit(p);
  const next = await commit(p,{...draft,title:'Separate experiment'});
  const updated = await commit(p,{...draft,reason:'More detail',observations:'Additional controls.'},initial.entry);
  const book = await verifyNotebook(p);
  assert.deepEqual(book.records.map(r=>[r.sequence,r.entry,r.revision]),[[1,1,1],[2,2,1],[3,1,2]]);
  assert.equal(book.head,updated.sha256);
  assert.equal(updated.previous,next.sha256);
  assert.equal(updated.priorRevision,initial.sha256);
  assert.equal(book.records[0].note.observations,draft.observations);
  assert.ok(updated.savedAt >= next.savedAt);
  for (const r of book.records) assert.equal(r.sha256,independent(p,r));
  assert.deepEqual(notebookChanges(initial,updated),['Observations']);
  assert.throws(()=>{ initial.note.title = 'overwritten'; },TypeError);
  assert.throws(()=>{ book.records.splice(0,1); },TypeError);
  await assert.rejects(commit(p,{...draft,observations:'No reason'},initial.entry),/Explain/);
  await assert.rejects(commit(p,{...draft,reason:'No change',observations:'Additional controls.'},1),/Change the entry/);
  await assert.rejects(commit(p,{...draft,reason:'Wrong target'},42),/existing entry/);
});

test('storage edits, reorder, broken history, project transplant and unknown backup content stop verification',async()=>{
  const p = newProject();
  await commit(p);
  await commit(p,{...draft,reason:'Correction',date:'2026-02-13'},1);
  for (const change of [
    x=>{x.records[0].note.title='Edited';}, x=>x.records.pop(), x=>x.records.reverse(),
    x=>{x.records[1].priorRevision=null;}, x=>{x.records[1].savedAt='not a date';},
    x=>{x.records[0].links.runs.push({});}, x=>{x.records[0].unexpected=true;},
    x=>{x.head='f'.repeat(64);}, x=>{x.projectId='different';}, x=>{x.records[0].revision=9;},
  ]) {
    const altered = structuredClone(p);
    change(altered.researchNotebook);
    await assert.rejects(verifyNotebook(altered));
    await assert.rejects(commit(altered));
  }
  for (const invalid of [null,{},[],undefined]) await assert.rejects(verifyNotebook({...p,researchNotebook:invalid}));
  await assert.rejects(verifyNotebook({...p,id:'other-project'}));
  const forged = structuredClone(p);
  const r = forged.researchNotebook.records[1];
  r.priorRevision = 'a'.repeat(64);
  forged.researchNotebook.head = r.sha256 = independent(forged,r);
  await assert.rejects(verifyNotebook(forged));
  assert.throws(()=>notebookMarkdown(r),/verified/);
});

test('reference snapshots identify changed, missing, duplicate and mismatched records without copying content',async()=>{
  const {p,fields} = await fixture();
  const initial = await commit(p,fields);
  const {runs,protocol} = initial.links;
  await assert.rejects(notebookLinks({...p,id:'other-project'},initial),/another project/);
  assert.equal(protocol.sha256,hash(JSON.stringify(p.protocols[0])));
  for (const r of runs) assert.equal(r.sha256,hash(JSON.stringify(p.runs.find(v=>v.id===r.id))));
  assert.equal(runs.filter(r=>r.inputOmitted).length,1);
  assert.ok(!JSON.stringify(initial).includes(text));
  const state = async()=>Object.fromEntries((await notebookLinks(p,initial)).map(x=>[x.ref.id,x.status]));
  assert.deepEqual(Object.values(await state()),['matched','matched','matched']);
  p.protocols[0].question = 'Same version but changed content';
  p.runs[0].result.total = 5;
  p.runs[1].methodVersion = 'different';
  const status = await state();
  assert.equal(status.p1,'changed');
  assert.equal(status[p.runs[0].id],'invalid');
  assert.equal(status[p.runs[1].id],'changed');
  await assert.rejects(commit(p,fields),/inconsistent/);
  p.runs[0].result.total = 4;
  p.runs[0].input.rows = 'tampered';
  await assert.rejects(commit(p,fields),/inconsistent/);
  p.runs[0].input = {omitted:'Raw data retained in memory only.',extra:'fake omission'};
  await assert.rejects(commit(p,fields),/inconsistent/);
  p.runs.splice(0);
  p.protocols.push({...p.protocols[0]});
  assert.deepEqual(Object.values(await state()),['ambiguous','missing','missing']);
  assert.equal(notebookChoices(p).protocols.length,0);
  p.protocols.splice(0);
  assert.equal((await state()).p1,'missing');
  const second = await commit(p,{...draft,reason:'Remove unavailable references'},1);
  assert.deepEqual(notebookChanges(initial,second),['Protocol','Analysis runs','Data','Figure']);
  assert.equal((await verifyNotebook(p)).records[0].links.runs.length,2);
});

test('a reference-only update binds the newer protocol without retargeting the old version',async()=>{
  const {p,fields} = await fixture();
  const a = await commit(p,fields);
  p.protocols[0].version++;
  const b = await commit(p,{...fields,reason:'Review the revised outcome definition.'},1);
  assert.deepEqual(notebookChanges(a,b),['Protocol']);
  assert.equal((await notebookLinks(p,a))[0].status,'changed');
  assert.equal((await notebookLinks(p,b))[0].status,'matched');
  assert.equal(a.links.protocol.version,2);
  assert.equal(b.links.protocol.version,3);
});

test('invalid dates, malformed references and oversized or unsupported inputs fail closed',async()=>{
  const {p,fields} = await fixture();
  for (const changes of [{date:'2025-02-29'},{date:'2026-13-23'},{title:' '},{title:'a\nb'},
    {observations:'a'.repeat(6001)},{observations:'\u202ehidden'},{question:'\0bad'},
    {reason:'Correction to nothing'},{protocolId:'missing'},{runIds:['unknown']},
    {runIds:[...fields.runIds,...fields.runIds]},{runIds:Array(9).fill('a')},
    {data:{label:'No digest'}},{figure:{sha256:'a'.repeat(64)}},{data:{label:'x',sha256:'xx'}}]) {
    await assert.rejects(commit(p,{...fields,...changes}));
  }
  assert.equal(p.researchNotebook,undefined);
  p.runs.push({id:'legacy',tool:'raw'});
  assert.equal(notebookChoices(p).runs.length,2);
  await assert.rejects(commit(p,{...draft,runIds:['legacy']}));
  p.protocols[0].question = 'x'.repeat(1024*1024);
  await assert.rejects(commit(p,fields),/1 MiB/);
});

test('prepared entries cannot replace newer edits, stale linked records or a different project',async()=>{
  const {p,fields} = await fixture();
  const delayed = await prepareNotebookEntry(p,fields,{head:null});
  assert.throws(()=>delayed.apply({...p,id:'different'}),/changed/);
  p.runs[0].tool = 'edited';
  assert.throws(()=>delayed.apply(p),/changed/);
  p.runs[0].tool = 'measure';
  await commit(p,draft);
  assert.throws(()=>delayed.apply(p),/changed/);
  await assert.rejects(prepareNotebookEntry(p,draft,{head:null}),/changed/);
  assert.equal(p.researchNotebook.records.length,1);
});

test('signed-off fields only, inert Markdown and no automatic export of project identifiers or prior text',async()=>{
  const {p,fields} = await fixture();
  await commit(p,{...fields,title:'Previous private heading'});
  const observations = 'Observation 2\n# Fake heading\n![image](https://leak.test/pixel)\n<script>alert(1)</script>\n~~~';
  const record = await commit(p,{...fields,observations,reason:'Updated controls.'},1);
  const minimal = notebookMarkdown(record);
  const selected = notebookMarkdown(record,['observations']);
  for (const value of [draft.date,draft.title,observations,p.id,p.runs[0].id,text,fields.data.sha256])
    assert.ok(!minimal.includes(value));
  assert.ok(selected.includes('Observation 2'));
  for (const value of ['# Fake','![','<script','https:','~~~','Previous private',draft.title,'Updated controls'])
    assert.ok(!selected.includes(value));
  const complete = notebookMarkdown(record,Object.keys(EXPORT_FIELDS));
  assert.ok(complete.includes('## Recorded SHA-256 fingerprints'));
  assert.ok(complete.includes(fields.data.sha256));
  for (const value of [p.name,p.id,text,p.runs[0].id,p.runs[0].inputSha256,fields.data.label,fields.figure.label])
    assert.ok(!complete.includes(value));
  assert.throws(()=>notebookMarkdown(record,['__proto__']));
  for (const item of ['MRN 123','patient-234','person@example.org','file /home/name/data',
    'bearer token','1 2 3 4 5 6 7','ab'.repeat(32),'pass\u200bword']) {
    const flagged = await commit(p,{...draft,observations:item});
    assert.throws(()=>notebookMarkdown(flagged,['observations']),/Deselect/);
    assert.ok(notebookMarkdown(flagged,['question']).includes(draft.question));
  }
});

test('data and figure attachments store only an alias and independently reproducible SHA-256',async()=>{
  const bytes = new Uint8Array([0,13,10,24,255]);
  const digest = await hashNotebookFile(new Blob([bytes]));
  assert.equal(digest,hash(bytes));
  await assert.rejects(hashNotebookFile(new Blob([])));
  class Oversized extends Blob {
    get size() { return MAX_FILE_BYTES+1; }
    async arrayBuffer() { throw Error('read'); }
  }
  await assert.rejects(hashNotebookFile(new Oversized()),/8 MiB/);
  const note = await commit(newProject(),{...draft,data:{label:'Data',sha256:digest.toUpperCase(),name:text,bytes}});
  assert.deepEqual(note.links.data,{label:'Data',sha256:digest});
});

test('whole local backups restore linked history while manual sync and public review bundles omit it',async()=>{
  const store = createWorkspaceStore(), p = store.project;
  p.protocols.push({id:'p1',version:1,title:'Methods',question:'What is the required sample size?'});
  p.runs.push(await createRun('power-sample-size',
    {design:'two-sample',power:.8,alpha:.05,attrition:.15,d:.5,ratio:1},
    tTestSampleSize(.5,.8,.05,{design:'two-sample',ratio:1,attrition:.15}),{methodVersion:'sample-size-power-v1'}));
  const spec = {protocol:0,doi:'10.1234/example',runs:[0],record:{limitations:'Planning only',failures:'None',
    edits:'None',exclusions:'None',instructions:'Review the assumptions'}};
  const before = await projectFingerprint(p), bundle = serializeBundle(await makeProjectBundle(p,spec));
  await commit(p,{...draft,observations:text,protocolId:'p1',runIds:[p.runs[0].id]});
  const portable = projectForSync(p);
  assert.equal(await projectFingerprint(p),before);
  assert.ok(!Object.hasOwn(portable,'researchNotebook') && !JSON.stringify(portable).includes(text));
  assert.equal(serializeBundle(await makeProjectBundle(p,spec)),bundle);
  const backup = normalize(JSON.parse(store.exportJSON())).projects[0];
  assert.deepEqual(await verifyNotebook(backup),p.researchNotebook);
  assert.equal(backup.researchNotebook.records[0].note.observations,text);
});
