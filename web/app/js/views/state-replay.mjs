import { $, pageHead, metric, notice, table, download } from '../ui.mjs';
import { makeStateReview } from '../../../lib/state-replay.mjs';
import { enableDonors } from './state-donors.mjs';

const atlasLabels={desikan:'Desikan · 68 regions',destrieux:'Destrieux · 148 regions'};
const modeLabels={fmri:'fMRI connectivity',eeg:'EEG · five bands'};
const scenarioLabels={forward:'Release order',reverse:'Reverse order',scaleDown:'Target × 0.90',scaleUp:'Target × 1.10'};
const comparisonLabels={history:'Personal history',recent:'Last calibration scan',peers:'Other people'};
const pct=x=>(100*x).toFixed(2)+'%';
const interval=x=>x.map(pct).join(' to ');
const fixed=x=>x.toFixed(7);
const field=(key,label,options)=>'<label class="field">'+label+'<select id="st-'+key+'">'+
  Object.entries(options).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label>';

// Text columns give the same information as the interval plot. Every row shares one horizontal scale.
function sensitivity({atlas,mode,order}) {
  const rows=Object.keys(scenarioLabels).map(key=>{
    const {gain,conditional95}=makeStateReview({atlas,mode,order:key}).result.vs.history;
    return {key,gain,limits:conditional95};
  });
  const values=rows.flatMap(({gain,limits})=>[gain,...limits]);
  const min=Math.min(0,...values), max=Math.max(0,...values);
  const pos=n=>(6+188*(n-min)/(max-min || 1)).toFixed(2);
  return table(['Scenario','Gain vs history','Conditional 95% interval','Gain relative to zero'],
    rows.map(({key,gain,limits})=>[
      order===key ? '<strong>'+scenarioLabels[key]+'</strong>' : scenarioLabels[key],
      pct(gain),interval(limits),
      '<svg aria-hidden="true" width="200" height="24" viewBox="0 0 200 24" stroke="currentColor">'+
        '<path stroke-dasharray="3 2" d="M'+pos(0)+' 0v24"/>'+
        '<path stroke-width="2" d="M'+pos(limits[0])+' 12H'+pos(limits[1])+'"/>'+
        '<circle cx="'+pos(gain)+'" cy="12" r="4" fill="currentColor"/></svg>'
    ]),{numeric:[1,2]});
}

function resultBody(review) {
  const {result,selection,scenario,isPrimary,primaryConsistent,coordinates}=review;
  const {mse,vs,comparedWithHistory,meanShift,meanAbsoluteShift}=result;
  const {lower,tied,higher}=comparedWithHistory;
  const crosses=vs.history.conditional95[0]<=0 && vs.history.conditional95[1]>=0;
  return '<section class="card"><h2>'+(isPrimary ? 'Primary comparison' : 'Secondary check')+'</h2>'+
    '<p>'+review.target+' · '+coordinates.toLocaleString('en-US')+' coordinates per scan. '+scenario+'</p>'+
    '<div class="metrics">'+metric('Gain vs history',pct(vs.history.gain),'Relative reduction in mean squared error')+
    metric('Lower error',lower+' / '+review.people,'Combined compared with history')+
    metric('Tied',String(tied),'Within the protocol tolerance')+
    metric('Higher error',String(higher),'Combined compared with history')+'</div>'+
    '<p>'+(isPrimary && primaryConsistent ? 'The conditional interval stays above zero, meeting the primary criterion in this replay.' :
      crosses ? 'The interval includes zero. These estimates allow both improvement and worsening.' :
      'Interpret this comparison as exploratory.')+'</p>'+
    table(['Forecast','Mean squared error','Combined gain','Conditional 95% interval'],
      [['<strong>Combined</strong>',fixed(mse.combined),'—','—'],
       ...Object.keys(comparisonLabels).map(k=>[comparisonLabels[k],fixed(mse[k]),pct(vs[k].gain),interval(vs[k].conditional95)])],
      {numeric:[1,2,3]})+
    '<p class="small muted">Lower error is better. A positive gain means the combined forecast had lower error than that row’s forecast. Each person carries equal weight.</p></section>'+
    '<section class="card"><h2>How much does the result depend on order and scale?</h2>'+
    sensitivity(selection)+
    '<p class="small muted">Dots show the estimated gain. Solid lines span the interval. The dashed line marks zero gain. The selected scenario appears in bold.</p>'+
    '<p>Reversal changes the withheld scan and all calibration histories. The two scale checks change only the targets and reuse the original forecasts. They simulate a measurement shift.</p>'+
    '<h3>Shift in the selected scenario</h3>'+
    '<p>The mean signed shift was <strong>'+fixed(meanShift)+'</strong> and the mean absolute shift was <strong>'+fixed(meanAbsoluteShift)+'</strong> in release units. '+
    'For each person, we subtracted the history average from the withheld scan average across coordinates. Opposing changes can cancel out. A shift alone cannot identify its cause.</p></section>';
}

