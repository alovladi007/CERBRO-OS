import {$,download,esc,metric,notice} from '../ui.mjs';
import {distanceComparison,distanceLinks,distanceMethods,distanceScenarios,sessionDistanceDigest,
  verifiedSessionDistance} from '../../../lib/session-distance.mjs';

const fixed=(v,n=9)=>v.toFixed(n).replace('-','−');
const percent=v=>(v>0?'+':'')+fixed(v*100,3)+'%';
const range=(ci,formatter=v=>fixed(v))=>ci.map(formatter).join(' to ');
const integer=v=>v.toLocaleString('en-US');
const link=(url,label)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
const pass=ok=>ok?'Passed':'Did not pass';
const credit=v=>Number.isInteger(v)?String(v):fixed(v,2);

// All six MSE intervals share a fixed axis. The whiskers belong to the MSE,
// not to a gain against the selected reference. Values also appear as text.
function errorChart({row,baseline}) {
  const x=value=>(10+300*value/.04).toFixed(3);
  return `<h3>Mean squared prediction error</h3>
    ${Object.entries(distanceMethods).map(([method,name])=>{
      const value=row.metrics[method], bounds=row.conditional95[method];
      const color=method==='positionPlusEeg'?'accent':method===baseline?'chart-2':'muted';
      return `<div data-distance-method="${method}">
        <div class="fc-key"><span>${name}${method===baseline?' · baseline':''}</span><b>${fixed(value)}</b></div>
        <svg width="100%" viewBox="0 0 320 20" aria-hidden="true" focusable="false" style="display:block">
          <path d="M10 10H310" stroke="var(--line-strong)"/>
          <path d="M160 1V19" stroke="var(--line-strong)" stroke-dasharray="3 2"/>
          <path d="M${x(bounds[0])} 10H${x(bounds[1])} M${x(bounds[0])} 5v10 M${x(bounds[1])} 5v10"
            stroke="var(--${color})" stroke-width="2.2" fill="none" stroke-linecap="round"/>
          <circle cx="${x(value)}" cy="10" r="5.7" stroke="var(--bg-elev)" stroke-width="2" fill="var(--${color})"/>
        </svg><span class="small muted">95% interval ${range(bounds)}</span></div>`;
    }).join('')}
    <div class="fc-key muted" aria-hidden="true"><span>0</span><span>0.02</span><span>0.04</span></div>
    <p class="small">Lower is better. Dots show mean errors and lines show conditional intervals.
      Each person contributes equally.</p>`;
}

