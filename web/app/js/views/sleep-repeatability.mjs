import {$,download,notice} from '../ui.mjs';
import {repeatabilityComparison,sleepRepeatabilityDigest,verifiedSleepRepeatability}
  from '../../../lib/sleep-repeatability.mjs';
import {sleepRepeatabilityText} from '../../../lib/sleep-repeatability-evidence.mjs';

const options={
  observed:'Observed stage mix',
  lower:'Equal stages · lower bound',
  upper:'Equal stages · upper bound'
};
const number=(value,signed=false)=>(value<0?'−':signed && value>0?'+':'')+Math.abs(value).toFixed(2);
const interval=row=>row.interval.map(x=>number(x,true)).join(' to ');

function chart(r,basis,group){
  // Keep the same scale when the comparison changes.
  const limits=['observed','lower','upper'].flatMap(k=>
    Object.values(repeatabilityComparison(r,k)).flatMap(item=>[item.estimate,...item.interval]));
  const lo=2*Math.floor(Math.min(0,...limits)/2), hi=2*Math.ceil(Math.max(0,...limits)/2);
  const x=value=>100*(value-lo)/(hi-lo)+'%';
  function row(label,m,signed=false){
    return `<div style="margin-top:12px"><strong>${label} · ${number(m.estimate,signed)}</strong>
      <span class="small muted">(95% interval ${signed?interval(m):m.interval.map(v=>number(v)).join(' to ')})</span>
      <svg style="display:block" width="100%" height="22" aria-hidden="true">
        <line x1="0" x2="100%" y1="11" y2="11" stroke="currentColor" opacity=".2"/>
        <line x1="${x(0)}" x2="${x(0)}" y1="0" y2="22" stroke="currentColor" stroke-dasharray="3 2"/>
        <line x1="${x(m.interval[0])}" x2="${x(m.interval[1])}" y1="11" y2="11" stroke="var(--accent)" stroke-width="4"/>
        <circle cx="${x(m.estimate)}" cy="11" r="6" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="1.5"/>
      </svg></div>`;
  }
  const first=basis==='observed'?'':basis==='lower'?' · upper bound':' · lower bound';
  const other=basis==='observed'?'':basis==='lower'?' · lower bound':' · upper bound';
  return `<figure style="margin:16px 0;max-width:760px">
    <figcaption><strong>${options[basis]}</strong><br>Percentage points with 95% participant bootstrap intervals. The dashed line marks zero.</figcaption>
    ${row('Same person'+first,group.matched)}
    ${row('Different people'+other,group.mismatched)}
    ${row('Difference'+other,group.contrast,true)}
    <div class="small muted" aria-hidden="true" style="display:flex;justify-content:space-between">
    ${[0,1,2,3,4].map(i=>'<span>'+Number((lo+i*(hi-lo)/4).toFixed(1))+'</span>').join('')}</div>
  </figure>`;
}

function interpretation(r,basis){
  const s=r.standardized,d=r.deletion;
  if(basis==='observed')return `<p>The estimated gap was smaller within a person. The interval for the difference spans zero,
    so the direction remains uncertain.</p>
    <p class="small muted">Leaving one participant out at a time gave a positive difference in ${d.positive} of ${d.omissions}
    checks, ranging from ${number(d.minimum,true)} to ${number(d.maximum,true)} points. Resampling all participants allows several
    pairs to be absent at once.</p>`;
  return `<p>Give each reference stage one fifth of the weight. Recall was observable in
    <strong>${s.supportedNightStages} of ${s.nightStages}</strong> recording-stage combinations and on both recordings in
    ${s.supportedPairedStages} of ${s.pairedStages} person-stage combinations. An absent stage can have any recall from 0% to 100%.</p>
    <p>This gives a difference bounded by <strong>${number(s.contrastLower.estimate,true)} to ${number(s.contrastUpper.estimate,true)}
    points</strong>. ${basis==='lower'?'The lower bound subtracts the largest same-person gap from the smallest different-person gap.':
      'The upper bound subtracts the smallest same-person gap from the largest different-person gap.'}</p>
    <p class="small muted">Those bounds describe missing stage information. Each bootstrap interval belongs to one endpoint.
    The lower endpoint’s interval spans zero. The intervals have no simultaneous coverage guarantee.</p>`;
}

