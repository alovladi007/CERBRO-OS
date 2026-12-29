import { $,esc,confirmDialog,download } from '../ui.mjs';
import {publicationStatus} from '../publications.mjs';
import {comparePublicationRecord,comparePublicationBundle,MAX_PUBLICATION_BYTES,MAX_BUNDLE_BYTES}
  from '../../../lib/publication-handoff.mjs';

const writable=t=>['editor','owner'].includes(t.role);
const options=(items,label,empty)=>items.length ?
  items.map((item,i)=>`<option value="${i}">${esc(label(item))}</option>`).join('') :
  `<option value="" disabled selected>${esc(empty)}</option>`;
const localTime=iso=>new Date(iso).toLocaleString();
const pre=(id,object)=>`<pre id="${id}" tabindex="0" aria-label="Shared project fields">${esc(JSON.stringify(object,null,2))}</pre>`;
const verdictLabel=decision=>!decision?'Pending':decision.verdict==='accepted'?'Accepted':'Changes requested';
const footer='A decision applies to this project copy only. It does not certify calculations, authorship or clinical use.';

const recordMessages={
  matched:'The saved revision, project and decision state match the opened record.',
  'matched-history':'The file matches a historical record. Any decision has no current authority.',
  'outdated-pending':'Outdated record. This file shows a pending review. The opened revision now has a decision.',
  'outdated-state':'Outdated record. This revision was superseded or its review authority ended.',
  'different-release':'Different team, project, release or revision. Even identical project contents cannot transfer a decision.',
  'different-snapshot':'The project fingerprint or publication time differs for the same revision.',
  'different-decision':'The verdict or decision time differs. Reopen the publication before relying on the decision.',
  'different-labels':'Publisher or reviewer labels differ. Check membership and account changes separately.',
  'different-state':'The lifecycle differs. Reload publications and reopen this revision before comparing again.'
};

function handoff(project) {
  return `<details id="pub-handoff">
    <summary>Compare a saved review or a reproducibility bundle locally</summary>
    <p>These checks use the last server response above. Reload publications first for the latest status.
    Files stay on this page. A match cannot prove who created a file or grant access.</p>
    <h4>Saved team review</h4>
    <label class="field">Original review JSON up to 8 MiB
      <input id="pub-record" type="file" accept=".json,application/json" style="width:100%;min-width:0"></label>
    <button type="button" class="btn" id="pub-verify-record" disabled>Check saved review</button>
    <p id="pub-record-status" role="status"></p>
    <p class="small muted">The account that downloaded the record may have different permissions. File permissions are never applied.</p>
    ${project.protocols.length ? `<h4>Reproducibility bundle</h4>
      <p class="small">For fully offline replay, install this release and disconnect after opening the publication. While online, the browser may request published method files for the selected study.</p>
      <label class="field">Team protocol<select id="pub-protocol">
        <option value="">Choose the exact protocol to compare</option>
        ${project.protocols.map((p,i)=>`<option value="${i}">${i+1} · ${p.version?'v'+p.version:'Unnumbered'} · ${esc(p.title.slice(0,120))}</option>`).join('')}
      </select></label>
      <label class="field">Bundle SHA-256 confirmed separately
        <input id="pub-expected" autocomplete="off" spellcheck="false"></label>
      <label class="field">Original bundle JSON up to 128 KiB
        <input id="pub-bundle" type="file" accept=".json,application/json" style="width:100%;min-width:0"></label>
      <button type="button" class="btn" id="pub-verify-bundle" disabled>Replay and compare protocol</button>
      <p id="pub-bundle-status" role="status" style="overflow-wrap:anywhere"></p>
      <p class="small muted">A wording match covers the selected template, version and text only. It cannot connect these calculations to a team decision or prove project origin. Export may trim or normalize text.</p>`
    : '<p>This publication has no protocol to compare with a bundle.</p>'}
    <button type="button" class="btn small" id="pub-clear-files">Clear local comparisons</button>
  </details>`;
}

function bundleMessage(result) {
  const {teamVersion,bundleVersion,status,calculations}=result;
  const replay=`Bundle digest matched. Replayed ${calculations} calculation${calculations===1?'':'s'}. `;
  if (status==='unnumbered') return replay+`Bundle v${bundleVersion}. The team protocol has no explicit version. No numbered match can be established.`;
  if (status==='different-version') return replay+`Versions differ. Team v${teamVersion}, bundle v${bundleVersion}.`;
  if (status==='different-text') return replay+`The template or text differs despite the same version ${teamVersion}.`;
  return replay+`Exact numbered text match for version ${teamVersion}. Text SHA-256 ${result.textSha256}`;
}

