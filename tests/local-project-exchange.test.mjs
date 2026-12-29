import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceStore, newProject} from '../web/app/js/store.mjs';
import {createSyncClient} from '../web/app/js/sync.mjs';
import {projectFingerprint, projectForSync} from '../web/app/js/sync-project.mjs';
import {createRun} from '../web/app/js/provenance.mjs';
import {inspectHistory, planRevision} from '../web/lib/protocol-history.mjs';
import {prepareNotebookEntry, verifyNotebook, notebookLinks} from '../web/lib/research-notebook.mjs';
import {previewReferences, importReferences, exportReferences} from '../web/lib/reference-exchange.mjs';
import {readMonitoring, refreshMonitoring} from '../web/lib/search-monitor.mjs';

const draftId='generated-study';
const excluded=['protocolHistory','referenceImports','researchNotebook','searchMonitoring'];
const privateMarker='LOCAL_ONLY_';

function temporaryStorage(t) {
  const rows=new Map();
  const globals={
    indexedDB:undefined,
    localStorage:{getItem:key=>rows.get(key)??null, setItem:(key,value)=>rows.set(key,value)},
    navigator:{locks:{request:async (_name,write)=>write()}}
  };
  for (const [key,value] of Object.entries(globals)) {
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{
      if (previous) Object.defineProperty(globalThis,key,previous);
      else delete globalThis[key];
    });
  }
}

// Keep the real sync client and the same projection the server applies to a PUT.
// Use a generated response in memory for every request, with no server or network.
function exchange(workspace) {
  const writes=[];
  const client=createSyncClient({
    workspace,baseURL:'https://example.invalid/api/sync/',
    fetchImpl:async (url,options)=>{
      const id=url.pathname.split('/').at(-1);
      if (options.method==='PUT') {
        const {project,baseRevision}=JSON.parse(options.body);
        assert.equal(baseRevision,writes.length);
        assert.deepEqual(projectForSync(project),project);
        writes.push({id,project,revision:baseRevision+1});
        return Response.json({id,revision:writes.length});
      }
      assert.equal(options.method,'GET');
      assert.equal(id,writes.at(-1).id);
      return Response.json(writes.at(-1));
    }
  });
  client.state.user={id:'generated-user'};
  return {client,writes};
}

async function revision(project,request) {
  const view=await inspectHistory(project,draftId);
  const action=await planRevision(view,request);
  action.apply(project);
}

async function populate(p) {
  const input=new TextEncoder().encode(JSON.stringify([{
    id:'DISCARD_MANAGER_KEY',type:'article-journal',DOI:'10.5555/example',title:'Generated reference',
    issued:{'date-parts':[[2024,2,29]]},author:[{family:'Ng',given:'E.'}],note:'DISCARD_NOTE'
  }]));
  importReferences(p,await previewReferences(input,p),[1]);
  const {key,title,url,doi}=p.papers[0];
  p.screening[key]={decision:'include'};
  const run=await createRun('sample-method',{input:'LOCAL_ONLY_INPUT'},{value:'LOCAL_ONLY_OUTPUT'});
  p.runs.push(run);
  const links={evidence:[{title,url,doi}],linkedRuns:[run.id]};
  await revision(p,{fields:{title:'LOCAL_ONLY_OLD_TITLE',template:'review',selection:'LOCAL_ONLY_CRITERIA'},
    reason:'LOCAL_ONLY_REASON',...links});
  await revision(p,{fields:{title:'Current design',template:'observational',bias:'Current bias check'},
    reason:'LOCAL_ONLY_LATEST_NOTE',...links});
  const entry=await prepareNotebookEntry(p,{title:'Generated experiment',date:'2026-01-03',
    observations:'LOCAL_ONLY_OBSERVATIONS',protocolId:draftId,runIds:[run.id]},{head:null});
  entry.apply(p);
  p.searches=[{id:'generated-search',query:'public search',sources:['pubmed'],
    opts:{since:'',sort:'date',openOnly:false}}];
  const clients={pubmed:async()=>({total:1,next:null,records:[{key:'MED:123',title:'LOCAL_ONLY_MONITOR'}]})};
  p.searchMonitoring=(await refreshMonitoring(p,p.searches[0].id,clients)).state;
}

