import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {newProject} from '../web/app/js/store.mjs';
import {createSyncClient} from '../web/app/js/sync.mjs';
import {projectForSync,projectFingerprint,SYNC_SCHEMA} from '../web/app/js/sync-project.mjs';
import {publicationHash,publicationStatus} from '../web/app/js/publications.mjs';
import {fingerprint} from '../server/replay-methods.mjs';

const team=randomUUID(), reviewer=randomUUID(), user=randomUUID(), id='study_a', releaseId=randomUUID();
const origin='https://local.invalid';
const stamp='2026-12-29T07:24:00.000Z';
const packet=(project,overrides={})=>({id:releaseId,teamId:team,projectId:id,revision:3,
  projectHash:fingerprint(project),publishedAt:stamp,publisher:'Team owner',reviewer:'Editor',
  mine:false,assignedToMe:true,current:true,retired:false,canDecide:true,canRemove:false,decision:null,...overrides});

function setup(handler) {
  const project=newProject('Tracking hand movement');
  project.updatedAt=stamp;
  project.notes='Approved study wording.';
  project.runs=[{id:'never-sent'}];
  project.sync={origin,userId:user,id,teamId:team,revision:2,fingerprint:null};
  const workspace={state:{projects:[project]},save:async()=>true,
    update:async fn=>{fn(project,workspace.state);return true;}};
  const calls=[];
  const client=createSyncClient({workspace,baseURL:origin+'/api/sync/',fetchImpl:async (url,options)=>{
    const call={path:url.pathname+url.search,method:options.method,csrf:options.headers['X-CSRF-Token'],
      data:options.body && JSON.parse(options.body)};
    calls.push(call);
    const body=await handler?.(call,projectForSync(project));
    if (body instanceof Response) return body;
    return Response.json(body??{});
  }});
  Object.assign(client.state,{user:{id:user},available:true,publications:true,csrf:'session'});
  return {project,workspace,calls,client};
}
const response=call=>({id,teamId:team,revision:3,projectHash:fingerprint(call.data.project),releaseId});

test('Full publication identity includes modification time and follows server canonical order',async()=>{
  const {project}=setup();
  project.screening={'10':{choice:'one'},'2':{choice:'two'}};
  const orig=projectForSync(project);
  const edited={...orig,updatedAt:'2026-12-30T07:24:00.000Z'};
  assert.equal(await publicationHash(orig),fingerprint(orig));
  assert.notEqual(await publicationHash(edited),await publicationHash(orig));
  assert.equal(await projectFingerprint(edited),await projectFingerprint(orig));
  await assert.rejects(publicationHash({...orig,raw:'local'}));
});

test('A preview transmits nothing, then the exact projection is sent once to a scoped endpoint',async()=>{
  const {client,project,calls}=setup(response);
  const p=await client.previewPublication(project,team,reviewer);
  assert.deepEqual(calls,[]);
  assert.equal(p.projectHash,fingerprint(projectForSync(project)));
  const result=await client.publishReview(p);
  assert.equal(result.releaseId,releaseId);
  assert.equal(project.sync.revision,3);
  assert.equal(await client.status(project),'Synced · revision 3');
  assert.deepEqual(calls,[{path:'/api/sync/publications/'+team+'/'+id+'/publish',method:'POST',csrf:'session',
    data:{baseRevision:2,project:p.project,reviewerId:reviewer}}]);
  assert.doesNotMatch(JSON.stringify(calls),/never-sent|fingerprint|userId/);
  await assert.rejects(client.publishReview(p));
  assert.equal(calls.length,1);
});

test('Stale or edited previews, even an identical restored project with the same ID, never publish',async()=>{
  for (const change of [
    ({project})=>project.notes='new text',
    ({project})=>project.sync.revision++,
    ({client})=>client.state.user={id:user},
    ({workspace,project})=>workspace.state.projects=[structuredClone(project)],
    ({workspace,project})=>workspace.state.projects.push(structuredClone(project)),
    (_ctx,draft)=>draft.project.name='tampered preview',
  ]) {
    const context=setup(response);
    const draft=await context.client.previewPublication(context.project,team,reviewer);
    change(context,draft);
    await assert.rejects(context.client.publishReview(draft));
    assert.equal(context.calls.length,0);
  }
});

test('A rejected server or inconsistent publication receipt cannot trigger a fallback PUT',async()=>{
  for (const handler of [
    ()=>Response.json({error:'Missing endpoint'},{status:404}),
    call=>({...response(call),teamId:randomUUID()}),
    call=>({...response(call),projectHash:'a'.repeat(64)}),
    call=>({...response(call),revision:7})
  ]) {
    const {project,calls,client}=setup(handler);
    const preview=await client.previewPublication(project,team,reviewer);
    await assert.rejects(client.publishReview(preview));
    assert.equal(project.sync.revision,2);
    assert.deepEqual(calls.map(c=>c.method),['POST']);
  }
});