export function sessionPanels(analysis) {
  const {row,scenario,baseline,gain,interval,primary}=analysis;
  const {metrics:m,errorsAfterAddingEeg:e,largestPair:r,slopes:s}=row;
  const title=distanceMethods[baseline], sensitivity=scenario==='patternSensitivity';
  const qualifier=primary?'Primary comparison':sensitivity?'Pattern sensitivity':'Secondary baseline';
  const ci=interval?'Conditional 95% interval '+range(interval,percent):
    'Point estimate only. No gain interval was calculated for this baseline.';
  const meaning=sensitivity?
    'One minus correlation compares connection patterns after removing each map’s offset and positive scaling. EEG distances are averaged across five bands.':
    'The original squared distances give equal weight to all connections and to each of the five EEG bands.';
  const explanation=baseline==='position'?
    'Position only predicts the training mean for each of the three pair positions. This is the main test of added EEG information.':
    `Equal distance predicts one for every pair. Position alone also beats it, with a gain of ${percent(m.positionOverEqual)}.
      Beating this baseline does not show that EEG added value.`;
  const summary=`<div class="eyebrow">${qualifier} · ${distanceScenarios[scenario]}</div>
    <h3>Gain over ${title.toLowerCase()}</h3>
    <div class="result-big" id="sd-gain">${percent(gain)}</div>
    <p class="small">${ci}</p>
    <p>${gain<0?'Negative gain means higher error':'Positive gain means lower error'} for position plus EEG.</p>
    <p class="small">${explanation}</p><p class="small muted">${meaning}</p>`;
  const pairResults=`<h3>What changed when EEG was added to position?</h3>
    <div class="metrics">${metric('Lower error',e.lower+' of '+r.outOf,'People')}
      ${metric('Tied error',e.tied+' of '+r.outOf,'People')}
      ${metric('Higher error',e.higher+' of '+r.outOf,'People')}</div>
    <p>Subtracting the error with EEG from position-only error gave ${fixed(m.absoluteDifference)}
      (conditional 95% interval ${range(row.conditional95.absoluteDifference)}).</p>
    <div class="grid2 fc-grid"><div><h3>Largest-pair credit</h3>
      ${Object.entries(distanceMethods).map(([key,name])=>`<div class="fc-key">
        <span>${name}</span><b>${credit(r[key].credits)} / ${r.outOf}</b></div>`).join('')}
      <p class="small">Equal distance ties on all three pairs and gets one third per person.
        The other predictions and measured maxima had no ties.</p></div>
      <div><h3>Interpreting a tie in totals</h3>
      <p>Both fitted models picked the largest fMRI difference for ${r.position.credits} people.
        The totals do not show whether those were the same people. This ranking check is descriptive.</p>
      <p class="small muted">Mean fitted slope ${fixed(s.mean,6)} across overlapping folds.
        ${s.positive} positive, ${s.tied} tied with zero, ${s.negative} negative.</p></div></div>`;
  return {summary,errors:errorChart(analysis),pairResults,status:
    `${qualifier}. ${distanceScenarios[scenario]}. Gain over ${title} ${percent(gain)}. ${ci} ${e.lower} people had lower error after adding EEG to position.`};
}

