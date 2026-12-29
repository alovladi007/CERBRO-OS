import {$,download,esc} from '../ui.mjs';
import {corkHourChoiceText} from '../../../lib/cork-hour-choice-evidence.mjs';
import {verifiedCorkHourChoice,corkHourChoiceDigest,corkHourComparison} from '../../../lib/cork-hour-choice.mjs';

const labels={lower:'Smallest difference',uniform:'Uniform-choice mean',upper:'Largest difference'};
const source='https://github.com/alovladi007/CERBRO-OS/blob/';
const number=x=>(x>0?'+':'')+x.toFixed(4);
const interval=span=>span.map(number).join(' to ');

// Use the same axis for both recordings and the shuffle, across all views.
function track(label,series,color,position) {
  const line=(range,width)=>`<line y1="14" y2="14" x1="${position(range[0])}" x2="${position(range[1])}"
    stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;
  const values=series.choice95?
    `Full range <strong>${interval(series.range)}</strong> · Central 95% of choices <strong>${interval(series.choice95)}</strong><br>
    Probability of a zero or negative group mean under uniform choice <strong>${esc(series.nonpositive)}</strong>`:
    `95% infant bootstrap interval <strong>${interval(series.bootstrap95)}</strong>`;
  return `<div style="margin:14px 0">
    <div class="inline" style="justify-content:space-between"><strong>${label}</strong>
      <span>${series.choice95?'Uniform mean':'Estimate'} <strong>${number(series.value)}</strong></span></div>
    <svg style="display:block" aria-hidden="true" width="100%" height="28">
      <line x2="100%" y1="14" y2="14" stroke="currentColor" opacity=".12"/>
      <line x1="${position(0)}" x2="${position(0)}" y1="0" y2="28" stroke="currentColor" stroke-dasharray="3 2"/>
      ${series.range?line(series.range,2):''}${line(series.choice95||series.bootstrap95,8)}
      <circle cx="${position(series.value)}" cy="14" r="6" fill="var(--bg-elev)" stroke="${color}" stroke-width="3"/>
    </svg>
    <div class="small">${values}</div></div>`;
}

function chart(r,data,choices,rule) {
  const extent=[0,...[r.observed,r.shuffled].flatMap(side=>Object.keys(labels).flatMap(key=>
    [side[key].value,...side[key].bootstrap95]))];
  const lo=Math.min(...extent),hi=Math.max(...extent);
  const position=x=>(5+90*(x-lo)/(hi-lo)).toFixed(4)+'%';
  const explanation=choices?
    'Each hour has equal probability within its grade group and infant. Thin lines cover every allowed choice. Thick lines show the central 95% under this assumption. Circles show the means. These probabilities describe hour selection and are not significance tests.':
    'The 10,000 draws resample whole infants, keeping each infant’s hours together. Thick lines show the 95% bootstrap intervals for the selected rule. Circles show the estimates from all 16 infants.';
  return `<figure style="margin:12px 0">
    <figcaption><strong>${choices?'Change the hours, keep the infants':labels[rule]+' for each infant'}</strong>
    · Pairs per minute. The dashed line marks zero.</figcaption>
    ${track('Recorded order',data.observed,'var(--accent)',position)}
    ${track('Within-minute shuffle',data.shuffled,'var(--ink-2)',position)}
    <p class="small muted">${explanation}</p></figure>`;
}

export async function mountHourChoice(root,parent) {
  const r=await verifiedCorkHourChoice(corkHourChoiceText,parent);
  const {observed,shuffled}=r,paired=parent.sensitivity.paired;
  const minimum=observed.lower,control=shuffled.uniform;
  const earlier=paired.support.grade1.hours+paired.support.grades23.hours;
  const selected=r.selectedMinutes.toLocaleString('en-US');
  root.innerHTML=`<div class="eyebrow">Follow-up · Same ${r.pairedPeople} paired infants</div>
    <h2>Could choosing a different hour erase the difference?</h2>
    <p id="cork-choice-primary"><strong>Every allowed choice kept the group mean positive.</strong>
      The smallest difference was <strong>${number(minimum.value)} adjacent pairs per minute</strong>
      (95% infant bootstrap interval ${interval(minimum.bootstrap95)}). This describes the group average.
      Individual infants may differ.</p>
    <p>The earlier paired comparison averaged ${earlier} eligible hours and found
      ${number(paired.measures.observed.difference.value)} pairs per minute.
      Here each infant contributes one complete hour per side, giving ${r.selectedHours} hours
      (${selected} minutes) per selection. We subtract grade 1 from grades 2–3 within each infant,
      then weight all infants equally.</p>
    <div class="form-grid">
      <label class="field" style="grid-template-columns:minmax(0,1fr)">What varies?
        <select id="cork-choice-view" aria-controls="cork-choice-chart cork-choice-reproduce">
          <option value="choices">Hours within infants</option>
          <option value="infants">Infants in the sample</option>
        </select></label>
      <label class="field" style="grid-template-columns:minmax(0,1fr)">Selection rule
        <select id="cork-choice-rule" aria-controls="cork-choice-chart cork-choice-reproduce">
          <option value="all">All hour choices</option>
          ${Object.entries(labels).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}
        </select></label></div>
    <p role="status" class="small" id="cork-choice-status"></p>
    <div id="cork-choice-chart"></div>
    <p><strong>Why check the shuffled mean?</strong> Choosing the smallest or largest difference can
      move even shuffled values away from zero. The control uses the uniform-choice mean after one
      shuffle within each minute on the same hours. Its estimate was ${number(control.value)}
      (95% infant interval ${interval(control.bootstrap95)}), compatible with zero.
      The extreme choices may involve different hours.</p>
    <p class="small muted">This follow-up reuses selected excerpts from one unit. It cannot recover missing signal,
      explain the grades, measure suppression or guide care.</p>
    <details id="cork-choice-details"><summary>How we checked the choices</summary>
      <p>All 60 minutes had to pass the original checks. We counted every combination of complete
        hours, retaining ties. We checked the extremes against the smallest and largest differences
        for each infant. The uniform mean gives all available hours equal weight within each side
        and infant. The original selection process is unknown.</p>
      <p>Two offline runs reproduced the same group receipt. The browser verifies its bytes,
        checks the original aggregate and reconciles the published counts and bounds.
        It has no individual hour records to recalculate these estimates.</p>
      <p>${esc(r.source)} <a href="https://doi.org/${r.doi}" target="_blank" rel="noopener noreferrer">Version ${r.version}</a>
        · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">${r.license}</a>.
        This comparison derives group ranges and intervals from those measurements.</p>
      <p><a href="${source}${r.protocol}/docs/CORK-HOUR-CHOICE-PLAN.md" target="_blank" rel="noopener noreferrer">Frozen plan</a>
        · <a href="${source}1f4a7b33324d1e2ad452b7fb941be5cc3093e12e/scripts/cork_hour_choice.py" target="_blank" rel="noopener noreferrer">Offline calculation</a></p>
      <p>Export SHA-256 <code class="review-digest">${corkHourChoiceDigest}</code></p>
    </details>
    <div class="actions"><a class="btn" id="cork-choice-reproduce"></a>
      <button class="btn" type="button" id="cork-choice-export">Export hour-choice JSON</button></div>`;
  const el=id=>$('#cork-choice-'+id,root);
  const view=el('view'),rule=el('rule');
  function refresh() {
    const choices=view.value==='choices';
    rule.disabled=choices;
    rule.options[0].disabled=!choices;
    if(choices) rule.value='all';
    else if(rule.value==='all' || !rule.value) rule.value='lower';
    const data=corkHourComparison(r,view.value,choices?'lower':rule.value);
    // The all-choices chart marks the two uniform means. The extremes can use
    // different hours across conditions, so compare them to the recorded mean.
    const variant=choices||rule.value==='uniform'?'uniform':rule.value==='lower'?'minimum':'maximum';
    el('reproduce').href='#research-labs/reproduce/cork/corkChoices/'+variant;
    el('reproduce').textContent=variant==='uniform'?'Reproduce mean vs shuffle':'Reproduce '+variant+' vs mean';
    el('status').textContent=choices?'All choices in the same 16 infants · Mean '+number(data.observed.value):
      labels[rule.value]+' · Recorded difference '+number(data.observed.value)+' · 95% infant interval '+interval(data.observed.bootstrap95);
    el('chart').innerHTML=chart(r,data,choices,rule.value);
  }
  view.onchange=rule.onchange=refresh;
  el('export').onclick=()=>download('Cerebro-Cork-Hour-Choice.json',corkHourChoiceText);
  refresh();
}
