import { renderScreeningFlow } from './screening-flow.mjs';
import { $, $$, esc, pageHead, table, notice, download, confirmDialog } from '../ui.mjs';
import { store } from '../store.mjs';
import { localReviewKey } from '../review-key.mjs';
import { fieldsFor } from './protocols.mjs';
import { prepareCitations, protocolOf, planApplication, applyPlan } from '../../../lib/review-project.mjs';
import { issueAssignments, readAssignment, returnBallot, compareBallots, closeReview, verifyReview,
  reviewKeyId, EXCLUSIONS, REVIEW_LIMIT } from '../../../lib/signed-review.mjs';

const btn=(id,label,primary=false)=>'<button type="button" id="rv-'+id+'" class="btn'+(primary?' primary':'')+'">'+label+'</button>';
const file=(id,label,multiple=false)=>'<label class="field">'+label+'<input id="rv-'+id+'" type="file" accept="application/json,.json"'+(multiple?' multiple':'')+'></label>';
const exportJSON=(name,data)=>download('Cerebro-'+name+'.json',JSON.stringify(data),'application/json');
const code=value=>'<code class="review-digest">'+esc(value)+'</code>';
const text=value=>'<span class="review-text">'+esc(value)+'</span>';
const fmt=x=>x===null?'Undefined':x.toFixed(3);
const readFile=async f=>{
  if (!f || f.size>REVIEW_LIMIT) throw Error('Choose a review file of at most 12 MiB.');
  try { return JSON.parse(await f.text()); } catch { throw Error('Choose the original JSON file.'); }
};
const heading=info=>{
  const {stage,protocol,citations}=info.batch;
  return '<h3>'+esc(protocol.title)+'</h3><p>Version '+protocol.version+' · '+
    (stage==='abstract'?'Title and abstract':'Full text')+' · '+citations.length+' records</p>'+
    '<details><summary>Read the signed protocol</summary>'+protocol.sections.map(s=>'<h4>'+esc(s.label)+'</h4><p>'+text(s.value || 'Unspecified')+'</p>').join('')+'</details>'+
    '<p>Coordinator key '+code(info.coordinator)+'</p><p>Protocol digest '+code(info.protocolHash)+'</p>';
};
const article=c=>'<strong>'+esc(c.title)+'</strong><p class="small muted">'+[c.journal,c.year,c.doi].filter(Boolean).map(esc).join(' · ')+'</p>'+
  (c.abstract?'<details><summary>Abstract</summary><p>'+text(c.abstract)+'</p></details>':'');
function voting(c,stage,index,extra='') {
  return '<fieldset class="review-vote" data-ref="'+c.ref+'"><legend>Record '+(index+1)+'</legend>'+article(c)+extra+
    '<div class="grid2"><label class="field">Decision<select class="rv-choice"><option value="">Choose</option>'+
    '<option value="include">Include</option><option value="exclude">Exclude</option></select></label>'+
    '<label class="field">Exclusion reason<select class="rv-reason" disabled><option value="">Choose if excluding</option>'+
    EXCLUSIONS.filter(r=>stage==='full-text'||r!=='Full text unavailable').map(r=>'<option>'+esc(r)+'</option>').join('')+'</select></label></div>'+
    (extra?'<label class="field">Rationale<textarea class="rv-why" rows="2" maxlength="1000"></textarea></label>':'')+'</fieldset>';
}
function wireVotes(root) {
  const count=$('[data-progress]',root);
  const update=()=>{
    const votes=$$('.review-vote',root);
    const complete=votes.filter(field=>{
      const decision=$('.rv-choice',field).value;
      return decision && (decision==='include' || $('.rv-reason',field).value) && (!$('.rv-why',field)||$('.rv-why',field).value.trim());
    });
    count.textContent=complete.length+' of '+votes.length+' complete';
  };
  root.oninput=update;
  root.onchange=e=>{
    if (e.target.matches('.rv-choice')) {
      const reason=$('.rv-reason',e.target.closest('fieldset'));
      reason.disabled=e.target.value!=='exclude';
      if (reason.disabled) reason.value='';
    }
    update();
  };
  update();
}
function collect(root) {
  return $$('.review-vote',root).map(field=>{
    const vote={ref:field.dataset.ref,decision:$('.rv-choice',field).value,reason:$('.rv-reason',field).value||null};
    const why=$('.rv-why',field);
    return why ? {vote,rationale:why.value.trim()} : vote;
  });
}
function comparison(info) {
  const a=info.agreement;
  return heading(info)+'<p>Reviewer A '+code(info.reviewers[0])+'</p><p>Reviewer B '+code(info.reviewers[1])+'</p>'+
    '<p>'+a.agreements+' of '+a.paired+' eligibility decisions agree. Cohen’s κ is '+fmt(a.kappa)+
    '. Disagreements requiring a decision, including different exclusion reasons, total '+info.conflicts+'.</p>';
}

