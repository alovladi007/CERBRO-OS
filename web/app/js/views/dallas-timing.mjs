import { $, download, notice, table } from '../ui.mjs';
import { dallasOutcomes } from '../../../lib/dallas-forecast.mjs';
import { dallasTimingDigest, dallasTimingLinks, timingChoices } from '../../../lib/dallas-timing.mjs';

const signed=x=>(x>0?'+':'')+x.toFixed(6).replace('-','−');
const interval=pair=>pair.map(signed).join(' to ');
const link=(id,label)=>`<a href="${dallasTimingLinks[id]}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const comparisonIds=Object.keys(timingChoices);
const explanation={
  ownMinusMismatched:'Both calculations use later visit times. Matching each interval to its owner is the only change.',
  mismatchedMinusIssued:'This replaces the 4.5-year horizon with the later distribution of intervals, without matching each interval to its owner.',
  ownMinusIssued:'This combines the change in the distribution of intervals and the effect of matching each interval to its owner.'
};
const numbers=(label,titles,rows)=>table(titles,rows,{numeric:titles.slice(1).map((_,i)=>i+1)})
  .replace('<div class="table-wrap">',`<div class="table-wrap" tabindex="0" role="region" aria-label="${label}">`);

// Each outcome has a fixed, symmetric scale across selections. Tables supply the text equivalent.
function timingChart({key,choice,row}) {
  const limit=key==='H' ? 0.02 : 0.2;
  const x=n=>170+140*n/limit;
  const rows=comparisonIds.map((id,i)=>{
    const selected=choice===id;
    const {difference,ci95:[lo,hi]}=row.contrasts[id];
    return `<g transform="translate(0,${i*53})">
      <text x="12" y="14" font-weight="${selected?700:400}">${timingChoices[id]}${selected?' · selected':''}</text>
      <path d="M30 32H310" stroke="var(--line-strong)"/>
      <path d="M170 21v22" stroke="currentColor" stroke-dasharray="3 2"/>
      <g fill="var(--${selected?'accent':'chart-2'})" stroke="var(--${selected?'accent':'chart-2'})">
        <path d="M${x(lo)} 32H${x(hi)} M${x(lo)} 26v12 M${x(hi)} 26v12" stroke-width="${selected?3:2}"/>
        <circle cx="${x(difference)}" cy="32" r="${selected?5:3.5}" stroke="var(--bg-elev)"/>
      </g></g>`;
  }).join('');
  return `<svg width="100%" viewBox="0 0 340 170" fill="currentColor" font-size="12" aria-hidden="true" focusable="false">
    ${rows}
    <g text-anchor="middle"><text x="30" y="164">−${limit}</text><text x="170" y="164">0</text>
      <text x="310" y="164">+${limit}</text></g>
  </svg>`;
}

export function timingPanels(review) {
  const {key,choice,row,contrast,design,primary}=review;
  const label=timingChoices[choice],outcome=dallasOutcomes[key],loss=row.lossMinusPersistence;
  const variant=key+({ownMinusMismatched:'match',mismatchedMinusIssued:'distribution',ownMinusIssued:'total'})[choice];
  const role=primary?'Primary timing question':'Descriptive timing comparison';
  const value=signed(contrast.difference),range=interval(contrast.ci95);
  const interpretation=contrast.ci95[0]>0?
    'Other people’s intervals increased apparent recall error relative to the issued horizon. The interval is above zero. This descriptive result has no adjustment for multiple comparisons.':
    'The interval spans zero. These data leave the direction uncertain and cannot establish equal errors.';
  const body=`<p class="eyebrow">${role} · ${outcome}</p>
    <div class="grid2 fc-grid"><div>
      <h3>${label}</h3>
      <p><strong class="result-big" id="dt-estimate">${value}</strong><br>${row.unit}</p>
      <p>Paired 95% interval<br><strong id="dt-ci">${range}</strong></p>
      <p>${explanation[choice]} ${interpretation}</p>
    </div><div>
      ${timingChart(review)}
      <p class="small muted">Dots show differences in mean absolute error. Bars show 95% bootstrap intervals.
        The dashed marks indicate equal error. A negative difference favors the first timing choice.</p>
    </div></div>
    <p id="dt-support"><strong>${row.observedWithInterval} of ${design.issued} people</strong> had this outcome and a recorded interval.
      Median follow-up was ${row.publishedMedianYears} years. We excluded ${row.missing} missing outcomes.
      The control uses ${row.orderedAssignments.toLocaleString('en-US')} ordered pairs of distinct people. These pairs share participants.</p>
    <div class="actions"><a class="btn small" id="dt-reproduce"
      href="#research-labs/reproduce/dallas/visitTiming/${variant}">Reproduce this comparison</a>
      <span class="small muted">Subtracting the published six-decimal errors can change the last digit.</span></div>
    <details id="dt-tables"><summary>Compare all three horizons in ${row.unit}</summary>
      <p>Each row subtracts the absolute error of carrying the last measurement forward. Negative values favor the fitted rate.</p>
      ${numbers('Mean error relative to persistence',['Horizon','Error minus persistence'],[
        ['Issued · '+design.nominalYears+' years',signed(loss.issued)],['Own interval · hindsight',signed(loss.own)],
        ['Other intervals · hindsight',signed(loss.mismatched)]])}
      <p>Persistence gives the same prediction at every horizon, so its error cancels in these comparisons.</p>
      ${numbers('Paired differences by timing contrast',['First minus second','Difference','Paired 95% interval'],
        comparisonIds.map(id=>[timingChoices[id],signed(row.contrasts[id].difference),interval(row.contrasts[id].ci95)]))}
      <p class="small">The first two differences sum to the third before rounding. Six-decimal rounding can change the sum by 0.000001.
        Interval endpoints cannot be added.</p>
    </details>`;
  const status=`${outcome}. ${role}. ${label}. ${value} ${row.unit}. Paired 95% interval ${range}. ${row.observed} of ${design.issued} people.`;
  return {body,status};
}

export function timingSection(evidence) {
  const {design:d,checks}=evidence.report;
  return `<section class="card" id="dt-review" aria-labelledby="dt-title">
    <div class="eyebrow">Timing sensitivity · Same Dallas cohort · Hindsight</div>
    <h2 id="dt-title">Did matching follow-up times change apparent error?</h2>
    <p><strong>Only the ${d.nominalYears}-year horizon was available at issue.</strong> After follow-up, we applied the same
      annual rates to each person’s actual interval and to every other observed person’s interval in turn.
      These checks leave the issued forecasts unchanged.</p>
    <div class="grid2 fc-grid">
      <label class="field">Timing outcome
        <select id="dt-outcome" aria-controls="dt-results">
          ${['H','C'].map(id=>`<option value="${id}">${dallasOutcomes[id]}</option>`).join('')}
        </select>
      </label>
      <label class="field">Compare follow-up intervals
        <select id="dt-contrast" aria-controls="dt-results">
          ${comparisonIds.map(id=>`<option value="${id}">${timingChoices[id]}</option>`).join('')}
        </select>
      </label>
    </div>
    <div id="dt-results"></div>
    <span class="sr-only" role="status" id="dt-status" aria-atomic="true"></span>
    <p class="small">Both outcomes were available for ${d.bothObserved} people. Here each outcome uses all its observed visits.
      Irregular follow-up, selective return, repeated testing, scanner changes and unknown review dates limit interpretation.
      This single-site check cannot establish a causal effect or guide care.</p>
    <details id="dt-methods"><summary>How we tested timing and checked the results</summary>
      <p>Age, recall and MRI at the early visits informed the model. For each outcome we froze each person’s estimated annual
        rate before using later intervals. We applied that rate to each duration before limiting predicted values to the measurement range.</p>
      <p>The negative control breaks the personal match. Each person keeps their rate, starting value and later measurement.
        We substitute intervals from everyone else with that outcome, including tied values. Every donor and recipient has equal weight
        in the point estimate. This comparison cannot prove that the people were interchangeable.</p>
      <p>Each of ${d.bootstrap.draws.toLocaleString('en-US')} draws resampled ${d.development} development and ${d.issued} evaluation participants
        separately, keeping both outcomes together. We refit the model and weighted each pair by the product of its two participants’
        counts. Even repeated copies could never supply their own interval in the control. We took the 2.5th and 97.5th percentiles
        of the paired differences.</p>
      <p>Both earlier reports reproduced exactly. Independent calculations confirmed the estimates and first ${checks.independentRefitsAndPairSums}
        refits. Setting all intervals to ${d.nominalYears} years gave zero timing differences. The earlier results were known when we planned this analysis.</p>
      <p>${link('plan','Timing plan')} · ${link('method','Analysis code')} · ${link('results','Timing results and replay')}</p>
      <p class="small">Dallas Lifespan Brain Study participants and Park DC et al. · CC0 1.0<br>
        Report SHA-256<br><code class="review-digest">${dallasTimingDigest}</code></p>
    </details>
    <div class="actions"><button type="button" id="dt-reset" class="btn small">Restore MRI timing comparison</button>
      <button type="button" id="dt-export" class="btn small">Export timing JSON</button>
      <span class="small muted">Both outcomes · aggregate only</span></div>
  </section>`;
}

export function wireTiming(root,evidence) {
  const el=id=>$('#dt-'+id,root);
  function update() {
    const open=el('tables')?.open;
    try {
      const {body,status}=timingPanels(evidence.review(el('outcome').value,el('contrast').value));
      el('results').innerHTML=body;
      if(open) el('tables').open=true;
      el('status').textContent=status;
      el('export').disabled=false;
    } catch {
      el('export').disabled=true;
      const warning='Unavailable selection. Restore the MRI timing comparison.';
      el('results').innerHTML=notice(warning,'warn');
      el('status').textContent=warning;
    }
  }
  el('outcome').onchange=el('contrast').onchange=update;
  el('reset').onclick=()=>{
    el('outcome').value='H';
    el('contrast').value='ownMinusMismatched';
    update();
    el('outcome').focus();
  };
  el('export').onclick=()=>download('DALLAS-TIMING-RESULTS.json',evidence.text);
  update();
}