test('whole workspace restore preserves local links while publication and download preserve only shared content',async t=>{
  temporaryStorage(t);
  const source=createWorkspaceStore();
  await populate(source.project);
  const other=newProject('LOCAL_ONLY_OTHER_PROJECT');
  source.state.projects.push(other);
  const backup=source.exportJSON();
  assert.doesNotMatch(backup,/DISCARD_/);
  for (const name of ['OLD_TITLE','CRITERIA','REASON','LATEST_NOTE','INPUT','OUTPUT','MONITOR','OBSERVATIONS'])
    assert.ok(backup.includes(privateMarker+name),name);

  const restored=createWorkspaceStore();
  assert.equal((await restored.load()).recovery,false);
  assert.equal(await restored.restore(JSON.parse(backup)),true);
  const workspace=createWorkspaceStore();
  assert.equal((await workspace.load()).recovery,false);
  const local=workspace.project;
  assert.deepEqual(local,source.project);
  const localHistory=await inspectHistory(local,draftId);
  assert.deepEqual(localHistory.rows.map(row=>row.body.protocol.version),[1,2]);
  const book=await verifyNotebook(local);
  assert.deepEqual((await notebookLinks(local,book.records[0])).map(x=>x.status),['matched','matched']);
  assert.equal(readMonitoring(local).watches[0].sources[0].complete.records[0].title,'LOCAL_ONLY_MONITOR');
  const fingerprint=local.referenceImports[0].fileSha256;
  const {client,writes}=exchange(workspace);
  const published=await client.publish(local);
  const remote=writes[0].project;
  for (const name of [...excluded,'runs','settings','sync']) assert.ok(!Object.hasOwn(remote,name),name);
  const wire=JSON.stringify(remote);
  for (const marker of [privateMarker,'DISCARD_',fingerprint,book.head,localHistory.rows[0].sha256,
    local.runs[0].inputSha256,local.runs[0].resultSha256])
    assert.equal(wire.includes(marker),false,marker);
  assert.deepEqual(remote.searches,local.searches);
  assert.deepEqual(remote.screening,local.screening);
  assert.deepEqual(remote.protocols,local.protocols);
  assert.deepEqual(exportReferences(remote.papers),exportReferences(local.papers));

  const copy=await client.downloadCopy(published.id);
  assert.notEqual(copy.id,local.id);
  assert.equal(workspace.state.projects.length,3);
  assert.deepEqual(copy.runs,[]);
  for (const name of excluded) assert.ok(!Object.hasOwn(copy,name),name);
  assert.deepEqual(copy.protocols[0].linkedRuns,[local.runs[0].id]);
  const baseline=await inspectHistory(copy,draftId);
  assert.equal(baseline.rows.length,1);
  assert.equal(baseline.rows[0].body.action,'baseline');
  assert.equal(baseline.rows[0].body.at,null);
  assert.equal(baseline.rows[0].body.protocolSha256,localHistory.rows[1].body.protocolSha256);
  assert.equal(await client.status(copy),'Synced · revision 1');
  const {linkedRuns,evidence}=copy.protocols[0];
  await revision(copy,{fields:{template:'generic',title:'New copy only'},reason:'LOCAL_ONLY_COPY',linkedRuns,evidence});
  await revision(copy,{restoredFrom:2,reason:'LOCAL_ONLY_RESTORE'});
  assert.deepEqual((await inspectHistory(copy,draftId)).rows.map(row=>row.body.protocol.version),[2,3,4]);
  assert.equal(await client.status(copy),'Local changes to publish');
  await client.publish(copy);
  assert.deepEqual(writes[1].project.protocols[0].linkedRuns,[local.runs[0].id]);
  assert.equal(writes[1].project.protocols[0].version,4);
  assert.doesNotMatch(JSON.stringify(writes[1]),/LOCAL_ONLY_|New copy only/);
  assert.equal(local.protocols[0].version,2);
  assert.deepEqual((await inspectHistory(local,draftId)).rows,localHistory.rows);
  assert.deepEqual(workspace.state.projects[1],other);
});

