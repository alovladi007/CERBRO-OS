import { $, $$, esc, confirmDialog } from '../ui.mjs';

const LIMIT = 200, LENGTH = 2000;
const canEdit = team => team?.role === 'owner' || team?.role === 'editor';
const published = (team,projects) => team?.id ? projects.filter(p=>p.teamId===team.id) : [];
const revisionLabel = project => esc(project.name)+' · revision '+esc(project.revision);
const protocolLabel = protocol => esc(protocol.title)+(protocol.version ? ' · v'+esc(protocol.version) : '');
const projectOptions = list => list.length ? list.map((p,i)=>
  '<option value="'+i+'">'+revisionLabel(p)+'</option>').join('') : '<option value="">No published projects</option>';

export function commentPanel(teams,projects) {
  if (!teams.length) return '';
  const list = published(teams[0],projects);
  return '<section class="card sync-section" id="comment-panel" style="overflow-wrap:anywhere" aria-labelledby="comment-heading">'+
    '<h2 id="comment-heading">Team discussion</h2>'+
    '<p>Discuss a published revision with current team members. Comments stay on this server, separate from project downloads and notifications.</p>'+
    '<div class="form-grid"><label class="field" style="grid-template-columns:minmax(0,1fr)">Team<select id="comment-team">'+
    teams.map((t,i)=>'<option value="'+i+'">'+esc(t.name)+'</option>').join('')+
    '</select></label><label class="field" style="grid-template-columns:minmax(0,1fr)">Team project<select id="comment-project"'+
    (list.length?'':' disabled')+'>'+projectOptions(list)+'</select></label></div>'+
    '<div class="actions"><button type="button" class="btn" id="comment-refresh" aria-controls="comment-body" aria-expanded="false"'+
    (list.length?'':' disabled')+'>Open comments</button>'+
    '<button type="button" class="btn small" id="comment-hide" disabled>Hide comments</button></div>'+
    '<p class="muted small" id="comment-message" tabindex="-1" role="status" aria-live="polite"></p>'+
    '<div id="comment-body"></div></section>';
}

function timestamp(date) {
  const time = Date.parse(date);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0,16).replace('T',' ')+' UTC' : 'Time unavailable';
}

function validDiscussion(data) {
  const p = data?.project, posts = data?.comments, options = data?.targets;
  return typeof p?.name === 'string' && Number.isSafeInteger(p.revision) && p.revision > 0 &&
    typeof p.hash === 'string' && p.hash && Array.isArray(options) &&
    options.every(t=>Number.isSafeInteger(t?.index) && t.index>=0 && typeof t.title==='string') &&
    new Set(options.map(t=>t.index)).size === options.length &&
    Array.isArray(posts) && posts.length<=LIMIT && posts.every(c=>typeof c?.id==='string' && c.id &&
      (c.parentId===null || (typeof c.parentId==='string' && c.parentId)) &&
      Number.isSafeInteger(c.revision) && c.revision>0 &&
      typeof c.text==='string' && c.text.length<=LENGTH && typeof c.author==='string') &&
    new Set(posts.map(c=>c.id)).size === posts.length;
}

function groupThreads(posts,revision) {
  // Match only same-revision roots. Deleted parents leave visible, non-replyable threads.
  const groups = new Map();
  posts.forEach((post,i)=>{
    const key = JSON.stringify([post.revision,post.parentId ?? post.id]);
    const current = post.current===true && post.revision===revision;
    if (!groups.has(key)) groups.set(key,{current,revision:post.revision,root:null,replies:[],last:0});
    const group = groups.get(key);
    group.current &&= current;
    group.last = Math.max(group.last,Date.parse(post.createdAt) || 0);
    if (post.parentId===null) group.root=i;
    else group.replies.push(i);
  });
  for (const {replies} of groups.values())
    replies.sort((a,b)=>Date.parse(posts[a].createdAt)-Date.parse(posts[b].createdAt));
  return [...groups.values()].sort((a,b)=>b.revision-a.revision || b.last-a.last);
}

