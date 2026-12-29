import { $, pageHead, icon, metric, download, table, esc } from '../ui.mjs';
import { enableSessionDistance } from './session-distance.mjs';
import { enableCalibration } from './connectome-calibration.mjs';
import {
  atlases, centers, comparators, scenarios, contrastLinks, makeContrastReview, contrastCsv, contrastExport
} from '../../../lib/connectome-contrasts.mjs';

const count=value=>value.toLocaleString('en-US');
const fixed=(value,n=9)=>value.toFixed(n).replace('-','−');
const pct=value=>(value>0?'+':'')+fixed(value*100,6)+'%';
const interval=values=>values.map(pct).join(' to ');
const link=(key,name)=>`<a href="${contrastLinks[key]}" target="_blank" rel="noopener noreferrer">${name}</a>`;
const field=(id,title,options,controls,initial)=>`<label class="field">${title}
  <select id="cc-${id}" aria-controls="${controls}">${Object.entries(options).map(([key,text])=>
    `<option value="${key}"${key===initial?' selected':''}>${esc(text)}</option>`).join('')}</select></label>`;

// Exact values are repeated in text. Every slope estimate and interval uses the same percentage scale.
function plot(value,ci=null,compact=false,active=true) {
  const point=x=>(160+148*x/.0003).toFixed(3);
  const mark=active?'var(--accent)':'var(--ink-2)';
  const [a,b]=ci??[0,value];
  return `<svg aria-hidden="true" focusable="false" width="100%" viewBox="0 0 320 ${compact?20:44}">
    <path d="M12 10H308" stroke="var(--line-strong)"/>
    <path d="M160 0V20" stroke="var(--muted)" stroke-dasharray="2 2"/>
    <path d="M${point(a)} 10H${point(b)}" stroke="${mark}" stroke-width="${ci?4:2}" stroke-linecap="round"/>
    ${ci?`<path d="M${point(a)} 5v10 M${point(b)} 5v10" stroke="${mark}" stroke-width="1.5"/>`:''}
    <circle cx="${point(value)}" cy="10" r="5.3" fill="${mark}" stroke="var(--bg-elev)" stroke-width="1.7"/>
    ${compact?'':`<g fill="var(--muted)" font-size="11"><text x="12" y="36">−0.03%</text>
    <text x="160" y="36" text-anchor="middle">0</text><text x="308" y="36" text-anchor="end">+0.03%</text></g>`}
  </svg>`;
}

function summary(review) {
  const {selection:{atlas,scenario,comparator},study,primary,pooled:p,ci,lowerErrors}=review;
  const reference=comparators[comparator];
  const explanation=comparator==='zero'
    ?'Giving both people the same average fMRI map predicts zero difference.'
    :'Each target pair is compared with the EEG from two other people at that same center. Both target people are excluded.';
  const adjustment=scenario==='firstSession'
    ?'This check uses the first released session per person. Acquisition order is unverified.'
    :scenario==='raw'?'This check retains endpoint and connection class effects.'
    :'Each map is adjusted for region and connection class before averaging sessions within a person.';
  return `<div class="eyebrow">${primary?'Primary comparison':'Secondary comparison'} · ${atlases[atlas]} · ${study.regions} regions · ${count(study.edges)} connections</div>
    <div class="grid2"><div>
      <h3>Gain over ${reference.toLowerCase()}</h3>
      <div class="result-big" id="cc-gain">${pct(p.selectedGain)}</div>
      ${plot(p.selectedGain,ci)}
      <p class="small">${ci?'Conditional 95% interval '+interval(ci):'Point estimate only. No interval was computed for this check.'}</p>
      <p class="small muted">${ci?'The dot marks the estimate. The line spans the interval.':'The line connects the estimate to zero.'}
      Negative gain means greater error. Positive gain means lower error.</p>
    </div><div>
      <h3>${p.people} people · ${p.sessions} sessions · ${p.personPairs} pairs</h3>
      <div class="metrics">${metric('Matched EEG',fixed(p.mse),'Mean squared error')}
        ${metric(reference,fixed(p.referenceMse),'Mean squared error')}
        ${metric('Lower error',lowerErrors+' of 4','Held-out centers')}</div>
      <p>${explanation}</p>
      <p class="small muted">${adjustment}</p>
    </div></div>
    ${scenario==='adjusted'?`<p class="method-note">For comparison, a whole-map kernel ridge model had mean squared error
       ${fixed(p.kernelMse)}, a gain of ${pct(p.kernelGain)} over zero difference. This comparator uses adjusted alpha maps only.</p>`:''}`;
}

