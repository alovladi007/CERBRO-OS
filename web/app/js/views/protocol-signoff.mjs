import { $, esc, pageHead, notice, download, confirmDialog } from '../ui.mjs';
import { store } from '../store.mjs';
import { localReviewKey } from '../review-key.mjs';
import { reviewKeyId, inspectProtocolRequest, decideProtocol, checkProtocolDecision, PROTOCOL_DECISIONS } from '../../../lib/signed-review.mjs';
import { selectProtocol, requestCurrent, readSignoff, locateDecision, SIGNOFF_LIMIT } from '../../../lib/protocol-signoff.mjs';

const labels={prepare:'Request review',review:'Review a request',verify:'Verify a decision'};
const linkage={
  current:'The text and version match the selected current draft.',
  older:'The text matches an earlier version. This decision does not cover the current draft.',
  different:'No matching text and version in the selected draft’s history.',
  unselected:'No comparison to a local draft was requested.',
};
const pin=(id,label)=>'<label class="field">'+label+' · trusted fingerprint<input id="ps-'+id+'" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="64" placeholder="64 hexadecimal characters" required></label>';
const file=label=>'<label class="field">'+label+' · signed JSON<input id="ps-file" type="file" accept=".json,application/json" style="max-width:100%;min-width:0" required></label>';
const article=({protocol:p,protocolSha256})=>'<section id="ps-doc"><div class="eyebrow">Version '+p.version+' · '+esc(p.template)+'</div><h3>'+esc(p.title)+'</h3>'+
  '<p class="muted small">Protocol SHA-256<br><code id="ps-sha">'+esc(protocolSha256)+'</code></p>'+
  p.sections.map(s=>'<h4>'+esc(s.label)+'</h4><p class="review-text">'+(s.value?esc(s.value):'<em>Blank</em>')+'</p>').join('')+'</section>';
const save=(name,value)=>{
  const json=JSON.stringify(value);
  if (new TextEncoder().encode(json).length>SIGNOFF_LIMIT) throw Error('The signed file exceeds 2 MiB.');
  download(name,json);
};