function permission(team,data,i,action) {
  const post = data.comments[i];
  if (!post || !canEdit(team) || data.canWrite!==true) return false;
  const manage = team.role==='owner' || post.mine===true;
  if (action==='remove') return manage && post.canDelete===true;
  if (post.parentId!==null || post.current!==true || post.revision!==data.project.revision) return false;
  if (action==='reply') return !post.resolvedAt && post.canReply===true && data.comments.length<LIMIT;
  return manage && post.canResolve===true && action===(post.resolvedAt?'reopen':'resolve');
}

function threadMarkup(group,team,data) {
  const post = i=>{
    const item = data.comments[i];
    const actions = [['reply','Reply'],['resolve','Close thread'],['reopen','Reopen'],['remove','Delete']]
      .filter(([action])=>permission(team,data,i,action)).map(([action,label])=>
        '<button type="button" class="btn small'+(action==='remove'?' danger':'')+'" data-comment-index="'+i+
          '" data-comment-action="'+action+'">'+label+'</button>').join('');
    return '<article data-comment-kind="'+(item.parentId===null?'root':'reply')+'"'+
      (item.parentId!==null?' style="border-left:2px solid var(--line);padding-left:12px;margin-top:18px"':'')+'>'+
      '<p><strong>'+esc(item.author)+(item.mine===true?' (you)':'')+'</strong> <span class="muted small">'+
      (item.parentId===null?'':'Reply · ')+timestamp(item.createdAt)+'</span></p>'+
      (item.protocol?'<p class="small">Protocol · '+protocolLabel(item.protocol)+'</p>':'')+
      '<p class="review-text">'+esc(item.text)+'</p>'+
      (actions?'<div class="actions">'+actions+'</div>':'')+'</article>';
  };
  const root = group.root===null ? null : data.comments[group.root];
  const state = !root?'Original comment unavailable':root.resolvedAt?'Closed · '+timestamp(root.resolvedAt):
    group.current?'Open':'Earlier discussion';
  return '<section class="verdict" data-comment-thread="'+(!root?'orphan':root.resolvedAt?'closed':'open')+'">'+
    '<div class="small muted">Revision '+group.revision+' · '+state+'</div>'+
    (root?post(group.root):'<p>These replies remain after the original comment was removed.</p>')+
    group.replies.map(post).join('')+'</section>';
}

function composeMarkup(team,data) {
  if (!canEdit(team) || data.canWrite!==true)
    return '<p id="comment-read-only">View only. Editors and owners can post to the current revision.</p>';
  if (data.comments.length>=LIMIT)
    return '<p>The project has reached 200 posts. Make space before adding comments or replies.</p>';
  return '<form id="comment-form" autocomplete="off">'+
    '<p class="small muted">Use research discussion only. Leave out raw records and identifying details. Refreshing, hiding, switching projects or leaving clears unsent text.</p>'+
    '<label class="field" id="comment-target" style="grid-template-columns:minmax(0,1fr)">Discussion topic'+
    '<select id="comment-protocol"><option value="">Whole project</option>'+
    data.targets.map(t=>'<option value="'+t.index+'">'+protocolLabel(t)+'</option>').join('')+'</select></label>'+
    '<label class="field"><span id="comment-label">New comment</span>'+
    '<textarea id="comment-text" aria-describedby="comment-count" required maxlength="'+LENGTH+
    '" spellcheck="false" autocomplete="off"></textarea></label>'+
    '<div class="actions"><button class="btn primary" type="submit" id="comment-post" disabled>Post comment</button>'+
    '<button class="btn small" type="button" id="comment-clear">Clear text</button>'+
    '<span class="muted small" id="comment-count"></span></div></form>';
}

