import { $, download, notice, table } from '../ui.mjs';
import {
  calibrationComparators, calibrationDigest, calibrationLinks, calibrationScopes, verifiedCalibration
} from '../../../lib/connectome-calibration.mjs';

const fixed=x=>x.toFixed(8).replace('-','−');
const signed=x=>(x>0?'+':'')+fixed(x);
const gain=x=>(x>0?'+':'')+(x*100).toFixed(3).replace('-','−')+'%';
const interval=(values,format)=>values.map(format).join(' to ');
const count=x=>x.toLocaleString('en-US');
const options=labels=>Object.entries(labels).map(([key,label])=>`<option value="${key}">${label}</option>`).join('');
const link=(key,name)=>`<a href="${calibrationLinks[key]}" target="_blank" rel="noopener noreferrer">${name}</a>`;
const row=(label,value)=>`<div class="fc-key"><span>${label}</span><b>${value}</b></div>`;
const explanation={
  trainingMean:'The training mean gives everyone the average fMRI map from the other three groups. It requires no local EEG.',
  original:'The original model uses only the target person’s local EEG. Both models use the same fit from three other groups.',
  calibratedMismatch:'Keep the four references fixed. Substitute another local person’s EEG from outside the panel. The target’s own EEG is excluded.'
};

// Fixed horizontal scale across all 18 choices. Labels and interval values also appear as text.
function chart({rows,scope,referenceLabel}) {
  const x=v=>20+280*(v+.125)/.35;
  return `<h3>Gain over ${referenceLabel}</h3>
    ${rows.map(r=>{
      const active=r.key===scope;
      const color=active?'accent':'ink-2';
      const [a,b]=r.gain95??[0,r.gain];
      return `<div data-ccal-row="${r.key}"${active?' aria-current="true"':''}>
        ${row(active?'&rsaquo; <strong>'+r.label+'</strong>':r.label,gain(r.gain))}
        <svg width="100%" viewBox="0 0 320 18" aria-hidden="true" focusable="false">
          <path d="M20 9H300" stroke="var(--line-strong)"/>
          <path d="M${x(0)} 0V18" stroke="var(--muted)" stroke-dasharray="2 2"/>
          <path d="M${x(a)} 9H${x(b)}" stroke="var(--${color})" stroke-width="${r.gain95?4:2}" stroke-linecap="round"/>
          <circle cx="${x(r.gain)}" cy="9" r="${active?5.5:4}" fill="var(--${color})" stroke="var(--bg-elev)" stroke-width="1.2"/>
        </svg></div>`;
    }).join('')}
    <svg width="100%" viewBox="0 0 320 16" aria-hidden="true" focusable="false" font-size="11" fill="currentColor">
      <text x="0" y="12">−12.5%</text><text x="${x(0)}" y="12" text-anchor="middle">0</text>
      <text x="320" y="12" text-anchor="end">+22.5%</text></svg>
    <p class="small muted">Only the equal-center row has a 95% interval. Other lines run from zero to the estimate.
      Positive gains favor calibration.</p>`;
}

function summary({scope,selected:r,primary,comparator,referenceLabel,lowerErrors}) {
  const t=r.terms,c=r.count;
  const variant=scope==='equalPerson'
    ?{trainingMean:'peopleMean',original:'peopleOriginal',calibratedMismatch:'peopleMismatch'}[comparator]
    :{trainingMean:'mean',original:'original',calibratedMismatch:'mismatch'}[comparator];
  const conclusion=r.gain95?(r.gain95[1]<0?'The interval favors the training mean.':
    r.gain95[0]>0?'The interval favors calibration over the original model.':
    'The interval includes both lower and higher error with a correctly paired EEG.'):'';
  const weighting=scope==='equalCenter'?'Each acquisition group contributes 25% of the loss.':
    scope==='equalPerson'?'Each person contributes 1/72 of the loss. Repeats stay together.':
      `Training used ${72-c.people} people from the other three groups.`;
  return `<div class="eyebrow">${r.label} · ${primary?'Primary test':r.gain95&&comparator==='original'?'Secondary test':'Descriptive comparison'}</div>
    <div class="result-big" id="ccal-gain">${gain(r.gain)}</div>
    <p>${r.gain>0?'Lower':'Higher'} mean squared error with calibration</p>
    <p class="small" id="ccal-ci">${r.gain95?'95% interval '+interval(r.gain95,gain)+'. '+conclusion:
      'Point estimate only. The study estimated uncertainty for the equal-center comparison.'}</p>
    ${row('Calibrated MSE',fixed(t.calibrated))}
    ${row(referenceLabel+' MSE',fixed(r.reference))}
    ${row('Absolute reduction','<span id="ccal-reduction">'+signed(r.reduction)+'</span>')}
    ${r.reduction95?`<p class="small">Reduction interval · ${interval(r.reduction95,signed)}</p>`:''}
    <p class="small">${explanation[comparator]} Calibration had lower error in ${lowerErrors} of 4 groups.</p>
    <p id="ccal-counts"><strong>${c.people} people · ${c.sessions} sessions</strong><br>
      <span class="small">${weighting} The ${count(c.targetPanels)} target and panel combinations give
      ${count(c.orderedComparisons)} ordered comparisons. They share participants.</span></p>
    <div class="actions"><a class="btn small" id="ccal-reproduce"
      href="#research-labs/reproduce/paired/centerCalibration/${variant}">${r.pooled?'Reproduce this gain':'Reproduce equal-center gain'}</a>
      ${r.pooled?'':'<span class="small muted">Reproduction uses the same comparator across all four groups.</span>'}</div>`;
}