export function renderStateReplay(main) {
  main.innerHTML=pageHead('Research / Brain digital twins','Predict a withheld scan',
    'Does adding a reference from other people improve a forecast based on personal history?',
    '<a class="btn" href="#research-labs/digital-twin">Back to the lab</a>')+
    '<div class="stack" id="st-review">'+
    notice('Retrospective forecasts with one previously studied target group. Release order has no verified timestamps or elapsed times. No prospective validation, hardware calibration, personal simulation or clinical use.','warn')+
    '<section class="card"><h2>Compare forecasts</h2>'+
    '<p>We set aside one scan from each of 26 people before building any forecast. The other 49 scans supplied the calibration data. All 75 scans came from the same 64-channel, 3 T acquisition group.</p>'+
    '<div class="grid3">'+field('atlas','Atlas',atlasLabels)+field('mode','Signal',modeLabels)+field('order','Scenario',scenarioLabels)+'</div>'+
    '<div class="actions"><button id="st-export" class="btn primary" disabled>Export selected result</button>'+
    '<button id="st-primary" class="btn">Show primary comparison</button></div>'+
    '<p class="small muted">The primary comparison uses Desikan fMRI in release order against personal history. The other analyses reuse the same people. The export contains aggregate JSON only.</p>'+
    '<p id="st-status" role="status"></p></section>'+
    '<div id="st-result" class="stack"></div>'+
    '<section class="card"><div class="eyebrow">Follow-up · Same 26 targets · Desikan fMRI</div>'+
    '<h2>Does the forecast need local reference scans?</h2>'+
    '<details id="st-donors"><summary>Compare twelve local donors with twelve outside donors</summary>'+
    '<div class="fc-grid" id="donor-body"></div></details></section>'+
    '<section class="card"><h2>Original replay methods and limits</h2>'+
    '<p>The combined forecast gives one extra observation’s weight to a peer reference. For a person with k calibration scans, it equals <strong>(k × history + peers) / (k + 1)</strong>. History averages that person’s calibration scans. Peers averages the first calibration scan of each of the other 25 people.</p>'+
    '<p>Each signal predicts itself. EEG uses five concatenated imaginary-coherency bands with equal weight. No target scan contributes to a forecast. Errors are averaged over coordinates within a person, then over people.</p>'+
    '<p>We resampled 26 people with replacement 10,000 times, keeping each person’s losses paired. Percentile intervals hold the forecasts fixed. Shared peers create dependence. Intervals omit uncertainty from new calibration data or sites.</p>'+
    '<p>Source data from <a href="https://doi.org/10.5281/zenodo.3905103">Wirsich et al., Zenodo v1</a> under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. '+
    'See the <a href="https://github.com/alovladi007/CERBRO-OS/blob/e9dab37f1ea0c6d6ce12cdf2f20e2125de2e8eef/docs/STATE-REPLAY-PLAN.md">frozen protocol</a>.</p></section></div>';
  const el=key=>$('#st-'+key,main);
  enableDonors(el('donors'));
  let selected=null;
  function update() {
    selected=null;
    el('export').disabled=true;
    el('result').replaceChildren();
    try {
      const review=makeStateReview({atlas:el('atlas').value,mode:el('mode').value,order:el('order').value});
      el('result').innerHTML=resultBody(review);
      for (const box of el('result').querySelectorAll('.table-wrap')) {
        box.tabIndex=0;
        box.setAttribute('role','region');
        box.setAttribute('aria-label',Array.from(box.querySelectorAll('th'),th=>th.textContent).join(', '));
      }
      selected=review;
      el('status').textContent=modeLabels[review.selection.mode]+' · '+scenarioLabels[review.selection.order]+
        ' · '+pct(review.result.vs.history.gain)+' gain vs history';
      el('export').disabled=false;
    } catch {
      el('status').textContent='Unable to verify this comparison. Export disabled.';
    }
  }
  for (const key of ['atlas','mode','order']) el(key).onchange=update;
  el('primary').onclick=()=>{
    for (const key of ['atlas','mode','order']) el(key).selectedIndex=0;
    update();
  };
  el('export').onclick=()=>{
    if (selected) download('state-replay.json',JSON.stringify(selected,null,2));
  };
  update();
}
