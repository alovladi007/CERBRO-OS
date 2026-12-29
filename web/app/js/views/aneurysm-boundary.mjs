import {$,download,metric,notice,table} from '../ui.mjs';
import {cohorts} from '../../../lib/aneurysm-review.mjs';
import {boundaryDigest,boundaryLinks,verifiedBoundary} from '../../../lib/aneurysm-boundary.mjs';

const fixed=v=>v.toFixed(6);
const percent=v=>(100*v).toFixed(5)+'%';
const interval=g=>g.meanHd95IntervalMm.map(fixed).join(' to ')+' mm';
const link=(key,label)=>`<a href="${boundaryLinks[key]}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const options=Object.entries(cohorts).map(([key,label])=>`<option value="${key}">${label}</option>`).join('');

// One fixed, magnified axis across the two groups. Exact numbers are also in the text and table.
function intervals({groups},selected){
  const x=mm=>87+(mm-.4)/.15*211;
  return `<svg width="100%" viewBox="0 0 320 106" aria-hidden="true" focusable="false" fill="currentColor" font-size="12">
    <rect y="${selected==='primary'?3:38}" width="320" height="32" rx="4" fill="var(--accent-soft)"/>
    ${[.4,.45,.5,.55].map(t=>`<path d="M${x(t)} 4V77" stroke="var(--line-strong)" stroke-dasharray="3 3"/>
      <text x="${x(t)}" y="95" text-anchor="middle">${t.toFixed(2)}</text>`).join('')}
    ${Object.entries(cohorts).map(([key,label],i)=>{
      const g=groups[key],[lo,hi]=g.meanHd95IntervalMm.map(x);
      return `<g transform="translate(0 ${19+i*35})">
        <text x="5" y="4" font-weight="${selected===key?'bold':'normal'}">${label.replace(' group','')}</text>
        <path d="M${lo} 0H${hi}M${lo} -7V7M${hi} -7V7" stroke="var(--ink-2)" stroke-width="2"/>
        <circle cx="${x(g.means.hd95Mm)}" cy="0" r="5.5" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="1.3"/>
      </g>`;
    }).join('')}
  </svg>`;
}

function agreement(label,score){
  return `<div class="fc-key"><span>${label}</span><b>${fixed(score)}</b></div>
    <svg width="100%" height="14" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect height="11" width="100" fill="var(--bg-sunken)"/>
      <rect height="11" width="${100*score}" fill="var(--accent)"/>
    </svg>`;
}

export function boundaryPanels({report:r,group:g,cohort}){
  const m=g.means,label=cohorts[cohort];
  return {
    body:`<div class="eyebrow">${label} · ${g.identifiers} of ${g.expectedIdentifiers} identifiers · ${g.visits} visits · ${g.masks} masks · ${g.directions} shifts</div>
      <div class="grid2 fc-grid">
        <div><h3>Mean HD95</h3>
          <div class="result-big"><span id="an-hd95">${fixed(m.hd95Mm)}</span> <small>mm</small></div>
          <p class="small">Conditional 95% interval <strong>${interval(g)}</strong></p>
          ${intervals(r,cohort)}
          <p class="small muted">Magnified scale from 0.40 to 0.55 mm. Dots show means, lines show intervals from 10,000 resamples of whole identifiers.</p>
        </div>
        <div><h3>Two definitions of agreement</h3>
          ${agreement('Surface Dice at '+r.toleranceMm+' mm',m.surfaceDice)}
          ${agreement('Voxel Dice',m.voxelDice)}
          <div class="fc-key muted" aria-hidden="true"><span>0</span><span>0.5</span><span>1</span></div>
          <p class="small">Surface Dice counts boundary centres with a nearby point on the other outline.
          Voxel Dice requires exact foreground overlap. Both range from 0 to 1, with 1 indicating complete agreement under that definition.</p>
        </div>
      </div>
      <div class="metrics">
        ${metric('Mean imposed step',fixed(m.stepMm)+' mm','One index on a stored axis')}
        ${metric('Missed reference points',percent(m.missedFraction),'Beyond '+r.toleranceMm+' mm from shifted outline')}
        ${metric('Excess shifted points',percent(m.excessFraction),'Beyond '+r.toleranceMm+' mm from reference')}
      </div>
      <p>The mean distance matched the mean imposed step at the reported precision.
      Individual points can have a closer neighbor than the point that moved.</p>
      <p class="small">Why can the mean HD95 be under ${r.toleranceMm} mm while ${percent(m.missedFraction)} of reference points were missed on average?
      Each shift has its own distribution of distances. We average the percentiles and the missed fractions separately. The interval describes the group mean.</p>`,
    status:`${label}. Mean HD95 ${fixed(m.hd95Mm)} mm, conditional 95% interval ${interval(g)}. Surface Dice ${fixed(m.surfaceDice)} at ${r.toleranceMm} mm.`
  };
}

function content({report:r,included}){
  const c=r.checks;
  const rows=Object.entries(cohorts).map(([k,name])=>{
    const g=r.groups[k],m=g.means;
    return [name,g.identifiers,g.visits,g.masks,g.directions,fixed(m.hd95Mm),...g.meanHd95IntervalMm.map(fixed),
      fixed(m.stepMm),fixed(m.surfaceDice),fixed(m.voxelDice),percent(m.missedFraction),percent(m.excessFraction)];
  });
  return `<div class="eyebrow">Physical boundary check · Same ${included.masks} masks · ${included.directions} synthetic shifts</div>
    <h2>How far did the boundary move?</h2>
    <p>For each shift we measured the nearest distance from every boundary point to the opposite outline, in both directions.
    HD95 takes the larger of the two 95th percentiles. It can miss an isolated large error.</p>
    <div class="grid2 fc-grid">
      <label class="field">Group for both shift comparisons
        <select id="an-boundary-cohort" aria-controls="an-shift an-boundary-results">${options}</select>
      </label>
      <p class="small muted">The same ${included.identifiers} identifiers contributed to the overlap and boundary analyses.
      The ${r.toleranceMm} mm tolerance was chosen using earlier geometry. It has no clinical cutoff interpretation.</p>
    </div>
    <div id="an-boundary-results"></div>
    <span class="sr-only" role="status" id="an-boundary-status"></span>
    <details id="an-boundary-checks"><summary>Both groups, denominators and independent checks</summary>
      ${table(['Group','Identifiers','Visits','Masks','Shifts','Mean HD95 (mm)','Lower 95%','Upper 95%','Mean step (mm)',
        'Surface Dice','Voxel Dice','Missed','Excess'],rows,{numeric:[1,2,3,4,5,6,7,8,9,10,11,12]})}
      <p class="small">A boundary centre is a foreground voxel with at least one face against background or the outside of the grid.
      Distances use the full physical transform. The percentile rank rounds up. Points exactly at ${r.toleranceMm} mm count as matches.
      Each centre has equal weight regardless of physical area.</p>
      <p class="small">Scores and fractions are averaged over shifts per mask, masks per visit, visits per identifier and identifiers per group.
      This is exploratory reuse of one release. The uncertainty intervals omit annotation and selection uncertainty.</p>
      <p class="small">The original overlap result was reproduced byte for byte. All ${c.identities} eligible masks passed identity checks.
      One mask from an incomplete identifier contributed to checks only. The ${r.headers.excludedNoUnits} masks without units stayed excluded.</p>
      <p class="small">The independent Python and JavaScript calculations matched all ${c.independentComparisons} shifted foregrounds and both directions of every comparison.
      The largest observed discrepancies were ${c.maxDistanceDiscrepancyMm} mm for distance and ${c.maxDiceDiscrepancy} for Dice.
      All ${c.swaps} reversals passed and all ${c.affineRejections} deliberate geometry mismatches were rejected.
      The physical step bound held for ${c.unclippedStepChecks} shifts without clipping. One shift lost foreground at the image edge.</p>
      <p class="small">We measured sensitivity to synthetic shifts of annotations of unknown type. We have no independent tracing, observed movement or evidence of scanner generalization.</p>
      <p class="small">Boundary receipt SHA-256<br><span class="review-digest">${boundaryDigest}</span></p>
    </details>
    <p class="method-note">${link('plan','Boundary protocol')} · ${link('results','Results and limits')} ·
      ${link('reference','Python reference')} · ${link('comparator','Boundary comparator')}</p>
    <div class="actions">
      <button type="button" class="btn small" id="an-boundary-json">Boundary report JSON</button>
    </div>
    <p class="small muted">This separate download contains the verified aggregate for both groups. The review export above retains the original and overlap reports.</p>`;
}

export async function mountAneurysmBoundary(root,prior,onSelection){
  const marker=$('#an-boundary-loading',root);
  let data;
  try{ data=await verifiedBoundary(prior); }
  catch{
    if(root.contains(marker))root.innerHTML=notice('The separate boundary report could not be verified. Its scores and download are withheld.','warn');
    return ()=>{};
  }
  if(!root.contains(marker))return ()=>{};
  root.innerHTML=content(data);
  const selector=$('#an-boundary-cohort',root),output=$('#an-boundary-results',root);
  const status=$('#an-boundary-status',root),save=$('#an-boundary-json',root);
  const wrap=$('.table-wrap',root);
  wrap.tabIndex=0;
  wrap.setAttribute('role','region');
  wrap.setAttribute('aria-label','Both groups, physical distances, overlap and directional error fractions');
  selector.onchange=()=>onSelection(selector.value);
  save.onclick=()=>download('ANEURYSM-BOUNDARY-RESULTS.json',data.text);
  return cohort=>{
    if(!Object.hasOwn(cohorts,cohort)){
      output.replaceChildren();
      status.textContent='Choose a valid boundary group.';
      save.disabled=true;
      return;
    }
    const panels=boundaryPanels(data.select(cohort));
    selector.value=cohort;
    output.innerHTML=panels.body;
    status.textContent=panels.status;
    save.disabled=false;
  };
}