function centerChart({rows,selection:{center,comparator}}) {
  return `<h3>Gain over ${comparators[comparator].toLowerCase()}</h3>
    ${rows.map(r=>`<div data-center="${r.key}"${center===r.key?' aria-current="true"':''}>
      <div class="fc-key"><span>${center===r.key?`<strong>${r.name}</strong>`:r.name}</span><b>${pct(r.selectedGain)}</b></div>
      ${plot(r.selectedGain,null,true,center===r.key)}
    </div>`).join('')}
    <div class="fc-key muted" aria-hidden="true"><span>−0.03%</span><span>0</span><span>+0.03%</span></div>
    <p class="small muted">Dots mark individual center gains. Each line starts at zero. These are point estimates.</p>`;
}

function foldDetail({selected:r,trainingPeople,rows,selection:{scenario}}) {
  return `<div class="eyebrow">Tested on ${r.people} people · ${r.sessions} sessions · ${r.personPairs} pairs</div>
    <h3>Fitted slope ${fixed(r.slope,7)}</h3>
    <p class="small">Training used ${trainingPeople} people at the three other centers. The prediction multiplies the EEG difference on each connection by this slope.</p>
    <div class="fc-key"><span>Matched MSE</span><b>${fixed(r.mse)}</b></div>
    <div class="fc-key"><span>Zero MSE</span><b>${fixed(r.zeroMse)}</b></div>
    <div class="fc-key"><span>Mismatch MSE</span><b>${fixed(r.mismatchMse)}</b></div>
    ${scenario==='adjusted'?`<div class="fc-key"><span>Kernel MSE</span><b>${fixed(r.kernelMse)}</b></div>`:''}
    <p class="small muted">Training centers · ${rows.filter(x=>x!==r).map(x=>x.name).join(', ')}.</p>`;
}

function centerTable({rows,pooled,selection:{scenario}}) {
  const active=scenario==='adjusted';
  return table(['Center','People','Sessions','Pairs','Slope','Model MSE','Zero MSE','Mismatch MSE','Gain vs zero',
    'Gain vs mismatch',...(active?['Kernel MSE','Kernel vs zero']:[])],[...rows,pooled].map(r=>[
      r.name??'Equal center weights',r.people,r.sessions,r.personPairs,r.key?fixed(r.slope,7):'—',
      fixed(r.mse),fixed(r.zeroMse),fixed(r.mismatchMse),pct(r.gain),pct(r.gainVsMismatch),
      ...(active?[fixed(r.kernelMse),pct(r.kernelGain)]:[])
    ]),{numeric:[1,2,3,4,5,6,7,8,9,10,11]});
}

function within({study,selection:{atlas},report:{coverage}}) {
  const data=study.withinPerson, group=coverage.centers[coverage.repeatCenter];
  const spansZero=[data.gain95,data.gainVsSwap95].every(([low,high])=>low<=0 && high>=0);
  return `<div class="eyebrow">${atlases[atlas]} · Adjusted, all sessions · 3 T, 64 channels</div>
    <h2>Do changes within one person line up?</h2>
    <p>Only this center had repeat scans. Its ${group.people} people contributed ${group.sessions} sessions and ${group.sessionPairs} session pairs.
    We used the slope learned from the other ${coverage.totals.people-group.people} people and gave each person equal weight.</p>
    <p class="small muted">This check follows the selected atlas and always compares both controls.
      Swapping the EEG sessions reverses the prediction while keeping the person fixed.</p>
    <div class="grid2">${[
      ['Zero change',data.zeroMse,data.gain,data.gain95],
      ['Swapped sessions',data.swapMse,data.gainVsSwap,data.gainVsSwap95]
    ].map(([name,error,gain,ci])=>`<div>
      <div class="fc-key"><strong>${name}</strong><b>${pct(gain)}</b></div>
      ${plot(gain,ci)}
      <p class="small">95% interval ${interval(ci)}</p>
      <div class="fc-key muted"><span>Control MSE</span><span>${fixed(error)}</span></div>
    </div>`).join('')}</div>
    <p class="method-note">Matched MSE ${fixed(data.mse)}. ${spansZero?'Both gain intervals include zero. ':''}These are same-session comparisons.
      For forecasts based on past observations see the <a href="#research-labs/state-replay">withheld session study</a>.</p>
    <button class="btn small" type="button" id="cc-distance" aria-controls="sd-review">Compare repeat-scan distances</button>`;
}

