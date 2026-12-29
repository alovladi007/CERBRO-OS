import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createPublicationClient,publicationHash} from '../web/app/js/publications.mjs';
import {createRun} from '../web/app/js/provenance.mjs';
import {projectForSync} from '../web/app/js/sync-project.mjs';
import {makeProjectBundle,serializeBundle} from '../web/lib/project-bundle.mjs';
import {publicComparison} from '../web/lib/public-comparison.mjs';
import {fieldsFor,TEMPLATES} from '../web/lib/protocol-fields.mjs';
import {protocolOf} from '../web/lib/review-project.mjs';
import {reviewDigest} from '../web/lib/signed-review.mjs';
import {comparePublicationRecord,comparePublicationBundle,MAX_PUBLICATION_BYTES}
  from '../web/lib/publication-handoff.mjs';

const teamId=randomUUID(),id=randomUUID(),projectId='study_local-1';
const publishedAt='2026-12-29T07:24:00.000Z';
const decision={verdict:'accepted',at:'2026-12-29T07:24:01.000Z'};
const protocol={id:'p',title:'Neuro — Québec',template:'review',version:3,question:'¿Cuántas señales?',
  selection:'Two reviewers',analysis:'Report the mean',governance:'',linkedRuns:['does-not-travel']};
const project=projectForSync({name:'Study',updatedAt:publishedAt,papers:[],protocols:[protocol],
  screening:{'2':{n:2},'10':{n:1}},identified:{},notes:'Ω 東京 🧪\n"{}" \\ []',searches:[]});
const utf8=value=>new TextEncoder().encode(value);
const print=value=>JSON.stringify(value,null,2)+'\n';
const wire=(view,patch={},p=view.project)=>utf8(print({release:{...view.release,...patch},project:p}));

async function open(patch={},p=project) {
  const release={teamId,projectId,id,revision:5,projectHash:await publicationHash(p),publishedAt,
    publisher:'Editor',reviewer:'Reviewer',mine:true,assignedToMe:false,canDecide:false,
    canRemove:true,current:true,retired:false,decision,...patch};
  const state={available:true,publications:true,user:{id:randomUUID()}};
  const calls=[];
  const client=createPublicationClient({state,requireUser:()=>state.user,request:async(path,method)=>{
    calls.push([path,method]);
    return {release,project:p};
  }});
  const view=await client.openPublication(teamId,projectId,id);
  return {view,client,calls};
}

test('UTF-8 exports compare across roles without restoring privileges or making requests',async()=>{
  const {view,client,calls}=await open({decision:null,mine:false,canRemove:false});
  const other=wire(view,{assignedToMe:true,canDecide:true,canRemove:true});
  assert.equal(await comparePublicationRecord(view,other),'matched');
  assert.equal(await comparePublicationRecord(view,wire(view)),'matched');
  assert.equal(view.release.canDecide,false);
  await assert.rejects(client.decidePublication(view,'accepted'));
  await assert.rejects(client.removePublication(view));
  assert.deepEqual(calls,[[`publications/${teamId}/${projectId}/${id}`,undefined]]);
});

test('Every revision identity matters even with identical wording and project fingerprint',async()=>{
  const {view}=await open();
  for (const patch of [{teamId:randomUUID()},{projectId:'sameName'},{revision:4},{id:randomUUID()}])
    assert.equal(await comparePublicationRecord(view,wire(view,patch)),'different-release');
  const changed={...project,updatedAt:'2026-12-29T07:20:00.000Z'};
  assert.equal(await comparePublicationRecord(view,wire(view,{projectHash:await publicationHash(changed)},changed)),
    'different-snapshot');
  assert.equal(await comparePublicationRecord(view,wire(view,{publishedAt:'2026-12-29T07:23:00.000Z'})),
    'different-snapshot');
  await assert.rejects(comparePublicationRecord(view,wire(view,{},changed)));
  const copy=structuredClone(view);
  copy.project.notes='Substitution';
  await assert.rejects(comparePublicationRecord(copy,wire(view)));
});

test('Earlier exports, conflicting decisions, actor changes and historical matches stay distinct',async()=>{
  const {view}=await open();
  assert.equal(await comparePublicationRecord(view,wire(view,{decision:null})),'outdated-pending');
  for (const changed of [{...decision,verdict:'changes-requested'},{...decision,at:publishedAt}])
    assert.equal(await comparePublicationRecord(view,wire(view,{decision:changed})),'different-decision');
  for (const changed of [{publisher:'Former member'},{reviewer:'Deleted account'}])
    assert.equal(await comparePublicationRecord(view,wire(view,changed)),'different-labels');
  for (const changes of [{current:false},{retired:true}]) {
    const {view:historic}=await open(changes);
    assert.equal(await comparePublicationRecord(historic,wire(view)),'outdated-state');
    assert.equal(await comparePublicationRecord(historic,wire(historic)),'matched-history');
    assert.equal(await comparePublicationRecord(view,wire(historic)),'different-state');
  }
  const {view:pending}=await open({decision:null});
  assert.equal(await comparePublicationRecord(pending,wire(view)),'different-decision');
});

