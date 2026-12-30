import { $, esc, pageHead, logRun, table, metric } from '../ui.mjs';
import { store } from '../store.mjs';
import { comparisonCatalog, comparisonPath, publicComparison } from '../../../lib/public-comparison.mjs';

const display=n=>Number.isInteger(n)?n.toLocaleString('en-US'):String(Number(n.toPrecision(7)));
const option=(key,label)=>'<option value="'+esc(key)+'">'+esc(label)+'</option>';
function expression(r) {
  const value=display(r.numerator);
  const scaled=r.scale===1?'':' × '+display(r.scale);
  return value+scaled+(r.denominator===null?'':' ÷ '+display(r.denominator));
}

function results(data) {
  const {result:r,source:s,limits}=data;
  const {first,second}=r;
  return `<div class="eyebrow">Recalculated · ${esc(r.scope)}</div>
    <h2>${esc(s.study)}</h2>
    <div class="metrics">
      ${metric(esc(first.label),display(first.value),esc(r.metric))}
      ${metric(esc(second.label),display(second.value),esc(r.metric))}
      ${metric(esc(r.formula),display(r.effect)+' '+esc(r.unit),'Computed before rounding')}
    </div>
    ${table(['Measurement','Calculation','Value'],[first,second].map(value=>
      [esc(value.label),expression(value),display(value.value)]),{numeric:[2]})}
    <p class="small">${data.input.study==='sleepTransfer' && first.denominator===null?
      'Each model gain is a weighted sum of the five stage gains. See Methods and uncertainty for the stage counts and weights.':
      first.denominator===null?
      'The published report provides the two summary measurements. This step recomputes their contrast.':
      'The report provides counts and denominators. Each rate is recalculated before the final comparison.'}
      Values are shown to seven significant digits.</p>
    <p>${esc(limits)}</p>
    <div class="actions"><button id="pc-save" class="btn primary">Save calculation</button>
      <a class="btn" id="pc-link" href="${esc(comparisonPath(data.input))}">Link to this comparison</a>
      <a class="btn" id="pc-study" href="#research-labs/${esc(s.route)}${data.input.study==='sleepTransfer'?'/'+esc(data.input.variant):''}">Methods and uncertainty</a></div>
    <details><summary>Evidence and method</summary>
      <p><a href="${esc(s.url)}" target="_blank" rel="noreferrer noopener">${esc(s.dataset)}</a> ·
        version ${esc(s.version)} · ${esc(s.credit)} · ${esc(s.license)}</p>
      <p class="small">Calculation ${esc(data.methodVersion)} · primary study entry ${esc(s.inventoryId)}</p>
      <p class="small" style="overflow-wrap:anywhere">Evidence SHA-256 <code>${s.evidenceSha256}</code></p>
      <p>Verification checks the distributed study report and the arithmetic shown above. The original signals, clinical records and training runs are outside this check.</p>
    </details>`;
}

