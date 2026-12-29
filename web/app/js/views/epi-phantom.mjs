import { enableStability } from './epi-stability.mjs';
import { enableMotion } from './epi-motion.mjs';
import { $, pageHead, icon, metric, download, notice, table } from '../ui.mjs';
import { verifiedEpi, epiLinks, epiDigest, grids } from '../../../lib/epi-phantom.mjs';

const count=n=>n.toLocaleString('en-US');
const fixed=n=>n.toFixed(6).replace('-','−');
const link=(key,label)=>`<a href="${epiLinks[key]}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const names=['Increasing index','Reversed'];
const gridOptions=Object.entries(grids).map(([key,label])=>`<option value="${key}">${label}</option>`).join('');

// Zero-based bars use the same domain in both grid views. Labels contain every value.
function bars(rows,limit) {
  return rows.map(([label,value,color])=>`<div class="fc-key"><span>${label}</span><b>${fixed(value)}</b></div>
    <svg aria-hidden="true" focusable="false" width="100%" height="11" viewBox="0 0 100 10" preserveAspectRatio="none">
      <rect width="100" height="8" fill="var(--bg-sunken)"/>
      <rect width="${100*value/limit}" height="8" fill="var(--${color})"/>
    </svg>`).join('')+`<div class="fc-key muted" aria-hidden="true"><span>0</span><span>${limit}</span></div>`;
}

function pairedDvars({grid,dvars:d,pairedDifferences}) {
  return `<div class="eyebrow">${grids[grid]} · ${pairedDifferences} adjacent pairs</div>
    <h3>Mean change between frames (DVARS)</h3>
    ${bars([['No timing adjustment',d.control,'ink-2'],[names[0],d.increasing,'accent'],[names[1],d.reversed,'chart-2']],5)}
    <p class="small">Reversing the order lowered DVARS by <strong id="epi-dvars">${fixed(-d.difference)}</strong>
    relative to increasing index. This difference cannot establish which order the scanner used.</p>
    <p class="small muted">For each pair, DVARS is the root mean square of changes across voxels. The scale is in file intensity units.</p>`;
}

function correlations({correlations:c}) {
  if(!c) return `<div class="eyebrow">Native grid · No fitted nuisance model</div>
    <h3>Why are there no native correlation results?</h3>
    <p>The plan used the original voxel grid to check interpolation alone. The independent checks covered 10,224 voxel values per order.</p>
    <p>The correlation comparison requires the six fitted motion parameters. Select rigid realignment to see all 28 sector pairs.</p>`;
  const ratio=c[1].meanAbsoluteChange/c[0].meanAbsoluteChange;
  return `<div class="eyebrow">After regression · ${c[0].edges} sector pairs</div>
    <h3>Mean absolute change in correlation</h3>
    ${bars([[names[0],c[0].meanAbsoluteChange,'accent'],[names[1],c[1].meanAbsoluteChange,'chart-2']],.1)}
    <p class="small">The reversed order changed correlations by <strong>${ratio.toFixed(2)} times</strong> as much on average.
    Maximum changes were ${fixed(c[0].maxAbsoluteChange)} and ${fixed(c[1].maxAbsoluteChange)}, respectively.</p>
    <p class="small muted">Each comparison uses its own matched control without timing adjustment. The eight geometric sectors share the same acquisition.</p>`;
}

// Both the plot and text use stored voxel coordinates. The full table is accessible without the plot.
function sectorPlot({rows,sector}) {
  const x=n=>42+258*n/.4;
  const y=n=>22+25*(n-1);
  const ticks=[0,.1,.2,.3,.4];
  return `<svg aria-hidden="true" focusable="false" viewBox="0 0 318 232" width="100%" fill="currentColor" font-size="13">
    <rect x="0" y="${y(sector)-12}" width="315" height="24" rx="4" fill="var(--accent-soft)"/>
    ${ticks.map(v=>`<path d="M${x(v)} 7V210" stroke="var(--line-strong)" stroke-dasharray="2 3"/>
      <text text-anchor="middle" x="${x(v)}" y="229">${v.toFixed(1)}</text>`).join('')}
    ${rows.map(row=>`<g data-epi-row="${row.sector}" transform="translate(0 ${y(row.sector)})">
      <text x="8" y="5" font-weight="${sector===row.sector?'bold':'normal'}">S${row.sector}</text>
      <path d="M${x(row.increasing)} 0H${x(row.reversed)}" stroke="var(--ink-2)" stroke-width="1.5"/>
      <circle cx="${x(row.increasing)}" cy="0" r="4.6" fill="var(--accent)"/>
      <rect x="${x(row.reversed)-4}" y="-4" width="8" height="8" fill="var(--chart-2)" stroke="var(--bg-elev)" stroke-width="1"/>
    </g>`).join('')}
  </svg>`;
}

function sectorDetail({grid,selected:s}) {
  return `<div class="eyebrow">${grids[grid]} · ${count(s.voxels)} voxels</div>
    <h3>Sector ${s.sector} · Root mean square shift</h3>
    <div class="fc-key"><span>● Increasing index</span><b>${fixed(s.increasing)}</b></div>
    <div class="fc-key"><span>■ Reversed</span><b>${fixed(s.reversed)}</b></div>
    <div class="fc-key"><span>Reversed minus increasing</span><b>${fixed(s.reversed-s.increasing)}</b></div>
    <p class="small muted">Stored axes · ${s.half.map((half,i)=>'ijk'[i]+' '+half).join(' · ')}.
    The split uses the average voxel coordinate along each axis. The sectors have no anatomical meaning.</p>`;
}

export function epiPanels(review) {
  const {grid,sector,rows,selected:s,dvars:d}=review;
  return {
    summary:`<div class="grid2 fc-grid"><div>${pairedDvars(review)}</div><div>${correlations(review)}</div></div>`,
    plot:sectorPlot(review), detail:sectorDetail(review),
    table:table(['Sector','Voxels','Increasing RMS','Reversed RMS','Reversed minus increasing'],
      rows.map(r=>['S'+r.sector,count(r.voxels),fixed(r.increasing),fixed(r.reversed),fixed(r.reversed-r.increasing)]),{numeric:[1,2,3,4]}),
    status:`${grids[grid]}. Mean DVARS ${fixed(d.increasing)} increasing, ${fixed(d.reversed)} reversed.`,
    selection:`Sector ${sector}. RMS shift ${fixed(s.increasing)} increasing, ${fixed(s.reversed)} reversed.`
  };
}

function audit(r) {
  const {nativeQc:q,realignment:a,nativeOrders:n}=r;
  const c=a.censor, k=a.orders.k, support=k.attrition;
  const maxProbe=Math.max(n.k.maxProbeError,n['k-'].maxProbeError);
  const maxCorr=Math.max(...Object.values(a.orders).map(row=>row.correlations.maxIndependentCorrelationError));
  return `<section class="card" id="epi-audit">
    <div class="eyebrow">One 3 T acquisition · 64 × 64 × 24 · 5 mm voxels · 3 seconds per volume</div>
    <h2>Which frames were compared?</h2>
    <div class="metrics">
      ${metric('Stored volumes',support.inputFrames,'Full run')}
      ${metric('After exclusions',c.retained,c.initialDiscard+' initial frames removed')}
      ${metric('Timing targets',support.retained,'Complete time support')}
      ${metric('Adjacent differences',k.pairedDifferences,'Same in every comparison')}
      ${metric('Common voxels',count(q.voxels),'Across eight sectors')}
    </div>
    <p>All ${c.retained} remaining frames met the ${c.fdLimitMm} mm displacement rule. Interpolation lost ${support.edge} targets at the edge
      and ${support.unsupported} more because they depended on excluded frames. Both slice orders use the same targets and voxels.</p>
    <details id="epi-checks"><summary>Motion estimates and numerical checks</summary>
      <div class="grid2 fc-grid"><div><h3>Estimated displacement</h3>
        <div class="fc-key"><span>Median</span><b>${fixed(c.medianFdMm)} mm</b></div>
        <div class="fc-key"><span>95th percentile</span><b>${fixed(c.p95FdMm)} mm</b></div>
        <div class="fc-key"><span>Maximum</span><b>${fixed(c.maxFdMm)} mm</b></div>
        <p class="small">The fit used ${count(a.fitVoxels)} sample points and volume index ${a.referenceIndex} as reference, counting from zero.
          The lowest spatial correlation was ${fixed(a.minFittedCorrelation)}.
          Displacement uses a ${c.radiusMm} mm radius over ${c.differences} differences.</p>
        <p class="small">A nearly symmetric sphere makes rotation hard to identify. No independent measurement verifies the fitted motion.</p>
      </div><div><h3>Agreement with separate calculations</h3>
        <p class="small">Direct voxel sums matched all native means and DVARS values. Across the full run, mean native DVARS was
          ${fixed(q.meanDvars)} over ${q.differences} differences, including the four initial frames.</p>
        <p class="small">At ${count(n.k.probes)} checks per order, solving independently for the cubic weights gave a maximum intensity error
          of ${maxProbe.toExponential(3)} against a limit of 1e−7.</p>
        <p class="small">The model removed an intercept, time and six motion terms, leaving ${k.correlations.residualDf} residual degrees of freedom.
          A separate least-squares solve gave a maximum correlation error of ${maxCorr.toExponential(3)} against a limit of 1e−8.
          The unshifted controls agreed exactly.</p>
      </div></div>
    </details>
  </section>`;
}

function provenance(r) {
  return `<section class="card"><h2>What the phantom can tell us</h2>
    <p>The numerical checks cover one scan of a sphere of water. Scanner noise, drift and interpolation can all change these dependent correlations.
    There is no neuronal signal, independent replication, equipment qualification or clinical validation.</p>
    <p class="small">The scanner metadata omitted <code>SliceEncodingDirection</code>. The strict operator rejected that input.
      Only the third axis matched the 24 offsets. We supplied increasing index (<code>k</code>) in memory following
      ${link('bids','BIDS 1.2.0')}. The reversed order (<code>k-</code>) is a sensitivity check only.
      We have no independent record of the scanner sequence.</p>
    <details id="epi-source"><summary>Reproduce this release</summary>
      <p>The browser verifies the SHA-256 of the ${link('report','published JSON')} and checks the counts, geometry, controls and numerical limits.
        The JSON download preserves its exact bytes. The full image calculations run offline using the
        ${link('reader','source reader')} and ${link('run','analysis script')}.</p>
      <p class="small">Report SHA-256<br><code>${epiDigest}</code></p>
      <p class="small">Plan commit<br><code>${r.protocolCommit}</code></p>
      <p class="small">OpenNeuro revision<br><code>${r.sourceCommit}</code></p>
    </details>
    <p class="method-note">${link('paper','Hsu et al. (2016)')} · ${link('dataset','OpenNeuro ds000172 v1.0.1')} ·
      ${link('release','Release notes')} · ${link('license',r.license)}.
      We acknowledge the OpenfMRI project and NSF grant OCI-1131441 (R. Poldrack, PI).</p>
    <p class="small">${link('plan','Frozen plan')} · ${link('results','Results and replay instructions')}</p>
    <div class="actions"><a class="btn small" href="#research-labs/connectome">Functional connectivity</a>
      <a class="btn small" href="#research-labs/study-inventory">Study inventory</a></div>
  </section>`;
}

export async function renderEpiPhantom(main) {
  main.innerHTML='<p role="status" id="epi-verifying">Verifying the scanner phantom report…</p>';
  const get=key=>$('#epi-'+key,main);
  const loading=get('verifying');
  let evidence;
  try { evidence=await verifiedEpi(); }
  catch {
    if(main.contains(loading)) main.innerHTML=notice('Could not verify the water phantom report. Reopen the complete release in a secure browser context.','warn');
    return;
  }
  if(!main.contains(loading)) return;
  const {report}=evidence;
  main.innerHTML=pageHead('Research / MRI quality control','Water phantom MRI',
    'One 3 T scanner measured a sphere of water 150 times. After realignment, reversing the slice order made the signal slightly smoother while more than doubling the average change in sector correlations.',
    `<button class="btn primary" id="epi-export" type="button">${icon('download',16)} Export report JSON</button>`)+
    `<div class="stack">
    <section class="card">
      <div class="eyebrow">Public scanner data · One acquisition · No human observations</div>
      <h2>Does a smoother signal confirm the slice order?</h2>
      <p>Both orders reduce frame-to-frame changes. Only increasing index follows the dataset’s timing convention.
        The reversed order tests how sensitive the results are to that choice.</p>
      <div class="grid2 fc-grid">
        <label class="field">Spatial processing
          <select id="epi-grid" aria-controls="epi-summary epi-plot epi-detail epi-table">${gridOptions}</select>
        </label>
        <p class="small muted">Each comparison uses 142 targets. Timing adjustment interpolates the original slices
          to 1.5 seconds after each volume begins, before any spatial resampling.</p>
      </div>
      <div id="epi-summary"></div>
      <div class="actions"><button type="button" class="btn small" id="epi-reset">Restore realignment</button>
        <span id="epi-status" role="status" class="small muted"></span></div>
    </section>
    <section class="card">
      <h2>Where did the signal change?</h2>
      <p>Each line joins two timing orders for one sector. The horizontal position shows how far the sector mean moved
        from its unadjusted value across frames, in file intensity units.</p>
      <div class="grid2 fc-grid">
        <div><div class="fc-key" aria-hidden="true"><span>● Increasing index</span><span>■ Reversed</span></div>
          <div id="epi-plot"></div></div>
        <div>
          <label class="field">Inspect a geometric sector
            <select id="epi-sector" aria-controls="epi-plot epi-detail">
              ${report.mask.sectorVoxels.map((v,i)=>`<option value="${i+1}">Sector ${i+1} · ${count(v)} voxels</option>`).join('')}
            </select>
          </label>
          <div id="epi-detail"></div>
          <p id="epi-selection" class="sr-only" role="status"></p>
        </div>
      </div>
      <details id="epi-sectors"><summary>All eight sector measurements</summary>
        <div id="epi-table"></div>
      </details>
      <div class="actions"><button class="btn small" id="epi-csv" type="button">Export sectors CSV</button>
        <span class="small muted">All sectors · Selected spatial processing · Both orders</span></div>
    </section>
    <section class="card">
      <div class="eyebrow">Follow-up · Same acquisition · Native grid only</div>
      <h2>Can interpolation alone make a scan look steadier?</h2>
      <details id="epi-stability">
        <summary>Compare measured changes with the interpolation model</summary>
        <div id="stability-body"></div>
      </details>
    </section>
    <section class="card">
      <div class="eyebrow">Digital motion · One frame from the same scan</div>
      <h2>How closely can realignment recover a known movement?</h2>
      <details id="epi-motion">
        <summary>Compare position errors before and after fitting</summary>
        <div id="motion-body"></div>
      </details>
    </section>
    ${audit(report)}${provenance(report)}</div>`;

  enableStability(get('stability'),report);
  enableMotion(get('motion'),report);
  let current;
  function update() {
    const previous=current;
    current=null;
    get('csv').disabled=true;
    const ids=['summary','plot','detail','table'];
    try {
      const next=evidence.review(get('grid').value,Number(get('sector').value));
      const panels=epiPanels(next);
      for(const key of ids) {
        if(next.grid!==previous?.grid || key==='plot' || key==='detail') get(key).innerHTML=panels[key];
      }
      const wrap=$('.table-wrap',get('table'));
      wrap.tabIndex=0;
      wrap.setAttribute('role','region');
      wrap.setAttribute('aria-label',grids[next.grid]+' sector root mean square shifts');
      if(previous?.grid!==next.grid) get('status').textContent=panels.status;
      get('selection').textContent=panels.selection;
      current=next;
      get('csv').disabled=false;
    } catch {
      for(const id of ids) get(id).replaceChildren();
      get('selection').textContent='';
      get('status').textContent='Unavailable comparison. Restore realignment to continue.';
    }
  }
  get('grid').onchange=get('sector').onchange=update;
  get('reset').onclick=()=>{
    get('grid').value='aligned';
    get('sector').value='1';
    update();
    get('grid').focus();
  };
  get('export').onclick=()=>download('EPI-WATER-PHANTOM-RESULTS.json',evidence.text);
  get('csv').onclick=()=>{
    if(current) download('EPI-WATER-PHANTOM-'+current.grid+'.csv',evidence.csv(current.grid),'text/csv;charset=utf-8');
  };
  update();
}