function wireHandoff(el,view,active) {
  const box=el('handoff'),protocol=el('protocol'),pin=el('expected');
  function bind(name,max,compare,failed) {
    const file=el(name),button=el('verify-'+name),status=el(name+'-status');
    const bundle=name==='bundle';
    let counter=0;
    function ready() {
      return file.files.length===1 && (!bundle || (protocol.value!=='' && /^[a-f0-9]{64}$/.test(pin.value.trim())));
    }
    function reset() {
      counter++;
      status.textContent='';
      button.disabled=!ready();
      if (el('read')) {el('read').checked=false;el('decide').disabled=true;}
      if (bundle && pin.value && !/^[a-f0-9]{64}$/.test(pin.value.trim()))
        status.textContent='Enter the full 64-character lowercase SHA-256 from a separate channel.';
    }
    file.onchange=reset;
    if (bundle) protocol.onchange=pin.oninput=reset;
    button.onclick=async()=>{
      reset();
      if (!ready() || !active()) return;
      const token=counter,selected=file.files[0],index=protocol?.value,expected=pin?.value;
      const live=()=>box.isConnected && token===counter && active() && selected===file.files[0] &&
        (!bundle || (protocol.value===index && pin.value===expected));
      if (!selected.size || selected.size>max) {
        status.textContent='Select a nonempty file within the stated size limit.';
        return;
      }
      button.disabled=true;
      status.textContent='Checking this file locally…';
      try {
        const bytes=new Uint8Array(await selected.arrayBuffer());
        if (!live()) return;
        const message=await compare(bytes,Number(index),expected?.trim());
        if (live()) status.textContent=message;
      } catch {
        if (live()) status.textContent=failed;
      } finally {
        if (live()) button.disabled=!ready();
      }
    };
    return ()=>{file.value='';reset();};
  }
  const clearRecord=bind('record',MAX_PUBLICATION_BYTES,
    async bytes=>recordMessages[await comparePublicationRecord(view,bytes)],
    'Cannot verify the review file. Check its format, size and project fingerprint.');
  const clearBundle=protocol && bind('bundle',MAX_BUNDLE_BYTES,
    async (bytes,index,expected)=>bundleMessage(await comparePublicationBundle(view,index,bytes,expected)),
    'Cannot verify this bundle. Check the independent digest, file and installed methods.');
  el('clear-files').onclick=()=>{
    if (protocol) {protocol.value='';pin.value='';clearBundle();}
    clearRecord();
    el('record').focus();
  };
}

export function publicationPanel(teams) {
  return `<section id="pub-panel" class="card sync-section" aria-labelledby="pub-heading">
    <h2 id="pub-heading">Team publication review</h2>
    <p>Keep a fixed copy of a shared project for another editor or owner to review. Later edits require another publication.</p>
    <label class="field">Team<select id="pub-team">${options(teams,t=>t.name+' · '+t.id,'No team')}</select></label>
    <div id="pub-compose"></div>
    <h3>Review history</h3>
    <div class="form-grid"><label class="field">Team project<select id="pub-project"></select></label>
    <div class="actions"><button class="btn" id="pub-list" type="button">Load publications</button>
    <button class="btn" id="pub-clear" type="button">Clear review</button></div></div>
    <p id="pub-status" role="status" aria-live="polite"></p>
    <div id="pub-releases"></div><div id="pub-opened"></div>
    <p class="small muted">${footer} The list reflects the last check. Reload to see later changes. Team copies remain available to current members until removed.</p>
  </section>`;
}

