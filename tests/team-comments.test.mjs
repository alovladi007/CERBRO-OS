import test from 'node:test';
import assert from 'node:assert/strict';
import { commentPanel, wireComments } from '../web/app/js/views/team-comments.mjs';

const projects = [
  {id:'p',teamId:'a',name:'Alpha project',revision:4},
  {id:'other',teamId:'b',name:'Other project',revision:1},
  {id:'local',name:'Personal draft',revision:3},
];
const post = (id,fields={})=>({
  id:String(id),parentId:null,revision:5,current:true,author:'Team member',mine:true,
  createdAt:'2026-01-02T04:00:00.000Z',text:'First observation',protocol:null,resolvedAt:null,
  canResolve:true,canReply:true,canDelete:true,...fields,
});
const page = (comments,fields={})=>({
  project:{name:'Alpha project',revision:5,hash:'a'.repeat(64)},canWrite:true,
  targets:[{title:'Trial protocol',version:1,index:6}],comments,...fields,
});

// Minimal host for read controls and generated markup. The browser fixture exercises the real forms.
function mount(role) {
  const teams=[{id:'a',role,name:'<img src=x>'},{id:'b',role:'owner',name:'Second team'}];
  const controls={};
  for (const name of ['team','project','refresh','hide','message','body']) {
    controls[name]={value:'0',selectedOptions:[{}],innerHTML:'',setAttribute(){},removeAttribute(){},focus(){},
      replaceChildren(){ this.innerHTML=''; },querySelector(){return null;},querySelectorAll(){return [];}};
  }
  const panel={isConnected:true,querySelector:key=>controls[key.slice('#comment-'.length)]};
  const screen={querySelector:key=>key==='#comment-panel'?panel:null};
  const reads=[];
  const client={comments(team,id){ reads.push([team,id]); return client.reply; }};
  wireComments(screen,teams,projects,client);
  return {teams,panel,reads,client,...controls};
}

test('no eager read, project isolation and delayed team results cannot reopen a hidden discussion',async()=>{
  const view=mount('owner');
  const html=commentPanel(view.teams,projects);
  assert.match(html,/&lt;img src=x&gt;/);
  assert.match(html,/Alpha project/);
  assert.doesNotMatch(html,/Personal draft|Other project|<img/);
  assert.equal(commentPanel([],projects),'');
  assert.deepEqual(view.reads,[]);
  let resume;
  view.client.reply=new Promise(resolve=>{resume=resolve;});
  const waiting=view.refresh.onclick();
  view.team.value='1';
  view.team.onchange();
  assert.match(view.project.innerHTML,/Other project/);
  assert.doesNotMatch(view.project.innerHTML,/Alpha project|Personal draft/);
  resume(page([post(1)]));
  await waiting;
  assert.equal(view.body.innerHTML,'');
  assert.deepEqual(view.reads,[['a','p']]);
  view.client.reply=page([]);
  await view.refresh.onclick();
  assert.deepEqual(view.reads[1],['b','other']);
  assert.match(view.body.innerHTML,/No comments on this revision/);
  view.hide.onclick();
  assert.equal(view.body.innerHTML,'');
});

test('viewer or read-only response never enables posting, even with contradictory per-post permissions',async()=>{
  for (const [role,canWrite] of [['viewer',true],['editor',false],['owner',false],['unknown',true]]) {
    const view=mount(role);
    view.client.reply=page([post(1,{author:'<svg onload=bad>',text:'<img src=x>',
      protocol:{title:'<a href=x>',version:1}})],{canWrite});
    await view.refresh.onclick();
    assert.match(view.body.innerHTML,/View only/);
    assert.match(view.body.innerHTML,/&lt;img src=x&gt;/);
    assert.doesNotMatch(view.body.innerHTML,/data-comment-action|comment-form|<svg|<img|<a href/);
  }
});

test('older, closed and missing-parent threads have distinct controls and server permissions are binding',async()=>{
  const view=mount('editor');
  view.client.reply=page([post(0,{mine:false}),post(1,{parentId:'0'}),post(2,{parentId:'gone',mine:false}),
    post(3,{current:false,revision:2}),post(4,{resolvedAt:'2026-01-03T00:00:00Z'}),
    post(5,{canResolve:false,canDelete:false,canReply:false})]);
  await view.refresh.onclick();
  const markup=view.body.innerHTML;
  assert.match(markup,/Original comment unavailable/);
  assert.match(markup,/Earlier revisions/);
  const actions=i=>[...markup.matchAll(new RegExp('data-comment-index="'+i+'" data-comment-action="(\\w+)"','g'))].map(v=>v[1]);
  assert.deepEqual(actions(0),['reply']);
  assert.deepEqual(actions(1),['remove']);
  assert.deepEqual(actions(2),[]);
  assert.deepEqual(actions(3),['remove']);
  assert.deepEqual(actions(4),['reopen','remove']);
  assert.deepEqual(actions(5),[]);
  assert.match(markup,/value="6">Trial protocol/);
  assert.match(markup,/maxlength="2000"/);
});

test('full discussions retain moderation but refuse new posts and replies, invalid reads fail closed',async()=>{
  const view=mount('owner');
  const posts=Array.from({length:200},(_,i)=>post(i,{mine:false}));
  view.client.reply=page(posts);
  await view.refresh.onclick();
  assert.match(view.body.innerHTML,/reached 200 posts/);
  assert.match(view.body.innerHTML,/data-comment-action="resolve"/);
  assert.match(view.body.innerHTML,/data-comment-action="remove"/);
  assert.doesNotMatch(view.body.innerHTML,/data-comment-action="reply"|comment-form/);
  for (const invalid of [[...posts,post(200)],[post(0),post(0)],[post(0,{text:'x'.repeat(2001)})],null]) {
    view.client.reply=page(invalid);
    await view.refresh.onclick();
    assert.equal(view.body.innerHTML,'');
    assert.match(view.message.textContent,/Unable to open/);
  }
});
