import { $, download, esc, metric } from '../ui.mjs';
import { repeatReport } from '../../../lib/session-repeatability.mjs';

const pct=n=>(100*n).toFixed(2)+'%';
const count=n=>n.toLocaleString('en-US');
const base=repeatReport();
const cohort=base.repeated;

export const repeatPanel=`<section class="card" id="fc-repeatability" aria-labelledby="fc-repeat-title">
  <div class="eyebrow">Separate sensitivity analysis · Repeat sessions</div>
  <h2 id="fc-repeat-title">How similar were scans of the same person?</h2>
  <p>Only the 64-channel 3 T group had repeat sessions. We compared each person’s scans with one another, then compared scans from different people at the same center.</p>
  <div class="metrics">
    ${metric('People with repeats',cohort.people+' of '+base.participants,'One of four centers')}
    ${metric('Sessions analyzed',cohort.sessions+' of '+base.matchedSessions,'Full recordings')}
    ${metric('Same-person pairs',cohort.withinPairs,'Pairs of sessions')}
    ${metric('Different-person pairs',cohort.personPairs,count(cohort.crossPersonSessionPairs)+' session combinations')}
  </div>
  <div class="grid2 fc-grid">
    <label class="field">Connectivity measure
      <select id="fc-repeat-measure" aria-controls="fc-repeat-estimates">
        <option value="fmri">fMRI connectivity</option>
        <option value="eegImaginaryCoherency">EEG · imaginary coherency</option>
      </select>
    </label>
    <p class="small muted">The dot shows how much lower the mean squared difference was within a person. The line shows the 95% interval from 10,000 participant resamples.</p>
  </div>
  <div id="fc-repeat-estimates" aria-live="polite" aria-atomic="true"></div>
  <p class="verdict">Both atlases use the same 121 sessions. Similarity across repeat scans does not show that EEG can predict fMRI at another center.</p>
  <details id="fc-repeat-provenance">
    <summary>How we counted pairs and checked the data</summary>
    <p>${cohort.threeSessions} people had three sessions and ${cohort.twoSessions} for two. The ${base.singletonPeople} people with one session each contributed only to the coverage count. We gave each person equal weight in the first comparison and each distinct person pair equal weight in the second.</p>
    <p>To calculate the reduction, divide the within-person mean squared error (MSE) by the between-person MSE and subtract the ratio from one. Compare MSEs within a single measure. The intervals reflect sampling uncertainty at this center only.</p>
    <p>The EEG measure averages five frequency bands equally. The browser recalculates the ratios from aggregate errors. The offline analysis checked all 121 session matches, enumerated every pair and computed the intervals. It used processed connectomes and cannot assess raw scan alignment.</p>
    <p class="small">Derived from <a href="https://doi.org/${base.doi}" rel="noreferrer">Wirsich et al., Zenodo v1</a> under <a href="${base.licenseUrl}" rel="noreferrer">${esc(base.license)}</a>.
      <a href="${base.protocolUrl}" rel="noreferrer">Frozen protocol</a> · <a href="${base.reportUrl}" rel="noreferrer">Results and replay instructions</a></p>
  </details>
  <div class="actions"><button class="btn" type="button" id="fc-repeat-export">Export both measures</button>
    <span class="small muted">Aggregate results and source hashes · JSON</span></div>
</section>`;

function interval({conditional95:[lo,hi],contrast}) {
  // The same percentage scale applies to all four estimates. Text carries the exact numbers.
  const x=v=>12+296*v;
  return `<svg viewBox="0 0 320 51" width="100%" aria-hidden="true" focusable="false">
    <path d="M12 15H308" stroke="var(--line-strong)" stroke-width="2"/>
    ${[0,.25,.5,.75,1].map(v=>`<path d="M${x(v)} 9v12" stroke="var(--muted)" opacity=".65"/>
      <text x="${x(v)}" y="39" text-anchor="${v===0?'start':v===1?'end':'middle'}" fill="var(--muted)" font-size="11">${v*100}%</text>`).join('')}
    <path d="M${x(lo)} 15H${x(hi)}" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/>
    <circle cx="${x(contrast)}" cy="15" r="6.5" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="2"/>
  </svg>`;
}

export function estimates(report) {
  const key=report.selectedMeasure;
  return `<div class="grid2">${report.results.map(row=>{
    const v=row[key];
    return `<div><h3>${esc(row.name)} · ${row.regions} regions · ${count(row.edges)} edges</h3>
      <div class="result-big">${pct(v.contrast)} <small>lower within a person</small></div>
      <p class="small">95% interval ${v.conditional95.map(pct).join(' to ')}</p>
      ${interval(v)}
      <div class="fc-key"><span>Within-person MSE</span><b>${v.withinMse.toFixed(8)}</b></div>
      <div class="fc-key"><span>Between-person MSE</span><b>${v.betweenMse.toFixed(8)}</b></div>
    </div>`;
  }).join('')}</div>`;
}

export function attachRepeatability(main) {
  const select=$('#fc-repeat-measure',main);
  const render=()=>{
    const report=repeatReport(select.value);
    $('#fc-repeat-estimates',main).innerHTML=estimates(report);
    $('#fc-repeat-export',main).onclick=()=>download('Cerebro-Session-Repeatability.json',JSON.stringify(report,null,2));
  };
  select.onchange=render;
  render();
}