function identity({report,primaryPass}) {
  const {identityCheck:test,pooled}=report.results.desikan.adjusted;
  return `<div class="eyebrow">Fixed primary test · Desikan · Adjusted maps</div>
    <h2>What happened when people were shuffled?</h2>
    <p>We shuffled EEG maps within each center and session-count group, then refitted all four slopes on every draw.
    <strong>${count(test.extreme)} of ${count(test.draws)}</strong> shuffles did at least as well as the observed gain of ${pct(pooled.gain)} over zero.</p>
    <div class="metrics">${metric('Upper tail fraction',fixed(test.tail,4),'One added to each count')}
      ${metric('Shuffle range',pct(test.gain95[0]),'2.5th percentile')}
      ${metric('Shuffle range',pct(test.gain95[1]),'97.5th percentile')}</div>
    <p class="small">The plan required a lower bootstrap endpoint above zero and a tail fraction below 0.05.
      ${primaryPass?'The primary result met both criteria.':'The primary result did not meet the criteria.'} The shuffle assumes people are exchangeable within each group.</p>`;
}

export function contrastPanels(review) {
  return {summary:summary(review),centers:centerChart(review),detail:foldDetail(review),
    table:centerTable(review),within:within(review),identity:identity(review)};
}

export function renderContrasts(main) {
  main.innerHTML=pageHead('Research / Paired connectivity','EEG and fMRI differences',
    'Can alpha EEG predict how two people differ on the same fMRI connection? Testing one center at a time showed no clear improvement over predicting zero difference.',
    '<a class="btn" href="#research-labs/connectome">Functional connectivity</a>'+
    `<button class="btn primary" id="cc-export" type="button" disabled>${icon('download',16)} Export study JSON</button>`)+
    `<div class="stack"><section class="card">
      <div class="eyebrow">Exploratory follow-up · 72 people · 121 paired sessions · 4 centers</div>
      <h2>Compare predictions between people</h2>
      <div class="grid3 fc-grid">
        ${field('atlas','Cortical atlas',atlases,'cc-summary cc-centers cc-detail cc-within')}
        ${field('scenario','Map processing',scenarios,'cc-summary cc-centers cc-detail')}
        ${field('comparator','Compare matched EEG with',comparators,'cc-summary cc-centers')}
      </div>
      <div id="cc-summary"></div>
      <div class="actions"><button class="btn small" id="cc-reset" type="button">Restore primary comparison</button>
        <button class="btn small" type="button" id="cc-calibration" aria-controls="ccal-review">Explore local EEG calibration</button>
        <span class="small muted" id="cc-status" role="status"></span></div>
    </section>
    <section class="card"><h2>Each center held out in turn</h2>
      <p class="small">Compare two people at the same center to cancel patterns common to that center.
        The 691 pairs share participants. We average errors across the four centers before computing gain.</p>
      <div class="grid2 fc-grid">
        <div id="cc-centers"></div>
        <div>${field('center','Inspect a test center',centers,'cc-detail cc-centers','64Ch3T')}
          <div id="cc-detail"></div>
        </div>
      </div>
      <details id="cc-errors"><summary>All four test errors and fitted slopes</summary>
        <div id="cc-table"></div>
        <p class="small muted">Mean squared error (MSE) is lower for closer predictions. The pooled row uses equal center weights.</p>
      </details>
      <div class="actions"><button class="btn small" type="button" id="cc-csv" disabled>Export center CSV</button>
        <span class="small muted">Selected atlas and processing · Both controls · Gains as fractions</span></div>
    </section>
    <section class="card" id="cc-within"></section>
    <section class="card" id="cc-identity"></section>
    <section class="card"><h2>How to read these results</h2>
      <p>The study reuses the same participants across both atlases. The high numerical precision helps compare near-ties.
        The intervals allow both improvement and worsening. They cannot establish equivalence.</p>
      <p>Scanner settings, motion, anatomy and acquisition quality can affect both signals. Only processed connectivity matrices
        were available. These results give no clinical validation or estimate of performance at an unseen fifth center.</p>
      <details id="cc-methods"><summary>Methods, uncertainty and verification</summary>
        <p>We used alpha imaginary coherency and fMRI connectivity on the same cortical connections. The adjustment removes
        additive region effects and four classes of links within and between hemispheres. Each person contributes one mean map per modality.</p>
        <p>For every training center we averaged squared EEG differences and the products of corresponding EEG and fMRI differences.
        The ratio of summed products to summed EEG squares gives one slope for the three training centers. No held-out fMRI entered fitting.</p>
        <p>The 10,000 bootstrap samples resampled people within centers, keeping their sessions together. Each sample excluded self-pairs and
          refitted all slopes. The intervals condition on the available centers and scans. Single-center results have no reported intervals.</p>
        <p>The browser checks pair counts, pooled errors, gains, the shuffle fraction and slopes recovered from aggregate errors.
          Recomputing from the source matrices requires the ${link('reader','offline reader')} and ${link('calculations','analysis code')}.</p>
        <p>The JSON contains both atlases, the current selection, full-precision aggregate results and source checksums. No participant records are included.</p>
      </details>
      <p class="method-note">Derived from ${link('dataset','Wirsich et al., Zenodo v1')} under ${link('license','CC BY 4.0')}.
        ${link('article','Source paper')} · ${link('plan','Frozen plan')} · ${link('results','Results and replay instructions')}</p>
      <div class="actions"><a class="btn small" href="#research-labs/atlas-alignment">Group map alignment</a>
        <a class="btn small" href="#research-labs/study-inventory">Study inventory</a></div>
    </section>
    <section class="card" id="ccal-review" tabindex="-1" aria-label="Local EEG calibration"></section>
    <section class="card" id="sd-review" tabindex="-1" aria-label="Predicting relative scan distances"></section></div>`;

  const get=key=>$('#cc-'+key,main);
  const selectors=['atlas','scenario','comparator','center'];
  let selected;
  function update() {
    selected=null;
    get('export').disabled=get('csv').disabled=true;
    const sections=['summary','centers','detail','table','within','identity'];
    try {
      const review=makeContrastReview(Object.fromEntries(selectors.map(key=>[key,get(key).value])));
      const html=contrastPanels(review);
      for(const id of sections) get(id).innerHTML=html[id];
      get('distance').onclick=()=>{
        const panel=$('#sd-review',main);
        panel.focus({preventScroll:true});
        panel.scrollIntoView({block:'start'});
      };
      const wrap=$('.table-wrap',get('table'));
      wrap.tabIndex=0;
      wrap.setAttribute('role','region');
      wrap.setAttribute('aria-label','Held-out center errors and gains');
      const {atlas,comparator,scenario}=review.selection;
      get('status').textContent=`${atlases[atlas]} · ${scenarios[scenario]} · ${pct(review.pooled.selectedGain)} vs ${comparators[comparator].toLowerCase()} · Inspecting ${review.selected.name}`;
      selected=review.selection;
      get('export').disabled=get('csv').disabled=false;
    } catch {
      for(const id of sections) get(id).replaceChildren();
      get('status').textContent='Evidence could not be verified. Restore the primary comparison or reload this view.';
    }
  }
  for(const key of selectors) get(key).onchange=update;
  get('reset').onclick=()=>{
    for(const key of selectors) get(key).value=key==='center'?'64Ch3T':get(key).options[0].value;
    update();
    get('atlas').focus();
  };
  get('export').onclick=()=>{
    if(selected) download('Cerebro-EEG-fMRI-Contrasts.json',JSON.stringify(contrastExport(selected),null,2));
  };
  get('csv').onclick=()=>{
    if(selected) download('Cerebro-Centers-'+selected.atlas+'-'+selected.scenario+'.csv',
      contrastCsv(selected),'text/csv;charset=utf-8');
  };
  const calibration=$('#ccal-review',main);
  get('calibration').onclick=()=>{
    calibration.focus({preventScroll:true});
    calibration.scrollIntoView({block:'start'});
  };
  update();
  return Promise.all([enableSessionDistance($('#sd-review',main)),enableCalibration(calibration)]);
}