function breakdown({selected:{terms:t,label}}) {
  return `<p>${label} · Both calculations start from training mean MSE ${fixed(t.trainingMean)}.</p>
    <div class="grid2 fc-grid"><div>
      <h3>Original model</h3>
      ${row('Common displacement',signed(t.commonCost))}
      ${row('Within-group cost',signed(t.withinCost))}
      ${row('Original MSE',fixed(t.original))}
      <p class="small">Add the two costs to the training mean error. A negative common term means the group-wide prediction shift helped.</p>
    </div><div>
      <h3>With four references</h3>
      ${row('Squared correction',signed(t.correctionEnergy))}
      ${row('Subtract pairing benefit',signed(t.calibrated-t.calibratedMismatch))}
      ${row('Calibrated MSE',fixed(t.calibrated))}
      <p class="small">The squared correction includes ${fixed(t.panelVariance)} MSE from sampling four people.
        Averaging predictions before scoring would miss this cost.</p>
    </div></div>
    <p class="small">The original wrong-pair MSE was ${fixed(t.originalMismatch)}. With local calibration it was
      ${fixed(t.calibratedMismatch)}. The absolute benefit of correct pairing is ${signed(t.originalMismatch-t.original)}
      in both calculations. This agreement is an algebraic check. It supplies no new evidence for matching people.</p>`;
}

function comparisonTable({rows,referenceLabel}) {
  return `<p>All four groups and both weighting rules · Gains and reductions relative to ${referenceLabel}.</p>`+
    table(['Population','People','Sessions','Training mean','Original EEG','Calibrated','Wrong EEG with panel','Gain','Reduction'],
      rows.map(r=>[r.label,r.count.people,r.count.sessions,fixed(r.terms.trainingMean),fixed(r.terms.original),
        fixed(r.terms.calibrated),fixed(r.terms.calibratedMismatch),gain(r.gain),signed(r.reduction)]),
      {numeric:[1,2,3,4,5,6,7,8]}).replace('<div class="table-wrap">',
        '<div class="table-wrap" tabindex="0" role="region" aria-label="Mean squared errors and calibration comparisons">');
}

export function calibrationPanels(review) {
  const r=review.selected;
  return {summary:summary(review),chart:chart(review),breakdown:breakdown(review),table:comparisonTable(review),
    status:`${r.label}. Gain over ${review.referenceLabel} ${gain(r.gain)}. ${r.gain95?
      '95% interval '+interval(r.gain95,gain)+'.':'Point estimate only.'} ${r.count.people} people.`};
}

