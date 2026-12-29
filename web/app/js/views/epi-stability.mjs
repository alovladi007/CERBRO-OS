import { $, download, metric, notice, table } from '../ui.mjs';
import {
  verifiedStability, subsets, stabilityLinks, stabilityDigest
} from '../../../lib/epi-stability.mjs';

const link=(key,label)=>`<a href="${stabilityLinks[key]}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const count=n=>n.toLocaleString('en-US');
const fixed=(x,d=2)=>Math.abs(x)<.5*10**-d?(0).toFixed(d):x.toFixed(d).replace('-','−');
const percent=(x,d=2)=>fixed(x,d)+'%';
const signed=(x,d=2)=>(x>=.5*10**-d?'+':'')+fixed(x,d);
const range=([a,b])=>fixed(a,3)+' to '+fixed(b,3);
const short={full:'Full mask',small:'Small shift',medium:'Mid shift',large:'Large shift',
  first:'First half',last:'Last half',identity:'No shift'};

function dotPlot(rows,selected) {
  // The full and subgroup ranges are checked before rendering. One shared scale across selections.
  const x=v=>316+6*v;
  const y=i=>20+i*27;
  return `<svg aria-hidden="true" width="100%" focusable="false" viewBox="0 0 334 219" fill="currentColor" font-size="12">
    <rect x="0" y="${y(Object.keys(rows).indexOf(selected))-12}" width="329" height="24" rx="4" fill="var(--accent-soft)"/>
    ${[-35,-25,-15,-5,0].map(v=>`<path d="M${x(v)} 6V195" stroke="var(--line-strong)" stroke-dasharray="2 3"/>
      <text x="${x(v)}" y="213" text-anchor="middle">${percent(v,0)}</text>`).join('')}
    ${Object.entries(rows).map(([id,r],i)=>{
      const observed=x(r.varianceChangePct),modeled=x(r.modeledChangePct);
      return `<g data-stability-row="${id}" transform="translate(0 ${y(i)})">
        <text x="6" y="4" font-weight="${selected===id?'bold':'normal'}">${short[id]}</text>
        <path d="M${observed} -4L${modeled} 4" stroke="var(--ink-2)"/>
        <circle cx="${observed}" cy="-4" r="3.9" fill="var(--accent)"/>
        <rect x="${modeled-3.8}" y=".4" width="7.6" height="7.6" fill="var(--chart-2)"/>
      </g>`;
    }).join('')}
  </svg>`;
}

function tableOfChanges(rows) {
  return table(['Subset','Slices','Voxels','Targets','Observed','Predicted','Gap, points','Paired ratio change'],
    Object.entries(rows).map(([key,r])=>[subsets[key],r.slices,count(r.voxels),r.targets,
      percent(r.varianceChangePct,5),percent(r.modeledChangePct,5),signed(r.observedMinusModeledPp,5),
      signed(r.medianPairedRatioChangePct,5)+'%']),{numeric:[1,2,3,4,5,6,7]});
}

function interpretation(id) {
  if(id==='identity') return 'With every timing shift set to zero, all control values matched the native measurements exactly.';
  if(id==='first'||id==='last') return 'The two windows had their trends fitted separately. Their interpolation inputs can overlap at the boundary.';
  if(id==='full') return 'The measured drop was slightly smaller than the one predicted from independent noise. The model cannot tell us how much of the difference came from scanner noise or drift.';
  return 'These groups occupy different physical slices. Differences between groups could reflect their position as well as the size of the timing shift.';
}

export function stabilityPanels({id,selected:r,rows}) {
  const measured=percent(r.varianceChangePct),modeled=percent(r.modeledChangePct),gap=signed(r.observedMinusModeledPp);
  const ratio=signed(r.medianPairedRatioChangePct)+'%';
  return {
    plot:dotPlot(rows,id),
    summary:`<div class="metrics">
      ${metric('Observed',`<b id="stability-observed">${measured}</b>`,'Variance change')}
      ${metric('Model prediction',`<b id="stability-modeled">${modeled}</b>`,'Independent noise')}
      ${metric('Observed minus predicted',`<b id="stability-gap">${gap}</b>`,'Percentage points')}
    </div>`,
    detail:`<h3>${subsets[id]}</h3>
      <p>${count(r.voxels)} voxels · ${r.slices} slices · ${r.targets} targets</p>
      <p class="small">${interpretation(id)}</p>
      <p>Pooled standard deviation changed from <b>${fixed(r.pooledStd[0],4)}</b> to <b>${fixed(r.pooledStd[1],4)}</b> in stored intensity units.</p>
      <p>Median signal-to-fluctuation ratio changed from ${fixed(r.medianSignalToFluctuation[0])} to ${fixed(r.medianSignalToFluctuation[1])}.
        The median of the individual voxel changes was <strong id="stability-ratio">${ratio}</strong>.</p>
      <p class="small muted">The ratio divides mean signal by detrended standard deviation. The paired calculation compares each voxel with itself before taking the median.</p>`,
    calibration:`<p>For this selection the model retains ${range(r.gainRange)} times the input variance across slices.
      The fitted trend leaves ${r.residualDf} residual degrees of freedom. Matching the first two moments of residual energy
      under independent Gaussian input noise gives ${range(r.momentRatioRange)} degrees of freedom.
      These values describe the model’s sampling redundancy.</p>`,
    status:`${subsets[id]}. Observed ${measured}, predicted ${modeled}. Difference ${gap} percentage points.`
  };
}

function body(evidence) {
  const m=evidence.report.measurements;
  return `<p>Interpolating a scan mixes neighboring samples. Even independent noise can look steadier afterward.
    These measurements use the <strong>same single acquisition</strong> on its native grid with increasing slice index.
    Changing the spatial or sector controls above has no effect on this analysis.</p>
    <label class="field">Compare time windows and timing shifts
      <select id="stability-subset" aria-controls="stability-summary stability-detail stability-plot stability-calibration">
        ${Object.entries(subsets).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}
      </select>
    </label>
    <div id="stability-summary"></div>
    <div class="grid2 fc-grid"><div>
      <h3>Change in detrended variance</h3>
      <div class="fc-key"><span>● Observed</span><span>■ Predicted</span></div>
      <div id="stability-plot"></div>
      <p class="small muted">Further left means less variation after processing. The three shift groups split the full mask by absolute timing offset.
        One repetition time (TR) is 3 seconds.</p>
    </div><div id="stability-detail"></div></div>
    <p class="sr-only" id="stability-status" role="status"></p>
    <details id="stability-values"><summary>All timing groups, windows and controls</summary>
      ${tableOfChanges(evidence.review().rows)}
    </details>
    <details id="stability-method"><summary>How the model and identity check work</summary>
      <p>We fitted a separate quadratic trend to each voxel before and after timing on identical targets.
        The comparison uses the sum of residual variances across voxels. For the prediction we applied the actual interpolation
        weights and the same detrending operation to the independent-noise model. Each slice contributes in proportion to its native residual variance.</p>
      <div id="stability-calibration"></div>
      <p>We independently reconstructed all ${count(m.checkedTargetVoxels)} target-voxel values.
        The largest interpolation difference was ${m.maximumAbsoluteError.timedIntensity.toExponential(2)} file units.
        With no shift the observed variance change was zero.</p>
      <p class="small">Follow-up report SHA-256<br><code>${stabilityDigest}</code></p>
      <p class="small">${link('plan','Prespecified plan')} · ${link('results','Results and replay instructions')} ·
        ${link('report','Published JSON')} · ${link('method','Python operator')}</p>
    </details>
    <p class="method-note">This analysis reuses one water-phantom scan. No new scans, human observations or independent replications were added.
      A smoother result cannot establish better scanner performance or a more accurate image.</p>
    <div class="actions">
      <button type="button" class="btn small" id="stability-export">Export stability JSON</button>
      <button type="button" class="btn small" id="stability-reset">Restore full mask</button>
    </div>`;
}

export function enableStability(details,base) {
  const host=$('#stability-body',details);
  let requested=false;
  details.ontoggle=async()=>{
    if(!details.open||requested) return;
    requested=true;
    host.innerHTML='<p role="status">Verifying the temporal stability report…</p>';
    let evidence;
    try { evidence=await verifiedStability(base); }
    catch {
      if(host.isConnected) host.innerHTML=notice('The follow-up report could not be verified against the original phantom study.','warn');
      return;
    }
    if(!host.isConnected) return;
    host.innerHTML=body(evidence);
    const get=id=>$('#stability-'+id,host);
    const wrap=$('.table-wrap',host);
    wrap.tabIndex=0;
    wrap.setAttribute('role','region');
    wrap.setAttribute('aria-label','Temporal stability, interpolation model and paired changes');
    function update() {
      const ids=['plot','detail','summary','calibration'];
      try {
        const panels=stabilityPanels(evidence.review(get('subset').value));
        for(const id of ids) get(id).innerHTML=panels[id];
        get('status').textContent=panels.status;
      } catch {
        for(const id of ids) get(id).replaceChildren();
        get('status').textContent='Unavailable selection. Restore the full mask.';
        get('summary').innerHTML=notice('Unavailable selection. Restore the full mask.','warn');
      }
    }
    get('subset').onchange=update;
    get('reset').onclick=()=>{
      get('subset').value='full';
      update();
      get('subset').focus();
    };
    get('export').onclick=()=>download('EPI-STABILITY-RESULTS.json',evidence.text);
    update();
  };
  if(details.open) void details.ontoggle();
}
