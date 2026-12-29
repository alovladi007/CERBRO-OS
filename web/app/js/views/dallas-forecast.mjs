import { $, pageHead, icon, metric, download, notice, table } from '../ui.mjs';
import {
  dallasOutcomes, dallasComparisons, dallasDigest, dallasLinks, verifiedDallas
} from '../../../lib/dallas-forecast.mjs';
import {
  verifiedDallasCompleteCase, dallasCompleteCaseDigest, dallasCompleteCaseLinks
} from '../../../lib/dallas-complete-case.mjs';
import { verifiedDallasTiming } from '../../../lib/dallas-timing.mjs';
import { timingSection, wireTiming } from './dallas-timing.mjs';

const fixed=(x,n=5)=>x.toFixed(n).replace('-','−');
const signed=x=>(x>0?'+':'')+fixed(x);
const interval=pair=>pair.map(signed).join(' to ');
const link=(key,label)=>`<a href="${dallasLinks[key]}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const options=items=>Object.entries(items).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
const ruleTable=(titles,values,label)=>table(titles,values,{numeric:titles.slice(1).map((_,i)=>i+1)})
  .replace('<div class="table-wrap">',`<div class="table-wrap" tabindex="0" role="region" aria-label="${label}">`);

// Both rows share one symmetric axis. Explicit numeric labels remain readable outside the drawing.
function rangePlot({delta,ci95,fullGroupBounds}) {
  const limit=Math.ceil(1000*Math.max(...[delta,...ci95,...fullGroupBounds].map(Math.abs)))/1000;
  const x=n=>170+142*n/limit;
  function line([low,high],y,col) {
    return `<path d="M${x(low)} ${y}H${x(high)} M${x(low)} ${y-6}v12 M${x(high)} ${y-6}v12"
      fill="none" stroke="var(--${col})" stroke-width="2.5"/>`;
  }
  return `<svg width="100%" viewBox="0 0 340 143" fill="currentColor" font-size="12" aria-hidden="true" focusable="false">
    <text x="8" y="14">95% bootstrap interval</text>
    <text x="8" y="76">Missing outcome bounds</text>
    <path d="M28 38H312M28 98H312M28 120H312" stroke="var(--line-strong)"/>
    <path d="M170 22V120" stroke="currentColor" stroke-dasharray="3 3"/>
    ${line(ci95,38,'accent')}${line(fullGroupBounds,98,'chart-2')}
    <circle cx="${x(delta)}" cy="38" r="5" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="1"/>
    <g text-anchor="middle"><text x="28" y="137">${fixed(-limit,3)}</text><text x="170" y="137">0</text>
      <text x="312" y="137">+${fixed(limit,3)}</text></g>
  </svg>`;
}

function comparison({key,choice,outcome:o,contrast:c,unit,labels}) {
  const left=labels[c.left],right=labels[c.right];
  const message=c.ci95[0]>0?'The first rule had higher observed error. Its bootstrap interval lies above zero.':
    c.ci95[1]<0?'The first rule had lower observed error. Its bootstrap interval lies below zero.':
      'The bootstrap interval includes both lower and higher error for the first rule.';
  const dropout=c.fullGroupBounds[0]>0?'Even the most favorable missing outcomes leave the first rule with higher error.':
    'The missing outcomes could change which rule has lower error across everyone.';
  return `<div class="eyebrow">${key==='C'&&choice==='addition'?'Primary question':'Descriptive comparison'} · ${o.observed} paired observations</div>
    <h3>${left} compared with ${right.toLowerCase().replace('mri','MRI')}</h3>
    <div class="metrics">
      ${metric('First rule',fixed(o.rules[c.left].mae),left)}
      ${metric('Reference',fixed(o.rules[c.right].mae),right)}
      ${metric('Difference',`<b id="dallas-estimate">${signed(c.delta)}</b>`,'First minus reference')}
    </div>
    <p>Mean absolute error in ${unit}. A negative difference favors the first rule.</p>
    <div class="grid2 fc-grid"><div>${rangePlot(c)}
      <p class="small muted">One scale for both rows, adjusted to the selected comparison. The dot shows the observed difference.
        The dashed line marks equal error.</p>
    </div><div>
      <h3>What varies if we repeat the study?</h3>
      <p><strong id="dallas-interval">${interval(c.ci95)}</strong> · 95% interval</p>
      <p class="small">${message} We resampled the development group and the ${o.observed} people with observed outcomes separately,
        fitting the rules again in each of 5,000 draws.</p>
      <h3>What could the ${o.missing} missing outcomes change?</h3>
      <p><strong id="dallas-bounds">${interval(c.fullGroupBounds)}</strong> · all ${o.issued} forecasts</p>
      <p class="small">${dropout} These limits keep the forecasts fixed and allow every possible missing target value.
        A missing target can change the paired error difference only as far as the two predictions are apart.</p>
    </div></div>`;
}

function forecasts({rules,outcome:o,unit}) {
  return `<p>${o.observed} observed participants · ${unit}. Positive signed error means the forecast was too high on average.</p>
    ${ruleTable(['Rule','Mean absolute error','95% interval','Signed error'],
      rules.map(r=>[r.label,fixed(r.mae),r.ci95.map(v=>fixed(v)).join(' to '),signed(r.signedError)]),
      'Absolute and signed errors by forecasting rule')}`;
}

function attendance({key,coverage:c,support:s,outcome:o,unit}) {
  const rows=[[1,2,3].map(w=>['Wave '+w,c['wave'+w][key]]),[['Eligible evaluation at wave 3',s]]].flat();
  return `<h3>${dallasOutcomes[key]} · ${o.observed} of ${o.issued} forecasts could be scored</h3>
    <div class="grid2 fc-grid"><div>
      ${rows.map(([label,r])=>{
        const n=r.usable+r.unavailable+r.nonreturn;
        return `<div class="fc-key"><span>${label}</span><b>${r.usable} / ${n}</b></div>
          <svg width="100%" height="12" viewBox="0 0 ${n} 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect width="${r.usable}" height="10" fill="var(--accent)"/>
            <rect x="${r.usable}" width="${r.unavailable}" height="10" fill="var(--chart-2)"/>
            <rect x="${r.usable+r.unavailable}" width="${r.nonreturn}" height="10" fill="var(--line-strong)"/>
          </svg>
          <div class="small muted">${r.usable} usable · ${r.unavailable} unavailable at return · ${r.nonreturn} did not return</div>`;
      }).join('')}
    </div><div>
      <h3>Was the follow-up group different?</h3>
      <p>The average second-wave value was <strong>${fixed(o.wave2Means.observed,3)}</strong> for the ${o.observed} people with follow-up
        and <strong>${fixed(o.wave2Means.missing,3)}</strong> for the ${o.missing} with missing outcomes, in ${unit}.
        We cannot infer why a measurement is missing.</p>
      <p>The actual median interval was <strong>${o.medianYears} years</strong> among the ${o.observedWithInterval} observed returns.
        Forecasts used 4.5 years for everyone. The later visit date was only known at evaluation.</p>
      <p class="small">${c.usableW1AndW3WithoutW2[key]} people had this measurement at waves 1 and 3 but lacked it at wave 2.
        ${c.usableW3AfterW2Nonreturn[key]} had a usable third measurement after an explicit second-wave nonreturn.</p>
    </div></div>`;
}

export function dallasPanels(review) {
  return {comparison:comparison(review),forecasts:forecasts(review),attendance:attendance(review),
    status:`${dallasOutcomes[review.key]}. ${dallasComparisons[review.choice]}. Difference ${signed(review.contrast.delta)} ${review.unit}.
      95% interval ${interval(review.contrast.ci95)}. Full-group bounds ${interval(review.contrast.fullGroupBounds)}.`};
}

function population({allocation:a,coverage:c}) {
  const d=a.development,e=a.evaluation,w=c.evaluationEligibleW3;
  return `<section class="card">
    <div class="eyebrow">One cohort · Three waves · Two measurements</div>
    <h2>Who was eligible at wave 2?</h2>
    <p>We split all ${a.roster} people by a hash of their study number before checking attendance or scores.
      Every visit for a person stayed in the same group. Forecasts required both measures, ages and earlier intervals.</p>
    <div class="grid2 fc-grid">
      <div><h3>Development · ${d.eligible} of ${d.assigned}</h3>
        <p>${d.incompleteMeasures} people lacked a complete early history. We learned changes from wave 1 to wave 2 in everyone eligible,
          including people who missed wave 3.</p></div>
      <div><h3>Evaluation · ${e.eligible} of ${e.assigned}</h3>
        <p>${e.incompleteMeasures} lacked a complete early history. Of the ${e.eligible} eligible people, ${w.C.usable} had a third recall score,
          ${w.H.usable} had a usable MRI measurement and ${w.bothUsable} had both.</p></div>
    </div>
    <div id="dallas-attendance"></div>
    <details id="dallas-coverage"><summary>Compare both measurements across waves</summary>
      ${ruleTable(['Group','Recall','MRI','Both','Different return flags'],
        [1,2,3].map(i=>['Wave '+i,c['wave'+i]]).concat([['Eligible evaluation at wave 3',w]])
          .map(([name,r])=>[name,r.C.usable,r.H.usable,r.bothUsable,r.reportedReturnFlagsDiffer]),
        'Usable measurement counts across waves')}
      <p class="small">The first three rows cover all ${a.roster} people. At the last wave, ${c.wave3.reportedReturnFlagsDiffer}
        people had a cognitive nonreturn and a recorded MRI return, including ${w.reportedReturnFlagsDiffer} eligible evaluation participants.
        We checked each measurement against its own attendance record. A visit could lack a usable measurement.</p>
    </details>
  </section>`;
}

const dccSigned=(value,places)=>(value>0?'+':'')+fixed(value,places);
const dccRange=(values,places)=>values.map(x=>dccSigned(x,places)).join(' to ');

export function dallasSensitivityPanel({key,issued,common,outcome:o}) {
  const unit=key==='C'?'words':'MRI units';
  const precision=key==='C'?'0.05 words':'0.01 MRI units';
  const readout=o.commonCI95[1]<0?'The common-group interval favors the fitted model.':
    'The common-group interval includes both lower and higher error for the fitted model.';
  const left='<h3>'+dallasOutcomes[key]+' · paired errors</h3>'+
    '<p id="dcc-coverage">Among all '+o.observed+' observed outcomes, the published difference was '+
    '<strong>'+signed(o.publishedDifference)+'</strong> '+unit+'.</p>'+
    '<p>Same '+common+' people with both measurements<br>'+
    '<strong id="dcc-common">'+dccRange(o.commonRange,2)+'</strong> '+unit+' · reported range<br>'+
    '<span id="dcc-interval">'+dccRange(o.commonCI95,2)+'</span> · 95% bootstrap interval</p>'+
    '<p>Change from all '+o.observed+' to the same '+common+'<br>'+
    '<strong id="dcc-shift">'+dccRange(o.shiftRange,2)+'</strong> '+unit+' · reported range<br>'+
    '<span id="dcc-shift-interval">'+dccRange(o.shiftCI95,2)+'</span> · 95% bootstrap interval</p>'+
    '<p class="small">'+readout+' The interval for the change includes zero.</p>'+
    '<p class="small muted">We show estimates in bins of '+precision+' to limit disclosure about small groups. '+
    'The 95% intervals describe uncertainty after refitting.'+
    (key==='H'?' MRI units are '+o.unit+'.':'')+'</p>';
  const right='<h3>Could the '+o.missing+' missing outcomes reverse the ranking?</h3>'+
    '<p>Hold the forecasts fixed and keep all '+o.observed+' known outcomes. The two rules would tie across '+
    issued+' people if the missing group averaged about <strong id="dcc-tie">'+
    dccSigned(o.tipping.averageAtTie,4)+'</strong> '+unit+' more error for the fitted model.</p>'+
    '<label class="field">Assumed mean error difference for the missing group'+
    '<input id="dcc-assumption" type="range" min="-100" max="100" step="1" value="0" style="margin-inline:0" '+
    'aria-describedby="dcc-help" aria-controls="dcc-scenario"></label>'+
    '<div class="fc-key" aria-hidden="true"><span>'+dccSigned(o.tipping.missingEnvelope[0],4)+'</span>'+
    '<span>0</span><span>'+dccSigned(o.tipping.missingEnvelope[1],4)+'</span></div>'+
    '<p class="small" id="dcc-help">Move left to favor the fitted model or right to favor persistence. '+
    'At zero the missing group has equal mean errors.</p>'+
    '<div class="notice" role="status" aria-atomic="true" id="dcc-scenario"></div>'+
    '<div class="actions"><button type="button" id="dcc-reset" class="btn small">Reset to equal errors</button></div>'+
    '<p class="small">Full-group bounds for all '+issued+' people · <strong id="dcc-bounds">'+
    interval(o.publishedBounds)+'</strong> '+unit+'. Either rule could win. The bounds assign no probabilities. '+
    'The exact tie may be unattainable.</p>';
  return '<div class="grid2 fc-grid"><div>'+left+'</div><div>'+right+'</div></div>';
}

function sensitivitySection(report) {
  const anchor=(id,label)=>'<a href="'+dallasCompleteCaseLinks[id]+'" target="_blank" rel="noopener noreferrer">'+label+'</a>';
  return '<section class="card" id="dcc-review" aria-labelledby="dcc-title">'+
    '<div class="eyebrow">Secondary analysis · Same evaluation cohort</div>'+
    '<h2 id="dcc-title">What changes when the same '+report.common+' people supply both outcomes?</h2>'+
    '<p>This panel always compares age, recall and MRI with persistence, which carries the last value forward. '+
    'Subtract the persistence error from the fitted model’s mean absolute error. Negative differences favor the fitted model.</p>'+
    '<label class="field" style="max-width:24rem">Outcome for this sensitivity analysis'+
    '<select id="dcc-outcome" aria-controls="dcc-results">'+options(dallasOutcomes)+'</select></label>'+
    '<div id="dcc-results"></div>'+
    '<p class="small">This one-site comparison cannot remove selective return, establish the benefit of adding MRI '+
    'to a recall model or guide individual care.</p>'+
    '<details id="dcc-methods"><summary>Paired uncertainty, missing outcomes and sources</summary>'+
    '<p>Each of 5,000 draws resampled 154 development and 108 evaluation participants separately. '+
    'Both outcomes and availability stayed together within each person. We refit the model and calculated the '+
    'change inside each draw. The 95% percentile intervals round outward.</p>'+
    '<p>The slider tests assumptions without filling in missing scores. Multiply each group’s mean error '+
    'difference by its size, add the results and divide by 108. This calculation uses every known outcome, '+
    'including those outside the group of 67.</p>'+
    '<p>'+anchor('plan','Sensitivity plan')+' · '+anchor('paper','Results and replay instructions')+' · '+
    anchor('aggregate','Aggregate JSON')+'</p>'+
    '<p class="small">Report SHA-256<br><code class="review-digest">'+dallasCompleteCaseDigest+'</code></p></details>'+
    '<div class="actions"><button type="button" class="btn small" id="dcc-export">Export sensitivity JSON</button>'+
    '<span class="small muted">Both outcomes · published estimates only</span></div></section>';
}

function wireSensitivity(root,evidence) {
  const el=id=>$('#dcc-'+id,root);
  function update() {
    const review=evidence.review(el('outcome').value);
    el('results').innerHTML=dallasSensitivityPanel(review);
    const slider=el('assumption'), unit=review.key==='C'?'words':'MRI units';
    function draw() {
      const {overall,assumption}=review.scenario(slider.valueAsNumber);
      const value=dccSigned(assumption,4)+' '+unit;
      slider.setAttribute('aria-valuetext',value);
      const description=Math.abs(overall)<0.000005?'The difference rounds to zero.':
        (overall<0?'The fitted model':'Persistence')+' would have lower error.';
      el('scenario').textContent='Assumed difference '+value+'. Across all '+review.issued+
        ' people the difference would be '+signed(overall)+' '+unit+'. '+description;
    }
    slider.oninput=draw;
    el('reset').onclick=()=>{slider.value='0';draw();slider.focus();};
    draw();
  }
  el('outcome').onchange=update;
  el('export').onclick=()=>download('DALLAS-COMPLETE-CASE-RESULTS.json',evidence.text);
  update();
}

function methods() {
  return `<section class="card">
    <h2>What this result can tell us</h2>
    <p>This exploratory study tests whether adding a different measurement helped forecast the next recorded wave within one Dallas cohort.
      Both comparisons leave uncertainty about the added value. They cannot establish equivalence, diagnose neurodegeneration or predict disease.</p>
    <p>The study reports a newer scanner in wave 3. Repeated testing, selective return and timing differences may affect results.
      The image summaries used cross-sectional FreeSurfer 5.3 processing with manual review. We cannot verify what reviewers knew at each visit,
      calendar order across people or performance at another site.</p>
    <details id="dallas-methods"><summary>How the five rules worked</summary>
      <p>Recall is the number of words reproduced after a delay, from 0 to 12. The volume measure adds both hippocampi,
        divides by that person’s wave 1 intracranial volume and multiplies by 1,000. Its denominator stays fixed.</p>
      <p>Persistence carries the latest value forward. Personal slope extends the person's earlier annual change.
        Group slope uses the average early rate in development. The two remaining rules fit annual change using age and either one
        or both measurements. They use wave 1 development means and scales, a fixed ridge penalty of 10 and an unpenalized intercept.</p>
      <p>Each slope adds 4.5 years of predicted change to the wave 2 value. All forecasts stayed within the outcome range.
        The two measures may come from different days within a wave. An independent least-squares calculation confirmed all point forecasts.</p>
    </details>
    <h3>The first source check failed</h3>
    <p id="dallas-correction">The episodic workbook in ${link('original','OpenNeuro ds004856 v1.3.0')} duplicated working memory.
      All three sheets lacked the delayed-recall field. The original analysis remains blocked.
      We published a ${link('amendment','source amendment')} before measuring outcomes and checked the exact recall field in
      ${link('corrected','ds004856 v1.2.0')}. The roster and dictionary were identical. We kept the v1.3.0 MRI file.
      These releases cover the same people.</p>
    <details id="dallas-source"><summary>Verify the report and reproduce the analysis</summary>
      <p>The browser checks the exact ${link('report','aggregate JSON')}, release identifiers, group counts and paired error differences.
        The original workbooks remain outside this app. The ${link('code','Python analysis')} reproduces the aggregate from verified files.</p>
      <p class="small">Report SHA-256<br><code>${dallasDigest}</code></p>
      <div class="actions"><button type="button" class="btn small" id="dallas-csv">Export comparisons CSV</button>
        <span class="small muted">Both outcomes · All 10 paired comparisons</span></div>
    </details>
    <p class="method-note">Dallas Lifespan Brain Study participants and ${link('paper','Park et al. (2025)')} ·
      National Institute on Aging · ${link('license','CC0 1.0')} · ${link('plan','Original plan')} · ${link('results','Results and replay instructions')}</p>
    <div class="actions"><a class="btn small" href="#research-labs/longitudinal-review">Review repeated visits</a>
      <a class="btn small" href="#research-labs/study-inventory">Study inventory</a></div>
  </section>`;
}

export async function renderDallasForecast(main) {
  main.innerHTML='<p role="status" id="dallas-verifying">Checking the Dallas research report…</p>';
  const get=id=>$('#dallas-'+id,main);
  const loading=get('verifying');
  let evidence;
  try { evidence=await verifiedDallas(); }
  catch {
    if(main.contains(loading)) main.innerHTML=notice('Could not verify the Dallas report. Open the complete release in a secure browser context.','warn');
    return;
  }
  if(!main.contains(loading)) return;
  let sensitivity;
  try { sensitivity=await verifiedDallasCompleteCase(undefined,evidence.text); }
  catch { /* Leave the independently verified primary report available. */ }
  if(!main.contains(loading)) return;
  let timing;
  if(sensitivity) {
    try { timing=await verifiedDallasTiming(evidence,sensitivity); }
    catch { /* Keep both earlier reports independent of the timing analysis. */ }
    if(!main.contains(loading)) return;
  }
  const primary=evidence.review();
  main.innerHTML=pageHead('Research / Longitudinal evidence','MRI and word recall',
    `Adding hippocampal volume to age and delayed recall did not improve the observed forecast. Average error changed by ${signed(primary.contrast.delta)} words among ${primary.outcome.observed} people with later scores. The interval includes both benefit and harm.`,
    `<button class="btn primary" id="dallas-export" type="button">${icon('download',16)} Export report JSON</button>`)+
    `<div class="stack"><section class="card">
      <div class="eyebrow">Dallas Lifespan Brain Study · Public research · Amended source</div>
      <h2>Which rule made smaller errors?</h2>
      <div class="grid2 fc-grid">
        <label class="field">Forecast target
          <select id="dallas-outcome" aria-controls="dallas-comparison dallas-forecasts dallas-attendance">${options(dallasOutcomes)}</select>
        </label>
        <label class="field">Compare forecasting rules
          <select id="dallas-contrast" aria-controls="dallas-comparison">${options(dallasComparisons)}</select>
        </label>
      </div>
      <div id="dallas-comparison"></div>
      <div class="actions"><button type="button" class="btn small" id="dallas-reset">Restore primary comparison</button>
        <span class="sr-only" role="status" id="dallas-status"></span></div>
      <details id="dallas-all"><summary>See errors for all five rules</summary><div id="dallas-forecasts"></div></details>
    </section>${sensitivity?sensitivitySection(sensitivity.report):notice('The secondary report could not be verified.','warn')}
    ${timing?timingSection(timing):notice('The timing analysis could not be verified. Its scores and export are withheld.','warn')}
    ${population(evidence.report)}${methods()}</div>`;

  if(sensitivity) wireSensitivity($('#dcc-review',main),sensitivity);
  if(timing) wireTiming($('#dt-review',main),timing);

  function update() {
    const ids=['comparison','forecasts','attendance'];
    try {
      const panels=dallasPanels(evidence.review(get('outcome').value,get('contrast').value));
      for(const id of ids) get(id).innerHTML=panels[id];
      get('status').textContent=panels.status;
    } catch {
      for(const id of ids) get(id).replaceChildren();
      get('status').textContent='Unavailable selection. Restore the primary comparison.';
      get('comparison').innerHTML=notice('Unavailable selection. Restore the primary comparison.','warn');
    }
  }
  get('outcome').onchange=get('contrast').onchange=update;
  get('reset').onclick=()=>{
    get('outcome').value='C';
    get('contrast').value='addition';
    update();
    get('outcome').focus();
  };
  get('export').onclick=()=>download('DALLAS-FORECAST-RESULTS.json',evidence.text);
  get('csv').onclick=()=>download('DALLAS-FORECAST-COMPARISONS.csv',evidence.csv(),'text/csv;charset=utf-8');
  update();
}
