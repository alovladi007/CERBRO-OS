import { $, esc, metric, notice, pageHead, table, download } from '../ui.mjs';
import { evidence as e } from '../../../lib/emn2.mjs';

const pct = x => (100*x).toFixed(1)+'%';
const names = { spectral:'EEG power', cardiac:'Heart-rate variability', combined:'EEG + cardiac',
  quality:'Recording quality', covariance:'EEG covariance', primary:'Pz summary' };
const sets = [
  ['Pz summary', [{...e.primary,model:'primary'}], 'Five bands from the deposited Pz table. Four people had study flags and one lacked a complete Pz pair.'],
  ['Five raw channels', e.raw, 'The quality-only control matched EEG power. Both sessions needed at least 15 usable windows across all five channels.'],
  ['Raw EEG + cardiac', e.matched, 'Includes people who passed both the five-channel screen and the cardiac completeness check.'],
  ['Three positions', e.sensitivity.raw, 'Post hoc check using positions 2, 3 and 5 with independent window rejection. Scalp locations are unconfirmed.'],
  ['Three positions + cardiac', e.sensitivity.matched, 'Post hoc analysis with paired cardiac measurements.'],
  ['Pz + cardiac', e.summaryFusion.matched, 'Post hoc comparison. Adding EEG did not improve on heart-rate variability alone.']
];

function intervalPlot(rows) {
  const x = v => 190 + 430*v;
  const bottom = 44*rows.length+15;
  return `<svg style="display:block;max-width:780px;margin:12px auto" role="img" aria-label="Balanced accuracy and participant bootstrap intervals. The dashed reference is 50 percent." viewBox="0 0 700 ${bottom+35}" width="100%">
    ${[0,.25,.5,.75,1].map(v=>`<path d="M${x(v)} 6V${bottom}" stroke="currentColor" opacity="${v === .5 ? .7 : .13}" stroke-dasharray="${v===.5?'4 4':'none'}"/>
      <text text-anchor="middle" fill="currentColor" x="${x(v)}" y="${bottom+22}">${100*v}%</text>`).join('')}
    ${rows.map((r,i)=>`<g transform="translate(0 ${28+i*44})" fill="currentColor">
      <text y="5">${names[r.model]}</text><path d="M${x(r.bootstrap95[0])} 0H${x(r.bootstrap95[1])}" stroke="currentColor" stroke-width="3"/>
      <circle cx="${x(r.balancedAccuracy)}" r="6"/><text x="696" text-anchor="end" y="5">${pct(r.balancedAccuracy)}</text></g>`).join('')}
  </svg>`;
}

export function renderHuman(main) {
  main.innerHTML = pageHead('Neural Signal Reliability Lab','Human EEG evidence',
    'Can a model tell whether a resting recording came before or after a meditation session?')
    + '<p><a href="#research-labs">All laboratories</a></p>'
    + notice('Single-study research result. No timing model reached statistical significance after correction for 15 tests. Independent replication is pending.','warn')
    + `<section class="card"><div class="eyebrow">EMN-2 · Participant holdout</div>
    <div class="grid3">${metric('Pz accuracy',pct(e.primary.balancedAccuracy),'50% constant baseline')}
      ${metric('Raw recordings',e.files,'40 people, two sessions each')}
      ${metric('Five-channel pairs',e.raw[0].participants,'36 eligible before window checks')}</div>
    <h2>Compare models on the same people</h2>
    <label class="field">Analysis<select id="eeg-analysis">${sets.map(([name],i)=>`<option value="${i}">${name}</option>`).join('')}</select></label>
    <div id="eeg-panel" aria-live="polite"></div>
    <p class="small">The dashed line marks 50%. Intervals resample people with predictions fixed. Each label swap refits the model. Adjusted p covers all 15 timing tests. Samples differ across analyses.</p></section>
    <section class="card"><h2>Did the two groups change differently?</h2>
    <p>These tests compare the average change in Pz power between the stimulation and sham groups. Group differences can coexist with poor individual prediction.</p>
    ${table(['Band','Difference in change (dB)','F (1, 33)','p','Holm p · 6 bands'],
      e.interactions.map(r=>[esc(r.band),r.difference.toFixed(3),r.f.toFixed(3),r.p.toFixed(4),r.holmP.toFixed(4)]),{numeric:[1,2,3,4]})}
    <p>No band cleared 0.05 after adjustment across the six comparisons.</p></section>
    <section class="card"><h2>Source and quality checks</h2>
    <p>All ${e.files} files passed checksum checks. Of ${e.allFiles.windows.toLocaleString('en-US')} complete four-second windows, ${e.allFiles.retained.toLocaleString('en-US')} passed the five-channel screen. The model used ${e.analyzed.retained.toLocaleString('en-US')} windows aggregated into paired recordings.</p>
    <details><summary>Inspect channel retention and methods</summary>
    <p>These headerless recordings use positional labels. The individual-channel checks count people with at least 15 usable windows in both sessions.</p>
    ${table(['Export position','1','2','3','4','5'],[['People retained',...e.sensitivity.pairsByPosition]])}
    <p>Each model held out both sessions of one person together. Training participants determined feature scaling and the ridge fit. Recording order, breathing and artifacts may influence timing.</p></details>
    <p><a href="https://doi.org/10.5683/SP3/EM7LQJ" target="_blank" rel="noopener noreferrer">Frewen et al. · EMN-2 · Borealis V2 · CC0</a></p>
    <button class="btn primary" id="eeg-download">Export aggregate evidence</button></section>`;
  const select = $('#eeg-analysis',main);
  function draw() {
    const [,rows,note] = sets[select.selectedIndex];
    $('#eeg-panel',main).innerHTML = `<p><strong>${rows[0].participants} participants.</strong> ${note}</p>`
      + intervalPlot(rows)
      + table(['Model','95% interval','Correct before','Correct after','Swap p','Adjusted p'],
        rows.map(r=>[names[r.model],r.bootstrap95.map(pct).join(' – '),r.confusion[0][0],r.confusion[1][1],
          r.swapP.toFixed(4),r.allTimingHolmP.toFixed(4)]),{numeric:[2,3,4,5]});
  }
  select.onchange=draw;
  draw();
  $('#eeg-download',main).onclick=()=>download('CERBRO-OS-Human-EEG-Evidence.json',JSON.stringify(e,null,2));
}