test('Ordinary team reads and deletes include explicit scope and reject the wrong team copy',async()=>{
  const {calls,client,workspace}=setup((_,project)=>({teamId:randomUUID(),id,project,revision:2}));
  await assert.rejects(client.downloadCopy(id,team),/team copy differs/);
  assert.equal(workspace.state.projects.length,1);
  await client.remove(id,2,team);
  assert.equal(calls[0].path,'/api/sync/projects/'+id+'?teamId='+team);
  assert.deepEqual(calls[1].data,{baseRevision:2,teamId:team});
});

test('In-flight local editing stays dirty and replacement projects do not inherit a response',async()=>{
  for (const replace of [false,true]) {
    let context;
    context=setup(call=>{
      if (replace) context.workspace.state.projects=[structuredClone(context.project)];
      else context.project.notes='Later local changes';
      return response(call);
    });
    const {client,project}=context;
    const draft=await client.previewPublication(project,team,reviewer);
    await client.publishReview(draft);
    if (replace) assert.equal(context.workspace.state.projects[0].sync.revision,2);
    else assert.equal(await client.status(project),'Local changes to publish');
  }
});

test('Capability, subject and assigned reviewer are checked before requesting a publication',async()=>{
  const {calls,client,project}=setup();
  await assert.rejects(client.previewPublication(project,team,user));
  await assert.rejects(client.previewPublication(project,randomUUID(),reviewer));
  await assert.rejects(client.listPublications(team,'..'));
  client.state.publications=false;
  await assert.rejects(client.previewPublication(project,team,reviewer));
  await assert.rejects(client.listPublications(team,id));
  assert.equal(calls.length,0);
  const hidden=setup(call=>call.path.endsWith('/status')?{enabled:true,schema:SYNC_SCHEMA}:{user:{id:user}});
  await hidden.client.connect();
  assert.equal(hidden.client.state.publications,false);
});

test('Reviews are bound to one opened copy and send only a decision, revision and fingerprint',async()=>{
  const {client,calls}=setup((call,project)=>call.method==='GET'?{release:packet(project),project}:
    {release:packet(project,{canDecide:false,decision:{verdict:call.data.verdict,at:stamp}})});
  const view=await client.openPublication(team,id,releaseId);
  await assert.rejects(client.decidePublication({...view},'accepted'));
  await assert.rejects(client.decidePublication(view,'approve'));
  await assert.rejects(client.removePublication(view));
  const ack=await client.decidePublication(view,'changes-requested');
  assert.equal(publicationStatus(ack),'Changes requested');
  await assert.rejects(client.decidePublication(view,'accepted'));
  assert.deepEqual(calls[1],{method:'POST',path:'/api/sync/publications/'+team+'/'+id+'/'+releaseId+'/decide',
    csrf:'session',data:{revision:3,projectHash:fingerprint(view.project),verdict:'changes-requested'}});
  assert.equal(calls.length,2);
});

test('Mismatches, tampered snapshots and revoked authority cannot produce an actionable review',async()=>{
  for (const change of [{current:false},{retired:true},{assignedToMe:false},{mine:true},{teamId:randomUUID()},
    {id:randomUUID()},{revision:0},{projectHash:'0'.repeat(64)},{decision:{verdict:'accepted',at:stamp}}]) {
    const {client}=setup((c,p)=>({release:packet(p,change),project:p}));
    await assert.rejects(client.openPublication(team,id,releaseId));
  }
  const {client,calls}=setup((c,p)=>({release:packet(p),project:p}));
  const view=await client.openPublication(team,id,releaseId);
  view.project.notes='changed';
  await assert.rejects(client.decidePublication(view,'accepted'));
  assert.equal(calls.length,1);
});

test('Historical or retired decisions never count as current, and authors cannot decide',async()=>{
  const decision={verdict:'accepted',at:stamp};
  for (const patch of [{current:false},{retired:true}]) {
    const {client}=setup((c,p)=>({release:packet(p,{decision,canDecide:false,...patch}),project:p}));
    const view=await client.openPublication(team,id,releaseId);
    assert.notEqual(publicationStatus(view.release),'Accepted');
    await assert.rejects(client.decidePublication(view,'accepted'));
  }
  const {client,calls}=setup((c,p)=>c.method==='GET'?{project:p,
    release:packet(p,{mine:true,assignedToMe:false,canDecide:false,canRemove:true})}:{removed:true});
  const own=await client.openPublication(team,id,releaseId);
  await assert.rejects(client.decidePublication(own,'accepted'));
  await client.removePublication(own);
  assert.deepEqual(calls[1].data,{revision:3,projectHash:own.release.projectHash});
});

test('A list cannot assign duplicate revision identities or a false current hash',async()=>{
  for (const kind of ['duplicate','hash','ok']) {
    const {client}=setup((c,p)=>({project:{id,teamId:team,name:p.name,revision:3,
      hash:kind==='hash'?'a'.repeat(64):fingerprint(p)},canPublish:true,
      releases:kind==='duplicate'?[packet(p),packet(p,{id:randomUUID()})]:[packet(p)]}));
    if (kind==='ok') assert.equal((await client.listPublications(team,id)).releases.length,1);
    else await assert.rejects(client.listPublications(team,id));
  }
});
