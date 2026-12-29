import { $, esc, table, metric, download } from '../ui.mjs';
import { screeningFlow, flowText } from '../../../lib/screening-flow.mjs';

function agreement(name,stage) {
  const a=stage.initial;
  return [name,stage.records,a.agreed,a.kappa===null?'Undefined':a.kappa.toFixed(3),
    a.eligibilityDisagreements,a.reasonOnlyDisagreements,a.adjudicated];
}
function reasons(name,stage) {
  return stage.reasons.filter(r=>r.count).map(r=>[
    name,esc(r.reason),r.count,r.reason==='Full text unavailable'?'Unavailable':'Excluded'
  ]);
}
const digest=d=>'<code class="review-digest">'+esc(d)+'</code>';

export function flowMarkup(evidence) {
  const {summary,protocolHash,coordinator,abstractDigest,fullTextDigest,summarySha256}=evidence;
  const {flow:f,abstract:a,fullText:b}=summary;
  const counts=[agreement('Title and abstract',a)],excluded=reasons('Title and abstract',a);
  if (b) {counts.push(agreement('Full text',b));excluded.push(...reasons('Full text',b));}
  return `<section id="sf-report">
    <h3>From screening to inclusion</h3>
    <div class="metrics">
      ${metric('Screened',f.screened+'',f.excludedAtScreening+' excluded at screening')}
      ${metric('Full texts sought',f.sought+'',f.unavailable+' unavailable')}
      ${metric('Assessed',f.assessed+'',f.excludedAfterAssessment+' excluded after assessment')}
      ${metric('Included',f.included+'','Citation records')}
    </div>
    <p>${b?'Each record that advanced appears exactly once in full-text review.':'No records advanced. Full-text review was unnecessary.'}
    A citation record can describe the same study as another record. These counts begin with the selected review batch.</p>
    <h3>Final exclusion and retrieval reasons</h3>
    ${excluded.length?table(['Stage','Reason','Records','Counted as'],excluded,{numeric:[2]}):'<p>No records were excluded.</p>'}
    <h3>Before adjudication</h3>
    ${table(['Stage','Decision pairs','Eligibility agreements','Cohen’s κ','Eligibility conflicts','Reason only','Adjudicated'],
      counts,{numeric:[1,2,3,4,5,6]})}
    <p class="small muted">If both readers excluded the record but chose different reasons, their eligibility decisions agreed.
      The disagreement about reasons still required resolution. Unavailable records count toward paired decisions at full text.</p>
    <details><summary>Check the file and protocol fingerprints</summary>
      <p>Coordinator key ${digest(coordinator)}</p><p>Protocol ${digest(protocolHash)}</p>
      <p>Title and abstract decisions ${digest(abstractDigest)}</p>
      ${b?'<p>Full-text decisions '+digest(fullTextDigest)+'</p>':''}
      <p>Aggregate file SHA-256 ${digest(summarySha256)}</p>
    </details>
    <p>Export includes counts, reason categories and initial agreement. Paper details, votes, notes, signatures and key fingerprints stay out of this file.
    Small counts can still disclose sensitive information.</p>
    <button class="btn" id="sf-export" type="button">Export screening counts</button>
  </section>`;
}

export function renderScreeningFlow(panel,status) {
  panel.innerHTML=`<h2>Check both screening stages</h2>
    <p>Select the original signed final reviews for title and abstract screening and for full text.
    If nothing advanced, choose the first file alone. Files can be selected in either order.</p>
    <label class="field" style="grid-template-columns:minmax(0,1fr)">Final review files · 12 MiB each at most
      <input id="sf-files" type="file" accept="application/json,.json" multiple style="min-width:0;width:100%"></label>
    <div class="actions"><button id="sf-check" class="btn primary" type="button" disabled>Check stages</button>
      <button id="sf-reset" class="btn" type="button">Clear files</button></div>
    <p class="small muted">This check runs locally without changing the project. It compares coordinator and protocol fingerprints, verifies both signed decisions and checks every advancing record.
    It cannot confirm search completeness, reviewer independence, article retrieval or the coordinator’s clock.</p>
    <div id="sf-output"></div>`;
  const input=$('#sf-files',panel),check=$('#sf-check',panel),output=$('#sf-output',panel);
  let version=0;
  const reset=()=>{
    version++;
    check.disabled=input.files.length<1 || input.files.length>2;
    output.replaceChildren();
    status.textContent=input.files.length>2?'Select at most two final reviews.':'';
  };
  input.onchange=reset;
  $('#sf-reset',panel).onclick=()=>{input.value='';reset();input.focus();};
  check.onclick=async()=>{
    if (check.disabled) return;
    reset();
    const selected=Array.from(input.files),sequence=version;
    const live=()=>output.isConnected && version===sequence && selected.length===input.files.length &&
      selected.every((f,i)=>input.files[i]===f);
    check.disabled=true;
    status.textContent='Verifying the signed decisions and the stage counts…';
    try {
      const result=await screeningFlow(selected);
      if (!live()) return;
      output.innerHTML=flowMarkup(result);
      for (const box of output.querySelectorAll('.table-wrap')) {
        box.tabIndex=0;
        box.setAttribute('role','region');
        box.setAttribute('aria-label',[...box.querySelectorAll('th')].map(f=>f.textContent).join(', '));
      }
      $('#sf-export',output).onclick=()=>{
        if (live()) download('Cerebro-screening-counts.json',flowText(result.summary),'application/json');
      };
      status.textContent='The screening counts reconcile. The project is unchanged.';
    } catch(error) {
      if (live()) {output.replaceChildren();status.textContent=error.message;}
    } finally {if(live()) check.disabled=false;}
  };
}