test('restoring earlier text as a new revision never silently revalidates an old notebook link',async()=>{
  const p=newProject();
  await populate(p);
  const entry=(await verifyNotebook(p)).records[0];
  await revision(p,{fields:{template:'generic',title:'Temporary change'}});
  await revision(p,{restoredFrom:2});
  const history=await inspectHistory(p,draftId);
  assert.equal(history.rows[1].body.protocol.title,history.rows[3].body.protocol.title);
  assert.notEqual(history.rows[1].body.protocolSha256,history.rows[3].body.protocolSha256);
  assert.deepEqual((await notebookLinks(p,entry)).map(x=>x.status),['changed','matched']);
});

test('a first or separate publication sends exactly what was selected before awaiting local persistence',async()=>{
  for (const options of [{},{asNew:true},{teamId:'generated-team'}]) {
    const project=newProject();
    await revision(project,{fields:{title:'At click',template:'generic'}});
    if (options.asNew || options.teamId) project.sync={
      origin:'https://example.invalid',userId:'generated-user',id:'previous-project',revision:5
    };
    let resume;
    const gate=new Promise(resolve=>{resume=()=>resolve(true);});
    const {client,writes}=exchange({save:()=>gate});
    const pending=client.publish(project,options);
    // The first save reserves an identity. Edits are still possible during this asynchronous step.
    project.notes='LOCAL_ONLY_LATE_EDIT';
    await revision(project,{fields:{title:'Later edit',template:'generic'}});
    assert.equal(writes.length,0);
    resume();
    await pending;
    assert.equal(writes[0].project.notes,'');
    assert.equal(writes[0].project.protocols[0].title,'At click');
    assert.equal(project.protocols[0].version,2);
    assert.equal(await client.status(project),'Local changes to publish');
  }
});

test('legacy template residue and a transient run field never publish or change sync status',async()=>{
  const p=newProject();
  const draft={id:draftId,title:'Published revision',version:7,template:'observational',
    question:'Current question',bias:'Active bias check',linkedRuns:['unavailable-run'],
    evidence:[{title:'Current source',url:'https://example.org/paper'}],
    createdAt:p.createdAt,updatedAt:p.updatedAt};
  p.protocols.push(draft);
  const expected=structuredClone(draft), before=await projectFingerprint(p);
  draft.evidence[0].note='LOCAL_ONLY_CITATION_NOTE';
  Object.assign(draft,{selection:'LOCAL_ONLY_REVIEW_SELECTION',rob:'LOCAL_ONLY_REVIEW_RISK',
    randomization:'LOCAL_ONLY_RANDOMIZATION',run:'LOCAL_ONLY_TRANSIENT_FORM_VALUE'});
  const {client,writes}=exchange({save:async()=>true});
  await client.publish(p);
  assert.deepEqual(writes[0].project.protocols,[expected]);
  assert.equal(await projectFingerprint(p),before);
  assert.equal(draft.selection,'LOCAL_ONLY_REVIEW_SELECTION');
  draft.rob='LOCAL_ONLY_REVISED';
  assert.equal(await client.status(p),'Synced · revision 1');
  for (const mutation of [{version:'3'},{bias:{observation:'LOCAL_ONLY_DETAIL'}},
    {template:'unknown'},{linkedRuns:[{input:'LOCAL_ONLY_RECORD'}]}]) {
    const malformed={...p,protocols:[{...draft,...mutation}]};
    assert.throws(()=>projectForSync(malformed),/protocol/i);
  }
  draft.bias='Changed current text';
  assert.equal(await client.status(p),'Local changes to publish');
});
