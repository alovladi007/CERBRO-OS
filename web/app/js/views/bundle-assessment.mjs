import { $, $$, esc, table, download } from '../ui.mjs';
import { localReviewKey } from '../review-key.mjs';
import { reviewKeyId } from '../../../lib/signed-review.mjs';
import { serializeBundle } from '../../../lib/project-bundle.mjs';
import { MAX_RECEIPT, ASSESSMENTS, makeAssessment, compareAssessments } from '../../../lib/bundle-assessment.mjs';

const options=Object.entries(ASSESSMENTS).map(([k,v])=>'<option value="'+k+'">'+esc(v)+'</option>').join('');
const slot=n=>`<div>
  <label class="field">Review ${n} · signed JSON<input id="ba-file-${n}" type="file" accept=".json,application/json"></label>
  <label class="field">Reviewer ${n} · expected key fingerprint<input id="ba-pin-${n}" maxlength="64" spellcheck="false" autocomplete="off"></label>
</div>`;

// The parent removes this section when another file is selected or the expected bundle changes.
export function attachAssessment(root,bundle,expected,describe) {
  const raw=serializeBundle(bundle);
  const labels=bundle.payload.runs.map((run,i)=>'Run '+(i+1)+' · '+describe(run).slice(0,2).join(' · '));
  const section=document.createElement('section');
  section.id='ba-panel';
  root.append(section);
  section.innerHTML=`<h3>Review each calculation</h3>
    <p>The installed methods reproduced these calculations. A reviewer can still question a comparator, an exclusion or the interpretation. Keep the original bundle with any returned assessment.</p>
    ${expected ? '' : '<p class="small muted">To sign or compare decisions, enter the bundle SHA-256 received separately above and reopen the bundle.</p>'}
    <details id="ba-signing"><summary>Record and sign decisions</summary>
      <p>This profile can keep a signing key in local browser storage. Clearing site data removes it. The key is shared with literature review in this profile. A fingerprint can link reviews across projects.</p>
      <button type="button" class="btn" id="ba-key">Show my reviewer fingerprint</button>
      <p id="ba-fingerprint" role="status" class="small" style="overflow-wrap:anywhere"></p>
      <p class="small">Give the coordinator the fingerprint through a separate trusted channel. A signature covers the exact bundle, decisions, public key and local time. It does not establish identity, independence or clinical approval.</p>
      ${labels.map((label,i)=>'<label class="field">'+esc(label)+'<select data-decision="'+i+'"><option value="">Choose a decision</option>'+options+'</select></label>').join('')}
      <p><label><input type="checkbox" id="ba-consent"> I reviewed each calculation and intend to sign these decisions with this profile’s key.</label></p>
      <button type="button" class="btn primary" id="ba-sign" disabled>Sign and export decisions</button>
      <p id="ba-sign-status" role="status"></p>
    </details>
    <details id="ba-compare"><summary>Check returned decisions</summary>
      <p>Choose one or two assessment files up to 8 KiB each. Enter the corresponding public key fingerprints received independently. The second review is optional.</p>
      <div class="grid2">${slot(1)}${slot(2)}</div>
      <button type="button" class="btn primary" id="ba-check" disabled>Verify assessments</button>
      <p id="ba-check-status" role="status"></p>
      <div id="ba-results"></div>
      <p class="small muted">Different keys can belong to one person. Resolve concerns with reviewers separately. No decision changes your project, approves research or sends a message.</p>
    </details>`;
  const el=key=>$('#ba-'+key,section);
  const controls=$$('[data-decision]',section);
  const pin=value=>/^[a-f0-9]{64}$/.test(value);
  const enabled=expected===bundle.sha256;
  let signing=0,checking=0,shown='';
  el('key').onclick=async()=>{
    el('key').disabled=true;
    try {
      shown=await reviewKeyId(await localReviewKey());
      el('fingerprint').textContent=shown;
    } catch {
      el('fingerprint').textContent='Unable to open the local reviewer key. Check browser storage and the secure origin.';
      el('key').disabled=false;
    }
    updateSign();
  };
  function updateSign() {
    signing++;
    el('sign-status').textContent='';
    el('sign').disabled=!enabled || !shown || !el('consent').checked || controls.some(item=>!item.value);
  }
  for(const choice of controls) choice.onchange=()=>{el('consent').checked=false;updateSign();};
  el('consent').onchange=updateSign;
  el('sign').onclick=async()=>{
    if(el('sign').disabled)return;
    const current=++signing,values=controls.map(item=>item.value);
    el('sign').disabled=true;
    el('sign-status').textContent='Rechecking evidence before signing…';
    try {
      const keys=await localReviewKey();
      if(!section.isConnected || current!==signing)return;
      const file=await makeAssessment(keys,raw,expected,values);
      if(!section.isConnected || current!==signing)return;
      if(file.reviewer!==shown)throw Error();
      download('cerebro-calculation-review-'+expected.slice(0,12)+'.json',file.raw);
      el('sign-status').textContent='Signed decisions exported. Keep the original bundle and this file together.';
    } catch {
      if(current===signing)el('sign-status').textContent='Could not sign the selected decisions. Recheck the evidence and local key.';
    } finally {
      if(current===signing)el('consent').checked=false;
    }
  };

  const inputs=()=>[1,2].map(i=>({file:el('file-'+i).files[0],reviewer:el('pin-'+i).value.trim()}));
  function updateCheck() {
    checking++;
    const [a,b]=inputs();
    el('results').replaceChildren();
    el('check-status').textContent='';
    el('check').disabled=!enabled || !a.file || !pin(a.reviewer) ||
      Boolean((b.file||b.reviewer) && !(b.file&&pin(b.reviewer)));
  }
  for(const i of [1,2]) {
    el('file-'+i).onchange=updateCheck;
    el('pin-'+i).oninput=updateCheck;
  }
  el('check').onclick=async()=>{
    if(el('check').disabled)return;
    const current=++checking;
    el('check').disabled=true;
    el('results').replaceChildren();
    el('check-status').textContent='Checking signatures, keys and evidence…';
    try {
      const receipts=await Promise.all(inputs().filter(r=>r.file).map(async({file,reviewer})=>{
        if(!file.size || file.size>MAX_RECEIPT)throw Error('Choose signed files of at most 8 KiB each.');
        return {raw:new Uint8Array(await file.arrayBuffer()),reviewer};
      }));
      const result=await compareAssessments(raw,expected,receipts);
      if(!section.isConnected || current!==checking)return;
      el('results').innerHTML=table(['Calculation',...result.reviews.map((_,i)=>'Review '+(i+1)),'Next step'],
        result.results.map((r,i)=>[esc(labels[i]),...r.decisions.map(k=>esc(ASSESSMENTS[k])),
          r.disagreement?'Resolve disagreement':r.needsReview?'Follow up':'No concern recorded']))+
        '<p class="small">Times are from the reviewers’ local clocks.</p>'+
        result.reviews.map((r,i)=>'<p class="small" style="overflow-wrap:anywhere">Review '+(i+1)+' · '+esc(r.at)+'<br>'+r.reviewer+'</p>').join('');
      el('check-status').textContent='Verified '+result.reviews.length+' signed assessment'+(result.reviews.length===1?'':'s')+
        '. Follow-up needed on '+result.followUpCount+' of '+labels.length+' calculations.'+
        (result.disagreementCount===null?'':' Disagreements across runs · '+result.disagreementCount+'.');
    } catch (error) {
      if(current===checking)el('check-status').textContent='Assessment check failed. '+error.message;
    } finally {
      if(current===checking)el('check').disabled=false;
    }
  };
}