// Signed requests and decisions live in the chosen files. No automatic
// workspace writes, network calls or transmission to a reviewer.
export function renderSignoff(main,initialId) {
  const root=document.createElement('div'), project=store.project;
  main.replaceChildren(root);
  root.style.overflowWrap='anywhere';
  root.innerHTML=pageHead('Study protocols','Protocol sign-off',
    'Ask a second reader to assess one numbered version. The signed files contain the protocol text and can be read by anyone who obtains them.',
    '<a class="btn" href="#protocols">All protocols</a>')+
    notice('Confirm both key fingerprints using a separate trusted channel. Signatures identify keys. They do not establish personal identity, institutional permission, preregistration or ethics approval.')+
    '<section class="card"><h2>Your review key</h2><p>Use a different browser profile for each person. Signing keys stay in this browser. Only exchange the fingerprint.</p>'+
    '<button class="btn small" id="ps-key">Show my fingerprint</button><p><code id="ps-own" aria-live="polite"></code></p></section>'+
    '<div class="actions" role="group" aria-label="Review steps">'+Object.entries(labels).map(([id,label])=>
      '<button class="btn" id="ps-'+id+'" type="button" data-step="'+id+'">'+label+'</button>').join('')+'</div>'+
    '<section class="card" id="ps-work"></section><p id="ps-status" role="status" tabindex="-1"></p>';
  const get=id=>$('#ps-'+id,root), work=get('work'), status=get('status');
  const active=()=>root.isConnected && store.project===project;
  const message=text=>{status.textContent=text;};
  const key=get('key');
  key.onclick=async()=>{
    key.disabled=true;
    try { const id=await reviewKeyId(await localReviewKey()); if (active()) get('own').textContent=id; }
    catch(e) { if (active()) message(e.message); }
    finally { key.disabled=false; }
  };
  const drafts=optional=>'<label class="field">'+(optional?'Compare with a local draft (optional)':'Saved draft')+
    '<select id="ps-draft" style="min-width:0;max-width:100%"'+(optional?'':' required')+'>'+
    (optional?'<option value="">Check the file alone</option>':'')+project.protocols.map((p,i)=>
      '<option value="'+i+'" '+(p.id===initialId?'selected':'')+'>'+esc(p.title)+' · v'+esc(p.version??1)+'</option>').join('')+'</select></label>';
  const selectedId=()=>get('draft')?.value?project.protocols[Number(get('draft').value)]?.id:null;
  let sequence=0;
  function show(step) {
    ++sequence;
    message('');
    root.querySelectorAll('[data-step]').forEach(b=>{
      const current=b.dataset.step===step;
      b.setAttribute('aria-pressed',String(current));
      b.classList.toggle('primary',current);
    });
    let view=null, opened=null, editing=false;
    if (step==='prepare' && !project.protocols.length) {
      work.innerHTML='<h2>Start with a saved protocol</h2><p>Give the draft a title and a research question. You can review someone else’s request without a local draft.</p><a class="btn primary" href="#protocols/new">Create a protocol</a>';
      return;
    }
    work.innerHTML='<h2>'+labels[step]+'</h2>'+(
      step==='prepare'?'<p>Check the exact text below. The request omits revision notes, evidence links and analysis records. It names the intended reviewer key.</p>'+drafts(false)+pin('reader','Reviewer'):
      step==='review'?'<p>Read the entire requested version. Enter the author fingerprint obtained separately. The decision and your reason will accompany the original request.</p>'+file('Request')+pin('author','Author'):
      '<p>Use the signed decision and both previously confirmed fingerprints. Verification works without creating a key.</p>'+file('Decision')+pin('author','Author')+pin('reader','Reviewer')+drafts(true))+
      '<div id="ps-preview"></div>'+
      (step==='review'?'<label class="field">Decision<select id="ps-verdict"><option value="">Choose a decision</option>'+
        Object.entries(PROTOCOL_DECISIONS).map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('')+'</select></label>'+
        '<label class="field">Reason for the decision<textarea id="ps-reason" maxlength="2000" required></textarea></label>':'')+
      '<div class="actions"><button type="button" class="btn primary" id="ps-go">'+({prepare:'Sign and save request',review:'Sign and save decision',verify:'Verify both signatures'})[step]+'</button></div>';
    const go=get('go'), preview=get('preview');
    const current=n=>active() && n===sequence && go.isConnected;
    const trusted=id=>get(id).value.trim().toLowerCase();
    const chosen=async()=>{
      const input=get('file').files[0];
      if (!input || input.size>SIGNOFF_LIMIT) throw Error('Choose one signed JSON file of at most 2 MiB.');
      return readSignoff(new Uint8Array(await input.arrayBuffer()));
    };
    const reset=()=>{
      message(''); preview.replaceChildren(); opened=null; view=null;
      if (step==='review') { get('verdict').value=''; get('reason').value=''; }
    };
    async function prepare() {
      const token=++sequence;
      reset(); go.disabled=true;
      try {
        if (step==='prepare') {
          const selected=await selectProtocol(project,selectedId());
          if (!current(token)) return;
          view=selected;
        } else {
          const request=await chosen(), selected=await inspectProtocolRequest(request);
          if (!current(token)) return;
          view=selected; opened=request;
        }
        preview.innerHTML=article(view);
        go.disabled=false;
      } catch(e) { if (current(token)) message(e.message); }
    }
    if (step==='prepare') { get('draft').onchange=prepare; prepare(); }
    if (step==='review') { go.disabled=true; get('file').onchange=prepare; }
    if (step==='verify') work.oninput=()=>{ ++sequence; reset(); go.disabled=false; };
    else work.oninput=null;
    go.onclick=async()=>{
      if (!active() || editing) return;
      editing=true;
      const token=++sequence;
      const controls=Array.from(work.querySelectorAll('input,select,textarea,button'));
      controls.forEach(el=>el.disabled=true);
      message('');
      try {
        if (step==='verify') {
          preview.replaceChildren();
          const result=await checkProtocolDecision(await chosen(),{author:trusted('author'),reviewer:trusted('reader')});
          if (!current(token)) return;
          const match=await locateDecision(project,selectedId(),result);
          if (!current(token)) return;
          preview.innerHTML='<h3 id="ps-result">'+esc(PROTOCOL_DECISIONS[result.verdict])+'</h3>'+
            '<p class="review-text">'+esc(result.reason)+'</p><p id="ps-match">'+linkage[match]+'</p>'+
            '<p class="small muted">Request signed '+esc(result.at)+'<br>Decision signed '+esc(result.decidedAt)+
            '<br>Times come from the two browser clocks. Other responses may exist.</p>'+article(result);
          message('Both signatures and the two expected keys match.');
          return;
        }
        const isAuthor=step==='prepare';
        if (!view || (!isAuthor && !opened)) throw Error('Review a numbered protocol before signing.');
        const prompt=isAuthor?'Save a signed request for this reviewer? The file contains all the protocol text shown here.':
          'Sign this decision? The exported file includes your reason and the author’s original request.';
        if (!await confirmDialog(prompt,{confirmLabel:'Sign and save'}) || !current(token)) return;
        const keys=await localReviewKey();
        if (!current(token)) return;
        if (isAuthor) {
          const request=await requestCurrent(keys,project,view,trusted('reader'));
          if (!current(token)) return;
          save('protocol-request-v'+view.protocol.version+'.json',request);
          message('Request prepared. Keep a copy and use an authorized channel to share it with the reviewer.');
        } else {
          const response=await decideProtocol(keys,opened,{author:trusted('author'),verdict:get('verdict').value,reason:get('reason').value.trim()});
          await checkProtocolDecision(response,{author:trusted('author'),reviewer:view.reviewer});
          if (!current(token)) return;
          save('protocol-decision-v'+view.protocol.version+'.json',response);
          message('Decision prepared. Keep the file with the study and return a copy to the author.');
        }
      } catch(e) { if (current(token)) { message(e.message); status.focus(); } }
      finally {
        editing=false;
        if (current(token)) controls.forEach(el=>el.disabled=false);
      }
    };
  }
  root.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>show(b.dataset.step));
  show('prepare');
}