export function renderSignedReview(main) {
  const project=store.project;
  main.innerHTML=pageHead('Evidence','Independent screening','Freeze a protocol, issue separate assignments and compare two signed returns.',
    '<a class="btn" href="#paired-review">Paired screening</a>')+
    notice('Keep one browser profile per person. Verify key fingerprints with your collaborators separately. A matching signature identifies a browser key. It cannot prove identity, blinding, authorship or registration.')+
    '<section class="card review-sign"><h2>Your local signing key</h2><p id="rv-key">Opening local key storage…</p>'+
    '<p class="small muted">This profile keeps its private key in IndexedDB. Clearing site data removes it. Project backups do not include it. Keep the coordinator profile until review is complete.</p></section>'+
    '<div class="tabs" aria-label="Review steps">'+['Prepare','Review','Compare','Verify','Stage counts'].map((label,i)=>'<button class="tab" data-rv="'+i+'" aria-pressed="false">'+label+'</button>').join('')+'</div>'+
    '<section class="card review-sign" id="rv-panel"></section><p id="rv-status" role="status" aria-live="polite"></p>';
  const panel=$('#rv-panel',main), status=$('#rv-status',main), el=id=>$('#rv-'+id,panel);
  let generation=0, busy=false, dirty=false;
  const key=Promise.resolve().then(localReviewKey);
  key.then(reviewKeyId).then(id=>{ if(panel.isConnected) $('#rv-key',main).innerHTML=code(id); })
    .catch(()=>{if(panel.isConnected) $('#rv-key',main).textContent='Signing unavailable. Use HTTPS or localhost with storage enabled.';});
  const live=token=>panel.isConnected && generation===token && project.id===store.project.id;
  function handle(id,event,work) {
    const node=el(id);
    node[event]=async()=>{
      if (busy) return;
      const token=++generation;
      busy=true;
      status.textContent='Checking…';
      const controls=$$('button,input,textarea,select',panel).filter(b=>!b.disabled);
      controls.forEach(b=>b.disabled=true);
      try {
        const result=await work(token);
        if (live(token)) status.textContent=result || '';
      } catch (err) {
        if (live(token)) status.textContent=err instanceof DOMException?'The key or signature could not be verified.':err.message;
      } finally { busy=false; controls.forEach(b=>b.disabled=false); }
    };
  }
  const tabButtons=$$('[data-rv]',main);
  function prepare() {
    const drafts=project.protocols;
    panel.innerHTML='<h2>Prepare two assignments</h2><p>Each file includes the protocol text, citation titles, publication details and one assigned slot. No previous votes are included. Share the files separately, only with authorized reviewers.</p>'+
      (!drafts.length || !project.papers.length ? '<p>Start with a <a href="#protocols">saved protocol</a> and <a href="#evidence">saved publications</a>. A reviewer can open an assignment in the Review tab without a project.</p>' :
      '<div class="grid2"><label class="field">Protocol version<select id="rv-protocol">'+drafts.map((p,i)=>'<option value="'+i+'">'+esc(p.title)+' · v'+esc(p.version)+'</option>').join('')+'</select></label>'+
      '<label class="field">Stage<select id="rv-stage"><option value="abstract">Title and abstract · all saved papers</option><option value="full-text">Full text · previously included only</option></select></label></div>'+
      '<label><input type="checkbox" id="rv-abstract"> Include saved abstracts I am allowed to share</label>'+
      '<p>Reviewers must obtain any full texts separately. Up to 500 records per assignment.</p>'+
      '<div class="actions">'+btn('issue','Sign assignments',true)+'</div><div id="rv-files"></div>');
    if (!el('issue'))return;
    for (const id of ['protocol','stage','abstract']) el(id).onchange=()=>{el('files').replaceChildren();status.textContent='';};
    handle('issue','onclick',async token=>{
      el('files').replaceChildren();
      const draft=drafts[Number(el('protocol').value)],stage=el('stage').value;
      const snapshot=protocolOf(draft,fieldsFor(draft));
      const citations=await prepareCitations(project,stage,el('abstract').checked);
      const assigned=await issueAssignments(await key,snapshot,citations,stage);
      const info=await readAssignment(assigned[0]);
      if (!live(token)) return;
      el('files').innerHTML=heading(info)+'<details><summary>Check the citation list</summary>'+citations.map(article).join('')+
        '</details><div class="actions">'+btn('a','Download assignment A')+btn('b','Download assignment B')+'</div>';
      el('a').onclick=()=>exportJSON('Assignment-A',assigned[0]);
      el('b').onclick=()=>exportJSON('Assignment-B',assigned[1]);
      return 'Signed. Download both files before leaving this step.';
    });
  }
  function review() {
    panel.innerHTML='<h2>Review your assignment</h2><p>Open only the file assigned to you. Check the coordinator fingerprint before reading. Votes remain in memory until you export your return.</p>'+
      file('assignment','Signed assignment')+'<div id="rv-votes"></div>';
    handle('assignment','onchange',async token=>{
      const root=el('votes');
      root.replaceChildren(); dirty=false;
      const packet=await readFile(el('assignment').files[0]);
      const info=await readAssignment(packet);
      if (!live(token))return;
      root.innerHTML='<p>Assigned slot '+info.slot+'</p>'+heading(info)+
        info.batch.citations.map((c,i)=>voting(c,info.batch.stage,i)).join('')+
        '<p data-progress role="status"></p>'+btn('return','Sign and export decisions',true);
      wireVotes(root);
      root.addEventListener('input',()=>{dirty=true;});
      handle('return','onclick',async t=>{
        const returned=await returnBallot(await key,packet,collect(root));
        if (!live(t))return;
        exportJSON('Return-'+info.slot,returned); dirty=false;
        return 'Signed return exported. Send it only to the coordinator.';
      });
      return 'Assignment signature verified.';
    });
  }
  function compare() {
    panel.innerHTML='<h2>Compare signed returns</h2><p>Select both files together after the reviewers finish. Check each key with its owner before resolving conflicts.</p>'+
      file('returns','Two reviewer returns',true)+'<div id="rv-adjudicate"></div>';
    handle('returns','onchange',async token=>{
      const root=el('adjudicate');root.replaceChildren();dirty=false;
      const files=Array.from(el('returns').files);
      if (files.length!==2) throw Error('Choose two signed reviewer returns.');
      const packets=await Promise.all(files.map(readFile));
      const info=await compareBallots(packets);
      if (!live(token))return;
      const label=(value,reason)=>esc(value)+(reason?' · '+esc(reason):'');
      root.innerHTML=comparison(info)+info.items.map((item,i)=>item.needsResolution ?
        voting(info.batch.citations[i],info.batch.stage,i,'<p>A — '+label(item.first,item.firstReason)+'<br>B — '+label(item.second,item.secondReason)+'</p>'):'').join('')+
        '<p data-progress role="status"></p>'+btn('close','Sign and export final review',true);
      wireVotes(root);
      root.addEventListener('input',()=>{dirty=true;});
      handle('close','onclick',async t=>{
        const final=await closeReview(await key,packets,collect(root));
        if (!live(t))return;
        exportJSON('Final-review',final); dirty=false;
        return 'Open the exported file in Verify to check the signatures and apply the decisions.';
      });
      return 'Two distinct reviewer signatures verified.';
    });
  }
  function verify() {
    panel.innerHTML='<h2>Verify or apply a completed review</h2><p>Verification is read-only. Applying decisions requires matching citations and a matching protocol in the active project.</p>'+
      file('final','Signed final review')+'<div id="rv-verified"></div>';
    handle('final','onchange',async token=>{
      const root=el('verified');root.replaceChildren();
      const final=await readFile(el('final').files[0]), info=await verifyReview(final);
      if (!live(token))return;
      root.innerHTML=comparison(info)+'<p>Final digest '+code(info.digest)+'</p>'+
        table(['Citation','Final decision','Exclusion reason','Rationale'],info.decisions.map((v,i)=>[esc(info.batch.citations[i].title),esc(v.decision),esc(v.reason||'—'),esc(v.rationale||'—')]))+
        '<p>Applying updates the project screening ledger. Individual votes stay local in paired screening. Final decisions and reasons are included if you publish the project.</p>'+
        btn('apply','Apply to current project',true);
      handle('apply','onclick',async t=>{
        const plan=await planApplication(final,store.project,fieldsFor);
        if (!live(t) || !await confirmDialog('Apply '+plan.rows.length+' verified screening decisions to this project?',{confirmLabel:'Apply decisions'}))return;
        if (!live(t))return;
        const saved=await store.update(p=>applyPlan(p,plan));
        if (live(t)) el('apply').remove();
        return saved?'Applied. See Screening and Paired screening.':'Applied in memory. Export a workspace backup before leaving.';
      });
      return 'Verified both assignments, both returns and the final signature. Check the fingerprints with the participants.';
    });
  }
  function show(i) {
    generation++;dirty=false;
    status.textContent='';
    tabButtons.forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.rv)===i)));
    [prepare,review,compare,verify,()=>renderScreeningFlow(panel,status)][i]();
  }
  for(const tab of tabButtons)tab.onclick=async()=>{
    if (busy || (dirty && !await confirmDialog('Leave this step and discard the decisions in memory?',{confirmLabel:'Discard'})))return;
    show(Number(tab.dataset.rv));
  };
  show(0);
}