function section(report) {
  const {assessment:{conditions},equalCenter:{effects:e},coverage:c,checks,design}=report;
  const mark=ok=>ok?'Met':'Failed';
  return `<div class="eyebrow">Separate study · Desikan · Five EEG bands · ${c.people} people</div>
    <h2>Can four local EEG references improve fMRI prediction?</h2>
    <p>We tested absolute fMRI maps across the same four acquisition groups. With equal center weights,
      calibration reduced error by <strong>${gain(e.originalGain).slice(1)}</strong> versus the original EEG model.
      Error remained <strong>${gain(-e.trainingMeanGain).slice(1)} higher</strong> than the training mean.</p>
    <p class="small">Each prediction uses the target’s EEG and four other local EEGs. Subtract the panel’s average predicted
      map and add back the training mean. No local fMRI enters the prediction. The settings above do not change this analysis.</p>
    <div class="grid2 fc-grid">
      <label class="field">Calibration population
        <select id="ccal-scope" aria-controls="ccal-summary ccal-chart ccal-breakdown">${options(calibrationScopes)}</select>
      </label>
      <label class="field">Compare calibration with
        <select id="ccal-comparator" aria-controls="ccal-summary ccal-chart ccal-table">${options(calibrationComparators)}</select>
      </label>
    </div>
    <div class="grid2 fc-grid"><div id="ccal-summary"></div><div id="ccal-chart"></div></div>
    <span role="status" class="sr-only" id="ccal-status" aria-atomic="true"></span>
    <details id="ccal-anatomy"><summary>Where did the error come from?</summary><div id="ccal-breakdown"></div></details>
    <details id="ccal-errors"><summary>Compare mean squared errors for every group</summary><div id="ccal-table"></div></details>
    <div id="ccal-screen" class="method-note">
      <h3>Calibration failed the primary test</h3>
      <p>All three conditions were required. A smaller error than the original model alone was insufficient.</p>
      ${row('Positive lower gain limit vs training mean',mark(conditions.positiveOverTrainingMean))}
      ${row('Positive lower gain limit vs original EEG',mark(conditions.positiveOverOriginal))}
      ${row('Lower point error than a wrong EEG',mark(conditions.matchedBelowMismatch))}
    </div>
    <details id="ccal-methods"><summary>Study design, uncertainty and source checks</summary>
      <p>Every session had ${count(c.edges)} connections in ${c.regions} regions. We averaged sessions within person.
        The original model predicted absolute fMRI connectivity from five bands of imaginary coherency.
        Each group was held out in turn, with scaling and model fitting limited to the other three groups.</p>
      <p>We averaged squared errors over all eligible four-person panels and distinct substitutes.
        Each comparison excludes both the target and the wrong EEG from the panel.
        The gain equals one minus the ratio of pooled errors. The absolute reduction subtracts calibrated
        error from the comparator. Either quantity is positive when calibration helps.</p>
      <p>For the equal-center intervals we removed one participant at a time from every role,
        including all their sessions. The ${design.deletions} deletions required ${checks.deletionFoldRefits} fold refits.
        Approximate 95% jackknife intervals use variation within groups and condition on these centers.</p>
      <p>Two independent executions produced identical aggregate bytes. This browser checks the receipt digest,
        ${checks.verifiedPriorLosses} original losses, panel counts, component arithmetic, pooling and interval endpoints.
        The underlying refits require the approved archive. They cannot be reconstructed from this export.</p>
      <p>${link('plan','Calibration plan')} · ${link('results','Results and replay')} ·
        ${link('operator','Analysis code')} · ${link('receipt','Aggregate JSON')}</p>
      <p>Report SHA-256<br><code class="review-digest">${calibrationDigest}</code></p>
    </details>
    <p class="small">Exploratory reuse of Wirsich et al., Zenodo v1, CC BY 4.0. Reference availability and anatomical registration
      remain unverified. Motion, scanner, montage, population and processing effects cannot be separated. No clinical use
      or validation at a new site.</p>
    <div class="actions"><button id="ccal-reset" class="btn small" type="button">Restore calibration test</button>
      <button id="ccal-export" class="btn small" type="button" disabled>Export calibration JSON</button>
      <span class="small muted">All groups · exact aggregate</span></div>`;
}

export async function enableCalibration(panel,text) {
  let source;
  try {source=await verifiedCalibration(text);}
  catch {
    panel.innerHTML=notice('The EEG calibration study could not be verified. Its results and export are withheld.','warn');
    return;
  }
  panel.innerHTML=section(source.report);
  const el=id=>$('#ccal-'+id,panel);
  const scope=el('scope'),comparator=el('comparator'),exportButton=el('export');
  function update() {
    exportButton.disabled=true;
    const ids=['summary','chart','breakdown','table'];
    try {
      const parts=calibrationPanels(source.review(scope.value,comparator.value));
      for(const name of ids)el(name).innerHTML=parts[name];
      el('status').textContent=parts.status;
      exportButton.disabled=false;
    } catch {
      for(const name of ids)el(name).replaceChildren();
      el('status').textContent='Restore the calibration test or choose listed options.';
      el('summary').innerHTML=notice(el('status').textContent,'warn');
    }
  }
  function reset() {
    scope.value='equalCenter';
    comparator.value='trainingMean';
    update();
  }
  scope.onchange=comparator.onchange=update;
  el('reset').onclick=()=>{reset();scope.focus();};
  exportButton.onclick=()=>{if(!exportButton.disabled)download('CONNECTOME-CALIBRATION-RESULTS.json',source.text);};
  reset();
}