export function renderPublicComparison(main,sourceId='',path=[]) {
  const projectId=store.project.id;
  main.innerHTML=pageHead('Research / Reproducibility','Reproduce a published result',
    'Use the aggregate evidence installed with this release. Compare two measurements, inspect the calculation and save it in this project.',
    '<a class="btn" href="#overview/plan">Study plans</a><a class="btn" href="#library/bundle">Review bundle</a>')+
    `<section class="card">
      <div id="pc-context"></div>
      <div id="pc-controls">
      <label class="field">Find comparisons
        <input type="search" maxlength="100" id="pc-search" autocomplete="off" placeholder="Dataset, question or condition" aria-describedby="pc-count">
      </label>
      <div class="actions"><span class="small muted" id="pc-count" role="status"></span>
        <button type="button" id="pc-reset" class="btn" disabled>Clear search</button></div>
      <div class="grid2">
        <label class="field">Comparison<select id="pc-method"></select></label>
        <label class="field">Condition<select id="pc-condition"></select></label>
      </div>
      </div>
      <p class="small muted">Only the selected comparison and its release fingerprints enter your run history. No data upload or network analysis is required.</p>
    </section>
    <section class="card" id="pc-results" hidden></section>
    <p id="pc-status" role="status"></p>
    <section class="card" id="pc-next" hidden>
      <h2>Review this calculation</h2>
      <p>Use the same source in a study plan. To check the calculation in another browser profile, include the saved run and a numbered protocol in a review bundle.</p>
      <div class="actions"><a class="btn" href="#overview/plan">Assign in study plans</a>
        <a class="btn" href="#library/bundle">Prepare review bundle</a>
        <a class="btn" href="#library/runs">View run history</a></div>
    </section>`;
  const el=id=>$('#pc-'+id,main);
  const method=el('method'), condition=el('condition'), panel=el('results'), status=el('status'), next=el('next');
  const find=el('search'), reset=el('reset'), count=el('count');
  const initial=comparisonCatalog(sourceId,path);
  if (sourceId || path.length) el('context').innerHTML='<p>'+(!initial?
    'This link does not match a supported source and condition.':initial.length?
    'Showing comparisons that use the selected primary source.':
    'This source has no supported calculation in the current release.')+
    ' <a href="#research-labs/reproduce">Browse all comparisons</a></p>';
  if (!initial?.length) {
    el('controls').hidden=true;
    method.disabled=condition.disabled=find.disabled=true;
    return;
  }
  let groups=initial;
  let generation=0;
  async function update(){
    const current=++generation;
    panel.replaceChildren();
    panel.hidden=next.hidden=true;
    status.textContent='Checking the published evidence and recalculating…';
    const valid=()=>current===generation && status.isConnected;
    try {
      const data=await publicComparison({study:method.value,variant:condition.value});
      if (!valid()) return;
      panel.innerHTML=results(data);
      panel.hidden=false;
      status.textContent='Evidence verified. This calculation has not been saved.';
      const button=el('save');
      button.onclick=async ()=>{
        if (!valid() || button.disabled) return;
        if (store.project.id!==projectId) {
          status.textContent='The active project changed. Reopen this comparison before saving.';
          button.disabled=true;
          return;
        }
        button.disabled=true;
        status.textContent='Saving to this project…';
        try {
          const run=await logRun('public-comparison',data.input,data.result,
            {methodVersion:data.methodVersion,projectId,resultData:data});
          if (!valid()) return;
          if (run.persistence==='local') {
            status.textContent='Calculation saved to this project.';
            next.hidden=false;
          } else if (run.persistence==='memory-only') {
            status.textContent='The calculation is in memory only. Export a workspace backup before leaving.';
          } else status.textContent='The selected project is no longer available. No run was added.';
        } catch {
          if (valid()) status.textContent='Saving failed. Inspect run history before trying again.';
        }
      };
    } catch {
      if (valid()) status.textContent='This release could not verify the calculation. No run is available to save.';
    }
  }
  function showConditions(preferred) {
    const options=groups.find(x=>x.id===method.value).options;
    condition.innerHTML=options.map(([id,label])=>option(id,label)).join('');
    if (options.some(([id])=>id===preferred)) condition.value=preferred;
    return update();
  }
  function filter(study,variant) {
    groups=find.value ? comparisonCatalog(sourceId,path,find.value) : initial;
    const total=groups.reduce((n,g)=>n+g.options.length,0);
    reset.disabled=!find.value;
    method.disabled=condition.disabled=!total;
    count.textContent=total ? total+' condition'+(total===1?'':'s')+' in '+groups.length+
      (groups.length===1?' comparison group':' comparison groups') : 'No matching conditions. Clear the search or use fewer words.';
    method.innerHTML=groups.map(({id,title})=>option(id,title)).join('');
    if (!total) {
      generation++;
      condition.replaceChildren();
      panel.replaceChildren();
      panel.hidden=next.hidden=true;
      status.textContent='';
      return;
    }
    if (groups.some(g=>g.id===study)) {
      method.value=study;
      return showConditions(variant);
    }
    return showConditions();
  }
  method.onchange=()=>showConditions();
  condition.onchange=update;
  find.oninput=()=>filter(method.value,condition.value);
  reset.onclick=()=>{
    find.value='';
    find.focus();
    return filter(...path);
  };
  return filter(...path);
}