export function wirePublications(screen,teams,locals,remote,client,action) {
  const panel=$('#pub-panel',screen);
  if (!panel) return;
  const el=id=>$('#pub-'+id,panel);
  const identity=client.state.user;
  let team,projects=[],linked=[],people=[],epoch=0,preview=0;
  const status=text=>{el('status').textContent=text;};
  const live=()=>{
    if (!panel.isConnected) return false;
    if (identity===client.state.user) return true;
    epoch++;
    preview++;
    panel.innerHTML='<h2 id="pub-heading">Team publication review</h2><p role="alert">Your session changed. Reopen Account and sign in again to inspect team records.</p>';
    return false;
  };
  const current=token=>token===epoch && live();
  const changed=()=>{
    epoch++;
    el('releases').replaceChildren();
    el('opened').replaceChildren();
    status('');
  };
  function clearPreview() {
    preview++;
    el('preview-body')?.replaceChildren();
  }
  function compose() {
    clearPreview();
    linked=locals.filter(p=>client.publicationLink(p,team.id));
    people=team.members.filter(m=>writable(m) && m.id!==identity.id);
    if (!writable(team)) {
      el('compose').innerHTML='<p class="small muted">Your current role can inspect team publications.</p>';
      return;
    }
    el('compose').innerHTML=`<h3>Publish a revision for review</h3>
      <p class="small">This sends the current local project to the entire team and replaces its latest server revision. The fixed publication and decision are stored separately. Use ordinary team sharing or download a team copy first.</p>
      <div class="form-grid">
      <label class="field">Linked project on this device<select id="pub-local">${options(linked,
        p=>p.name+' · based on revision '+client.publicationLink(p,team.id).revision+' · '+client.publicationLink(p,team.id).id,'No linked team project')}</select></label>
      <label class="field">Assigned reviewer<select id="pub-reviewer">${options(people,m=>m.username+' · '+m.role,'Another owner or editor is required')}</select></label>
      </div><button type="button" class="btn" id="pub-preview" ${linked.length && people.length?'':'disabled'}>Preview shared fields</button>
      <div id="pub-preview-body"></div>`;
    el('local').onchange=el('reviewer').onchange=clearPreview;
    el('preview').onclick=async()=>{
      clearPreview();
      const counter=preview,local=linked[Number(el('local').value)],reviewer=people[Number(el('reviewer').value)];
      if (!local || !reviewer) return;
      const valid=()=>counter===preview && live() && linked[Number(el('local').value)]===local &&
        people[Number(el('reviewer').value)]===reviewer;
      const body=el('preview-body');
      body.textContent='Preparing the exact shared copy…';
      try {
        const draft=await client.previewPublication(local,team.id,reviewer.id);
        if (!valid()) return;
        body.innerHTML=`<h4>${esc(draft.project.name)} · proposed revision ${draft.baseRevision+1}</h4>
          <p>Review all fields below. Do not share confidential text or identifying information. Local analysis runs, private keys and settings stay on this device.</p>
          <p class="small" style="overflow-wrap:anywhere">Team ID ${esc(draft.teamId)} · Project ID ${esc(draft.projectId)}<br>SHA-256 ${esc(draft.projectHash)}</p>
          ${pre('pub-preview-json',draft.project)}
          <p><label><input type="checkbox" id="pub-confirm"> I checked this copy for disclosure and intend to share it with ${esc(team.name)}, assigning ${esc(reviewer.username)} to review it.</label></p>
          <div class="actions"><button type="button" id="pub-publish" class="btn primary" disabled>Publish for review</button>
          <button type="button" id="pub-cancel" class="btn">Cancel preview</button></div>`;
        const confirm=el('confirm'),publish=el('publish');
        confirm.onchange=()=>{publish.disabled=!confirm.checked;};
        el('cancel').onclick=()=>{clearPreview();el('preview').focus();};
        publish.onclick=async()=>{
          if (!valid() || !confirm.checked) return;
          clearPreview();
          changed();
          await action(()=>client.publishReview(draft),'Published a fixed revision for team review.');
        };
      } catch (error) {if (valid()) body.textContent=error.message;}
    };
  }
  function selectTeam() {
    changed();
    team=teams[Number(el('team').value)];
    projects=remote.filter(p=>p.teamId===team.id);
    el('project').innerHTML=options(projects,p=>p.name+' · revision '+p.revision+' · '+p.id,'No team projects');
    el('list').disabled=!projects.length;
    compose();
  }
  function showDetail(view,token) {
    const {release:r,project}=view;
    const decision=r.decision;
    el('opened').innerHTML=`<section id="pub-detail" data-revision="${r.revision}" data-current="${r.current}"
      data-retired="${r.retired}" data-decision="${decision?.verdict || 'pending'}">
      <h3>${esc(project.name)} · revision ${r.revision}</h3>
      <p><strong>${publicationStatus(r)}</strong> · Published by ${esc(r.publisher)} on ${esc(localTime(r.publishedAt))}</p>
      <p>Reviewer ${esc(r.reviewer)} · ${verdictLabel(decision)}${decision?' on '+esc(localTime(decision.at)):''}</p>
      ${!r.current || r.retired?'<p class="muted">Historical record. Any earlier decision does not apply to the current project.</p>':''}
      <p class="small" style="overflow-wrap:anywhere">Team ID <span id="pub-team-id">${esc(r.teamId)}</span><br>
      Project ID <span id="pub-project-id">${esc(r.projectId)}</span><br>
      Release ID <span id="pub-release-id">${esc(r.id)}</span><br>
      Project SHA-256 ${esc(r.projectHash)}</p>
      <p class="small">The team copy includes ${project.papers.length} citations, ${project.protocols.length} protocols and ${project.searches.length} searches. Open the full record below to inspect the shared wording.</p>
      ${pre('pub-snapshot',project)}
      <div class="actions"><button class="btn" type="button" id="pub-export">Download review record</button>
      ${r.canRemove?'<button class="btn danger" id="pub-remove" type="button">Remove publication</button>':''}</div>
      <p class="small muted">A downloaded record includes the shared text and reviewer names. Handle it as team information. It reflects the last server response.</p>
      ${handoff(project)}
      ${r.canDecide?`<label class="field">Decision for this revision<select id="pub-choice">
        <option value="">Choose a decision</option><option value="accepted">Accept revision</option>
        <option value="changes-requested">Request changes</option></select></label>
        <p><label><input id="pub-read" type="checkbox"> I reviewed the fixed copy above and intend to record a final decision for revision ${r.revision} with my account.</label></p>
        <button type="button" id="pub-decide" class="btn primary" disabled>Record decision</button>`:''}
      </section>`;
    wireHandoff(el,view,()=>current(token));
    el('export').onclick=()=>{
      if (current(token)) download('cerebro-team-review-v'+r.revision+'.json',JSON.stringify(view,null,2)+'\n');
    };
    if (r.canDecide) {
      const choice=el('choice'),read=el('read'),submit=el('decide');
      choice.onchange=()=>{read.checked=false;submit.disabled=true;};
      read.onchange=()=>{submit.disabled=!read.checked || !choice.value;};
      submit.onclick=async()=>{
        if (!current(token) || !read.checked || !choice.value) return;
        const verdict=choice.value;
        changed();
        const key=epoch;
        status('Recording a final decision…');
        try {
          await client.decidePublication(view,verdict);
          if (current(key)) status('Decision recorded. Load the publications again to inspect or export the updated record.');
        } catch (error) { if (current(key)) status(error.message+' Reopen the latest publication before continuing.'); }
      };
    }
    if (r.canRemove) el('remove').onclick=async()=>{
      if (!await confirmDialog(`Remove revision ${r.revision} and its decision from this team’s publication history? The live project will remain.`,
        {confirmLabel:'Remove publication',danger:true}) || !current(token)) return;
      changed();
      const key=epoch;
      status('Removing the publication…');
      try {
        await client.removePublication(view);
        if (current(key)) status('Publication removed. The shared project remains available.');
      } catch (error) { if (current(key)) status(error.message); }
    };
  }
  async function openRelease(id,row) {
    el('opened').replaceChildren();
    const token=++epoch;
    status('Checking the fixed project against its fingerprint…');
    try {
      const view=await client.openPublication(team.id,id,row.id);
      if (!current(token)) return;
      if (view.release.current!==row.current || view.release.retired!==row.retired ||
          view.release.decision?.verdict!==row.decision?.verdict || view.release.revision!==row.revision ||
          view.release.projectHash!==row.projectHash)
        throw Error('The selected publication changed. Reload the list.');
      showDetail(view,token);
      status('The fixed copy matches the project fingerprint.');
    } catch (error) { if (current(token)) status(error.message); }
  }
  el('list').onclick=async()=>{
    changed();
    const token=epoch,selected=projects[Number(el('project').value)];
    if (!selected) return;
    status('Checking this team’s publication history…');
    try {
      const {project,releases}=await client.listPublications(team.id,selected.id);
      if (!current(token)) return;
      status(releases.length ? `Latest team revision ${project.revision}. Select a publication to review it.` :
        'This team project has no fixed publications.');
      el('releases').innerHTML=releases.map((r,i)=>`<div class="sync-heading">
        <p><strong>Revision ${r.revision} · ${publicationStatus(r)}</strong><br>
        <span class="small muted">${esc(r.publisher)} → ${esc(r.reviewer)} · ${esc(localTime(r.publishedAt))}</span></p>
        <button class="btn small" type="button" data-pub-open="${i}">Inspect revision ${r.revision}</button></div>`).join('');
      for (const button of el('releases').querySelectorAll('[data-pub-open]'))
        button.onclick=()=>openRelease(selected.id,releases[Number(button.dataset.pubOpen)]);
    } catch (error) { if (current(token)) status(error.message); }
  };
  el('clear').onclick=()=>{changed(); clearPreview(); el('project').focus();};
  el('project').onchange=changed;
  el('team').onchange=selectTeam;
  selectTeam();
}