function layout(r){
  return `<div class="eyebrow">Sleep Telemetry · secondary analysis</div>
    <h2>How similar were the two recordings?</h2>
    <p>The same EEG and eye movement classifier matched technician ratings on
    ${r.agreements.toLocaleString('en-US')} of ${r.retained.toLocaleString('en-US')} epochs.
    Here we compare each recording’s agreement rate with another recording’s rate, taking the absolute gap.</p>
    <p>We used the same ${r.nights} recordings to form ${r.matchedPairs} same-person pairs and ${r.mismatchedPairs} different-person pairs.
    These comparisons share recordings. This section always uses full recordings, regardless of the window selected above.</p>
    <label class="field" style="grid-template-columns:minmax(0,1fr)">Comparison basis<select id="repeat-basis"
      style="min-width:0;max-width:100%" aria-controls="repeat-results">
      ${Object.entries(options).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')}
    </select></label>
    <p class="small muted">The difference subtracts the same-person gap from the different-person gap.
    Positive values mean closer agreement rates within a person.</p>
    <div id="repeat-results"></div><p class="sr-only" id="repeat-status" role="status"></p>
    <details id="repeat-design"><summary>How the pairs and intervals were checked</summary>
      <p>Each participant contributed two recordings. For the different-person comparison we paired each recording
      with the opposite recording slot from the other ${r.people-1} people. These links give no extra participants.
      The slot order has no directional interpretation.</p>
      <p>All ${r.bootstrap.draws.toLocaleString('en-US')} resamples kept each participant’s recordings together.
      Copies of the same participant could never enter a different-person pair. We used unrounded values throughout.
      The differences have their own paired intervals.</p>
      <p>Two recordings cannot separate scoring changes, stage mix, recording conditions or personal characteristics.
      The analysis concerns retained epochs in one study. It cannot establish a treatment effect or clinical performance.</p>
      <p>The offline operator reproduced the original checkpoint receipt. This page verifies the group report and
      linked counts. Recomputing the intervals requires private inputs.</p>
      <p><a target="_blank" rel="noopener noreferrer" href="https://github.com/alovladi007/CERBRO-OS/blob/8ff50b1d44b45436d494d16c757b6a7b4fd3e29f/docs/SLEEP-REPEATABILITY-RESULTS.md">Results and methods</a></p>
      <p class="small">Aggregate SHA-256 <code class="review-digest">${sleepRepeatabilityDigest}</code></p>
    </details>
    <div class="actions"><button class="btn" type="button" id="repeat-export">Export paired results JSON</button></div>
    <section id="sleep-coverage" style="border-top:1px solid var(--line);margin-top:20px;padding-top:20px"></section>`;
}

export async function mountSleepRepeatability(panel){
  const r=await verifiedSleepRepeatability();
  panel.innerHTML=layout(r);
  const select=$('#repeat-basis',panel), results=$('#repeat-results',panel);
  function update(){
    try {
      const basis=select.value,group=repeatabilityComparison(r,basis);
      results.innerHTML=chart(r,basis,group)+interpretation(r,basis)+
        `<p><a id="repeat-reproduce" href="#research-labs/reproduce/telemetry/sleepRepeat/${basis}">Recalculate the difference in gaps · ${options[basis]}</a></p>`;
      $('#repeat-status',panel).textContent=options[basis]+'. Difference '+number(group.contrast.estimate,true)+
        ' points. 95% interval '+interval(group.contrast)+' points.';
    } catch {
      panel.innerHTML=notice('This paired comparison is unavailable. Reopen a complete release.','warn');
    }
  }
  $('#repeat-export',panel).onclick=()=>download('Cerebro-Sleep-Repeatability.json',sleepRepeatabilityText);
  select.onchange=update;
  update();
  const coverage=$('#sleep-coverage',panel);
  if(coverage)import('./sleep-coverage.mjs').then(m=>m.mountSleepCoverage(coverage)).catch(()=>{
    coverage.innerHTML=notice('Coverage results could not be verified. The paired comparison remains available.','warn');
  });
}