export function wireComments(screen,teams,projects,client) {
  const panel = $('#comment-panel',screen);
  if (!panel) return;
  const teamChoice = $('#comment-team',panel), projectChoice = $('#comment-project',panel);
  const refresh = $('#comment-refresh',panel), hide = $('#comment-hide',panel);
  const message = $('#comment-message',panel), body = $('#comment-body',panel);
  const teamAt = ()=>teams[Number(teamChoice.value)];
  const projectAt = ()=>published(teamAt(),projects)[Number(projectChoice.value)];
  let epoch = 0;

  function reset(reason='') {
    epoch++;
    body.replaceChildren();
    body.removeAttribute('aria-busy');
    body.inert = false;
    refresh.textContent='Open comments';
    refresh.setAttribute('aria-expanded','false');
    refresh.disabled = !projectAt();
    hide.disabled=true;
    message.textContent=reason || (projectAt() ? 'Open this project’s comments to read the discussion.' :
      'This team has no published projects.');
  }

  async function open(success='') {
    const team=teamAt(), selected=projectAt();
    if (!team || !selected || !panel.isConnected) return;
    reset('Loading team comments…');
    const token=epoch;
    const active=()=>panel.isConnected && token===epoch && teamAt()===team && projectAt()===selected;
    refresh.disabled=true;
    hide.disabled=false;
    body.setAttribute('aria-busy','true');
    let data;
    try {
      data=await client.comments(team.id,selected.id);
      if (!active()) return;
      if (!validDiscussion(data)) throw Error();
    } catch {
      if (active()) reset(success+'Unable to open comments. Check your team access and refresh the server list.');
      return;
    }
    const {project,comments}=data;
    const label = projectChoice.selectedOptions[0];
    if (label) label.textContent = project.name+' · revision '+project.revision;
    const opened = {revision:project.revision,hash:project.hash};
    const groups=groupThreads(comments,project.revision);
    const current=groups.filter(g=>g.current), earlier=groups.filter(g=>!g.current);
    const build=group=>threadMarkup(group,team,data);
    const count=comments.length+' of '+LIMIT+' posts';
    body.innerHTML='<hr class="divider"><h3 id="comment-current">'+revisionLabel(project)+'</h3>'+
      composeMarkup(team,data)+'<hr class="divider"><h3>Current revision</h3>'+
      (current.length?current.map(build).join(''):'<p>No comments on this revision.</p>')+
      (earlier.length?'<details id="comment-earlier"><summary>Earlier revisions · '+earlier.length+
        ' discussion'+(earlier.length===1?'':'s')+'</summary>'+earlier.map(build).join('')+'</details>':'');
    body.removeAttribute('aria-busy');
    refresh.disabled=false;
    refresh.textContent='Refresh comments';
    refresh.setAttribute('aria-expanded','true');
    message.textContent=success+count+' · visible to current team members.';
    if (success || !globalThis.document || document.activeElement===document.body || document.activeElement===refresh)
      message.focus();

    const form=$('#comment-form',body), field=$('#comment-text',body), topic=$('#comment-protocol',body);
    const post=$('#comment-post',body), clear=$('#comment-clear',body);
    const actions=$$('[data-comment-action]',body);
    let replying=null, busy=false, locked=false;
    function update() {
      if (!field) return;
      post.disabled=locked || busy || !field.value.trim() || field.value.length>LENGTH;
      $('#comment-count',body).textContent=field.value.length+' / '+LENGTH+
        (field.value && actions.length?' · Finish or clear this draft to use other thread controls.':'');
      // A successful thread action replaces the discussion. Never silently retarget or lose a draft.
      for (const button of actions) button.disabled=locked || !!field.value || busy;
    }
    function compose(i) {
      replying=i;
      const reply=i!==null;
      const target=$('#comment-target',body);
      target.style.display=reply?'none':'';
      topic.disabled=reply;
      topic.value='';
      $('#comment-label',body).textContent=reply?'Reply to '+comments[i].author+' · '+comments[i].text.slice(0,100)+
        (comments[i].text.length>100?'…':''):'New comment';
      post.textContent=reply?'Post reply':'Post comment';
      clear.textContent=reply?'Cancel reply':'Clear text';
      field.value='';
      update();
      field.focus();
    }

    async function change(action,fields,question,label,done) {
      if (locked || busy || !active()) return;
      busy=true;
      try {
        if (!await confirmDialog(question,{confirmLabel:label,danger:action==='remove'}) || !active()) return;
        body.inert=true;
        refresh.disabled=true;
        message.textContent='Updating discussion…';
        const payload={...opened,...fields};
        const response=await client.commentAction(team.id,selected.id,action,payload);
        if (response?.ok!==true) throw Error();
        if (active()) await open(done+' ');
      } catch (error) {
        if (!active()) return;
        if ([401,403,404].includes(error?.status)) {
          reset('Access is unavailable. Refresh the server list and check your team membership.');
        } else {
          // A missing response can mean that the post succeeded. Require a deliberate read before retrying.
          locked=true;
          body.inert=false;
          for (const control of $$('button,select',body)) control.disabled=true;
          if (field) field.readOnly=true;
          message.textContent=(error?.status===409 || error?.code==='conflict' ?
            'The project or thread changed. Refresh comments to review the current revision.' :
            'The update was not confirmed. Refresh comments to check the discussion before retrying.')+
            (field?.value?' Refreshing clears the text shown here.':'');
          refresh.disabled=false;
          message.focus();
        }
      } finally { busy=false; }
    }

    if (form) {
      update();
      field.oninput=update;
      clear.onclick=()=>{ if (!locked && !busy && active()) compose(null); };
      form.onsubmit=event=>{
        event.preventDefault();
        const text=field.value.trim();
        if (!active() || locked || busy || body.inert || !text || field.value.length>LENGTH ||
            !canEdit(team) || data.canWrite!==true || comments.length>=LIMIT) return;
        if (replying!==null && !permission(team,data,replying,'reply')) return;
        const protocolIndex=replying!==null || topic.value==='' ? null : Number(topic.value);
        if (protocolIndex!==null && !data.targets.some(t=>t.index===protocolIndex)) return;
        const reply=replying!==null;
        const fields={text,parentId:reply?comments[replying].id:null,protocolIndex};
        const what=reply?'reply':'comment';
        const destination=protocolIndex!==null?' Protocol “'+data.targets.find(t=>t.index===protocolIndex).title+'”.':'';
        change('post',fields,'Post this '+what+' to all current members of “'+team.name+'” on “'+
          project.name+'”, revision '+project.revision+'?'+destination+' Exclude identifying details and raw records.',
          'Post '+what,reply?'Reply posted.':'Comment posted.');
      };
    }
    for (const button of actions) button.onclick=()=>{
      const action=button.dataset.commentAction, i=Number(button.dataset.commentIndex);
      if (!active() || locked || busy || body.inert || field?.value || !permission(team,data,i,action)) return;
      if (action==='reply') return compose(i);
      const item=comments[i];
      const label={remove:'Delete',resolve:'Close thread',reopen:'Reopen'}[action];
      const question=action==='remove'?'Delete this '+(item.parentId===null?'comment':'reply')+
        ' from revision '+item.revision+' for the team? '+(item.parentId===null?'Replies will remain. ':'')+
        'This cannot be undone.':label+' for the team on revision '+item.revision+'?';
      change(action,{id:item.id},question,label,
        {remove:'Post deleted.',resolve:'Thread closed.',reopen:'Thread reopened.'}[action]);
    };
  }

  teamChoice.onchange=()=>{
    const rows=published(teamAt(),projects);
    projectChoice.innerHTML=projectOptions(rows);
    projectChoice.disabled=!rows.length;
    reset();
  };
  projectChoice.onchange=()=>reset();
  refresh.onclick=()=>open();
  hide.onclick=()=>{
    reset('Comments and any unsent text are hidden and cleared from this panel.');
    refresh.focus();
  };
  reset();
}