function studyBody(r) {
  const {coverage:c,permutation:p,primary:a,screen}=r;
  const positionGain=percent(a.metrics.gain);
  return `<div class="eyebrow">Separate study · Desikan · 3 T and 64 channels</div>
    <h2>Can EEG predict which scans differ most in fMRI?</h2>
    <p>We held out one person at a time and compared all three pairs of their repeat scans.
      Adding EEG to a baseline that knew the session positions gave a gain of <strong>${positionGain}</strong>.
      Error increased on average. The 95% interval includes zero.</p>
    <p class="small">This study uses the same released scans. Its controls are independent of the atlas
      and center choices above. Unlike the signed comparison, it asks how much connectivity changed
      across the whole map, regardless of direction.</p>
    <div class="grid2 fc-grid">
      <label class="field">Distance measure<select id="sd-measure" aria-controls="sd-summary sd-errors sd-pairs">
        <option value="primary">Mean squared distance</option>
        <option value="patternSensitivity">Correlation distance</option></select></label>
      <label class="field">Compare position plus EEG with<select id="sd-baseline" aria-controls="sd-summary sd-errors">
        <option value="position">Position only</option><option value="equal">Equal distance</option></select></label>
    </div>
    <div class="grid2 fc-grid"><div id="sd-summary"></div><div id="sd-errors"></div></div>
    <p class="sr-only" id="sd-status" role="status"></p>
    <details id="sd-ranking"><summary>Changes in prediction error and largest-pair scores</summary>
      <div id="sd-pairs"></div></details>
    <h3>Fixed primary checks · ${pass(screen.passed)}</h3>
    <p>We reassigned intact EEG triples across people, preserving session positions, and refitted every fold.
      <strong>${integer(p.atLeast)} of ${integer(p.draws)}</strong> shuffled gains were at least as high
      as the observed primary gain. The adjusted upper tail fraction was ${fixed(p.upperTail,5)}.</p>
    <div class="metrics" id="sd-screen">
      ${metric('Beat equal distance',pass(screen.beatsEqual),percent(a.metrics.eegOverEqual)+' gain')}
      ${metric('Positive lower endpoint',pass(screen.positiveLowerBound),percent(a.conditional95.gain[0])+' vs position')}
      ${metric('Upper tail at most 0.05',pass(screen.permutation),fixed(p.upperTail,5)+' after adding one')}</div>
    <p class="small">All three checks were required. No shuffle test was planned for the correlation-distance analysis.</p>
    <details id="sd-methods"><summary>Who contributed and how the test worked</summary>
      <p>Two readers agreed on ${c.sessions} sessions from ${c.people} people. Three people had two scans
        and contributed only to the earlier measurement check. The other ${c.triplets} had three paired sessions
        each. Their ${c.dependentPairs} comparisons reuse ${c.pairedSessions} scans. Each person supplied pairs
        1–2, 1–3 and 2–3. These positions do not establish scan dates or elapsed time.</p>
      <p>We divided the three fMRI distances by their within-person mean and separately did the same
        for EEG. One represents a typical distance for that person. We used 2,278 connections over
        68 regions and five EEG imaginary-coherency bands. A single slope fitted on the other
        ${c.peoplePerTrainingFold} people adjusted each position mean using the held person's EEG departure
        from its training mean. All three EEG sessions were available. Held fMRI was used only for scoring.</p>
      <p>Gain is one minus the ratio of mean errors. We resampled ${c.triplets} people ${integer(r.bootstrap.draws)}
        times, keeping sessions together and removing all copies of a held person before fitting.
        The intervals condition on one acquisition group. The shuffle test assumes exchangeable people.
        Shuffled gains averaged ${percent(p.mean)} with median ${percent(p.quantiles[1])}
        and central 95% range ${percent(p.quantiles[0])} to ${percent(p.quantiles[2])}.
        The tail fraction adds one to both the count and the number of shuffles.</p>
      <p>Two independent runs produced identical aggregate bytes. This browser verifies the digest, counts,
        error ratios and decision rules. Refitting requires the original private archive.</p>
      <p>${link(distanceLinks.plan,'Frozen plan')} · ${link(distanceLinks.results,'Results and replay instructions')} ·
        ${link(distanceLinks.operator,'Operator')} · ${link(distanceLinks.receipt,'Published aggregate')}</p>
      <p>Export SHA-256 <code class="review-digest">${sessionDistanceDigest}</code></p>
    </details>
    <p class="method-note">Exploratory reuse of ${link('https://doi.org/'+r.doi,'Wirsich et al., Zenodo v1')}
      under ${link('https://creativecommons.org/licenses/by/4.0/',r.license)} ·
      ${link('https://doi.org/'+r.publicationDoi,'Source paper')}. Motion, sample duration and preprocessing can
      affect both modalities. This concurrent comparison cannot establish chronology, clinical quality,
      a neural mechanism or prediction at a new center.</p>
    <button class="btn" id="sd-export" type="button">Export session-distance JSON</button>`;
}

export async function enableSessionDistance(panel,raw) {
  let source;
  try {source=await verifiedSessionDistance(raw);}
  catch {
    panel.innerHTML=notice('The separate session-distance study failed verification. No result is available.','warn');
    return;
  }
  panel.innerHTML=studyBody(source.report);
  const get=id=>$('#sd-'+id,panel);
  const measure=get('measure'), baseline=get('baseline');
  measure.value='primary';
  baseline.value='position';
  function paint() {
    get('export').disabled=true;
    try {
      const sections=sessionPanels(distanceComparison(source.report,measure.value,baseline.value));
      for(const name of ['summary','errors','pairs'])
        get(name).innerHTML=sections[name==='pairs'?'pairResults':name];
      get('status').textContent=sections.status;
      get('export').disabled=false;
    } catch {
      for(const name of ['summary','errors','pairs']) get(name).replaceChildren();
      get('status').textContent='Choose a listed distance measure and baseline.';
    }
  }
  measure.onchange=baseline.onchange=paint;
  get('export').onclick=()=>{if(!get('export').disabled) download('Cerebro-Session-Distance.json',source.raw);};
  paint();
}
