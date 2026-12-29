import { $, esc, pageHead, logRun, table, metric } from '../ui.mjs';
import { store } from '../store.mjs';
import { COMPARISONS, primarySource, publicComparison } from '../../../lib/public-comparison.mjs';

const display=n=>Number.isInteger(n)?n.toLocaleString('en-US'):String(Number(n.toPrecision(7)));
const option=(key,label)=>'<option value="'+esc(key)+'">'+esc(label)+'</option>';
const catalog=Object.entries(COMPARISONS);
const variants=(study,filter)=>Object.entries(COMPARISONS[study].variants)
  .filter(([variant])=>!filter || primarySource({study,variant})===filter);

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
    <p class="small">${first.denominator===null?
      'The published report provides the two summary measurements. This step recomputes their contrast.':
      'The report provides counts and denominators. Each rate is recalculated before the final comparison.'}
      Values are shown to seven significant digits.</p>
    <p>${esc(limits)}</p>
    <div class="actions"><button id="pc-save" class="btn primary">Save calculation</button>
      <a class="btn" id="pc-study" href="#research-labs/${esc(s.route)}">Methods and uncertainty</a></div>
    <details><summary>Evidence and method</summary>
      <p><a href="${esc(s.url)}" target="_blank" rel="noreferrer noopener">${esc(s.dataset)}</a> ·
        version ${esc(s.version)} · ${esc(s.credit)} · ${esc(s.license)}</p>
      <p class="small">Calculation ${esc(data.methodVersion)} · primary study entry ${esc(s.inventoryId)}</p>
      <p class="small" style="overflow-wrap:anywhere">Evidence SHA-256 <code>${s.evidenceSha256}</code></p>
      <p>Verification checks the distributed study report and the arithmetic shown above. The original signals, clinical records and training runs are outside this check.</p>
    </details>`;
}

export function renderPublicComparison(main,sourceId='') {
  const projectId=store.project.id;
  main.innerHTML=pageHead('Research / Reproducibility','Reproduce a published result',
    'Use the aggregate evidence installed with this release. Compare two measurements, inspect the calculation and save it in this project.',
    '<a class="btn" href="#overview/plan">Study plans</a><a class="btn" href="#library/bundle">Review bundle</a>')+
    `<section class="card">
      <div id="pc-context"></div>
      <div class="grid2">
        <label class="field">Comparison<select id="pc-method"></select></label>
        <label class="field">Condition<select id="pc-condition"></select></label>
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
  const choices=catalog.filter(([study])=>variants(study,sourceId).length);
  if (sourceId) el('context').innerHTML='<p>'+(choices.length?
    'Showing comparisons that use the selected primary source.':
    'This source has no supported calculation in the current release.')+
    ' <a href="#research-labs/reproduce">Browse all comparisons</a></p>';
  if (!choices.length) {
    method.closest('.grid2').hidden=true;
    method.disabled=condition.disabled=true;
    return;
  }
  method.innerHTML=choices.map(([id,s])=>option(id,s.title)).join('');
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
  method.onchange=()=>{
    condition.innerHTML=variants(method.value,sourceId).map(([id,label])=>option(id,label)).join('');
    return update();
  };
  condition.onchange=update;
  return method.onchange();
}