test('Malformed files, unknown fields, conflicting flags and invalid times fail closed',async()=>{
  const {view}=await open();
  const raw=print(view);
  const duplicate=raw.replace('"revision": 5,','"revision": 6,\n    "revision": 5,');
  for (const bytes of [new Uint8Array(),new Uint8Array(MAX_PUBLICATION_BYTES+1),new Uint8Array([255]),
    utf8(duplicate),utf8(raw+'\n'),utf8('\uFEFF'+raw),utf8('['.repeat(10000)),utf8(raw.trim()),
    utf8(print({...view,extra:true})),wire(view,{projectHash:'0'.repeat(64)}),
    wire(view,{canDecide:true}),wire(view,{assignedToMe:true}),wire(view,{revision:0}),
    wire(view,{decision:{...decision,at:'2025-01-01T00:00:00.000Z'}}),wire(view,{teamId:'x'}),
    wire(view,{decision:{...decision,signature:'copied'}}),wire(view,{decision:{...decision,verdict:'maybe'}}),
    wire(view,{canRemove:'true'}),wire(view,{unknown:true}),wire(view,{revision:1.5})]) {
    await assert.rejects(comparePublicationRecord(view,bytes));
  }
});

async function bundle(draft=protocol,variant='imagery') {
  const m=await publicComparison({study:'routing',variant});
  const run=await createRun('public-comparison',m.input,m.result,{methodVersion:m.methodVersion,resultData:m});
  const body=await makeProjectBundle({protocols:[draft],papers:[],runs:[run]},{
    protocol:0,doi:'10.13026/C28G6P',runs:[0],record:{limitations:'Generated test.',
      failures:'None.',edits:'None.',exclusions:'None.',instructions:'Check the count.'}});
  return {bytes:utf8(serializeBundle(body)),expected:body.sha256,body};
}

test('A real bundle is replayed before comparing one explicit numbered protocol, never linked runs',async()=>{
  for (const template of Object.keys(TEMPLATES)) {
    const values=Object.fromEntries(fieldsFor({template}).map(([key],i)=>[key,i%2?'':'Section '+key]));
    const draft={...values,...protocol,template};
    const {view,calls}=await open({},{...project,protocols:projectForSync({...project,protocols:[
      {...draft,id:'other',question:'A different question?'},draft]}).protocols});
    const {bytes,expected}=await bundle(draft);
    const result=await comparePublicationBundle(view,1,bytes,expected);
    assert.equal(result.status,'matched');
    assert.equal(result.textSha256,await reviewDigest(protocolOf(draft,fieldsFor(draft))));
    assert.equal(result.calculations,1);
    assert.equal((await comparePublicationBundle(view,0,bytes,expected)).status,'different-text');
    assert.doesNotMatch(JSON.stringify(result),/accepted|verdict|reviewer|linkedRuns|Québec|Editor|東京/);
    assert.equal(calls.length,1);
  }
});

test('Version, normalization and missing numbers matter even when bundle export accepts the text',async()=>{
  const {bytes,expected}=await bundle();
  for (const [patch,status] of [[{version:1},'different-version'],[{version:undefined},'unnumbered'],
    [{title:protocol.title.normalize('NFD')},'different-text'],[{template:'generic'},'different-text'],
    [{analysis:protocol.analysis+' '},'different-text'],[{selection:'One reader'},'different-text']]) {
    const {view}=await open({},projectForSync({...project,protocols:[{...protocol,...patch}]}));
    assert.equal((await comparePublicationBundle(view,0,bytes,expected)).status,status);
  }
});

test('Refuse unpinned bytes, changed evidence even if resealed, swapped team data and invalid selections',async()=>{
  const {view}=await open();
  const {bytes,expected}=await bundle();
  for (const pin of ['',null,'f'.repeat(64),expected+'0'])
    await assert.rejects(comparePublicationBundle(view,0,bytes,pin));
  for (const index of [-1,1,0.5,'0',null]) await assert.rejects(comparePublicationBundle(view,index,bytes,expected));
  const body=JSON.parse(new TextDecoder().decode(bytes));
  body.payload.runs[0].result.effect=98765;
  body.sha256=await reviewDigest({schema:body.schema,payload:body.payload});
  await assert.rejects(comparePublicationBundle(view,0,utf8(serializeBundle(body)),body.sha256),/does not reproduce/);
  const copy=structuredClone(view);
  copy.project.protocols[0].title='Altered';
  await assert.rejects(comparePublicationBundle(copy,0,bytes,expected));
  const pending=comparePublicationBundle(view,0,bytes,expected);
  bytes.fill(0);
  assert.equal((await pending).status,'matched');
});
