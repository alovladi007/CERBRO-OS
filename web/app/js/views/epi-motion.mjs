import { $, download, metric, notice, table } from '../ui.mjs';
import { kinds, verifiedMotion, motionLinks, motionDigest } from '../../../lib/epi-motion.mjs';

const link=(key,label)=>`<a href="${motionLinks[key]}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const fixed=(v,d=5)=>v.toFixed(d).replace('-','−');
const signed=(v,d=5)=>(v>0?'+':'')+fixed(v,d);
const command=r=>signed(r.command,r.unit==='mm'?2:3)+' '+r.unit;
const count=n=>n.toLocaleString('en-US');

// Paired rows share one absolute mm axis across magnitudes, axes and movement types.
function errorPlot(group,axis) {
  const x=v=>42+248*v;
  const y=i=>20+29*i;
  return `<svg width="100%" viewBox="0 0 324 203" font-size="13" fill="currentColor" aria-hidden="true" focusable="false">
    <rect x="0" y="${y(group.findIndex(r=>r.axis===axis))-13}" width="323" height="55" rx="5" fill="var(--accent-soft)"/>
    ${[0,.25,.5,.75,1].map(t=>`<path d="M${x(t)} 3V181" stroke="var(--line-strong)" stroke-dasharray="3 3"/>
      <text text-anchor="middle" x="${x(t)}" y="199">${t}</text>`).join('')}
    ${group.map((r,i)=>`<g transform="translate(0 ${y(i)})" data-motion-row="${r.axis}${i%2?'plus':'minus'}">
      <text x="8" y="4" font-weight="${axis===r.axis?'bold':'normal'}">${r.command>0?'+':'−'}${r.axis}</text>
      <path d="M${x(r.baselineRmsMm)} 0H${x(r.fit.rmsMm)}" stroke="var(--ink-2)" stroke-width="1.5"/>
      <rect x="${x(r.baselineRmsMm)-4}" y="-4" width="8" height="8" fill="var(--chart-2)"/>
      <circle cx="${x(r.fit.rmsMm)}" r="5" fill="var(--accent)"/>
    </g>`).join('')}
  </svg>`;
}

function pairTable(minus,plus) {
  const rows=[
    ['Estimate, '+minus.unit,r=>signed(r.fit.signedEstimate,6)],
    ['Before, mm',r=>fixed(r.baselineRmsMm)],
    ['After, mm',r=>fixed(r.fit.rmsMm)],
    ['Reduction, mm',r=>fixed(r.fit.improvementMm)],
    ['Other axes, mm',r=>fixed(r.fit.offAxisFdMm)],
    ['Fitted FD, mm',r=>fixed(r.fit.fdMm)]
  ];
  return table(['Command',command(minus),command(plus)],
    rows.map(([name,f])=>[name,f(minus),f(plus)]),{numeric:[1,2]});
}

export function motionPanels({group,minus,plus,pair,counts}) {
  const label=kinds[pair.kind]+' '+pair.axis, amplitude=command(plus).slice(1);
  const fd=r=>r.fit.aboveLimit?'above':'at or below';
  const phrase=fd(minus)===fd(plus)?`Both fits are ${fd(minus)} the 0.5 mm threshold.`:
    `The negative command is ${fd(minus)} the threshold and the positive is ${fd(plus)} it.`;
  return {
    plot:`<h3>Position error in millimeters</h3>
      <div class="fc-key"><span>● After fitting</span><span>■ Before fitting</span></div>
      ${errorPlot(group,pair.axis)}
      <p class="small">Each line compares the same movement before and after fitting. Farther left means less error.
        The highlighted rows show the selected world axis. All ${group.length} commands use ±${amplitude}.</p>
      <p class="small muted">${counts.improved} of ${group.length} improved in this group.
        ${counts.tied} tied, ${counts.worse} worsened and ${counts.refused} were refused.</p>`,
    detail:`<h3 id="motion-selection">${label} · ±${amplitude}</h3>
      ${pairTable(minus,plus)}
      <p class="small">Equal and opposite estimates would sum to zero. The absolute sum here is
        <strong id="motion-asymmetry">${fixed(pair.absoluteSum,7)} ${pair.unit}</strong>.</p>
      <p class="small" id="motion-fd">Commanded FD is ${fixed(plus.truthFdMm,2)} mm. ${phrase}
        The other five components contribute to fitted FD even though only one was commanded.</p>`,
    status:`${label}. RMS error fell from ${fixed(minus.baselineRmsMm)} to ${fixed(minus.fit.rmsMm)} mm for ${command(minus)}, and from ${fixed(plus.baselineRmsMm)} to ${fixed(plus.fit.rmsMm)} mm for ${command(plus)}. ${phrase}`
  };
}

function allCases(rows) {
  const headings=['Component','Command','Estimate','Before, mm','After, mm','Reduction, mm','Other axes, mm',
    'FD, mm','Over 0.5 mm','Correlation before','Correlation after','Result'];
  return table(headings,rows.map(r=>[kinds[r.kind]+' '+r.axis,command(r),signed(r.fit.signedEstimate,7)+' '+r.unit,
    fixed(r.baselineRmsMm,6),fixed(r.fit.rmsMm,6),fixed(r.fit.improvementMm,6),fixed(r.fit.offAxisFdMm,6),
    fixed(r.fit.fdMm,6),r.fit.aboveLimit?'Yes':'No',fixed(r.fit.initialCorrelation,7),fixed(r.fit.finalCorrelation,7),r.status]),
    {numeric:[1,2,3,4,5,6,7,9,10]});
}

function body(r) {
  const {primary:p,fdByLevel:fd,sham,mask,maxErrors:errors}=r;
  const max=Math.max(...r.cases.map(c=>c.fit.rmsMm));
  const fields=[
    ['kind','Movement',Object.entries(kinds)],
    ['axis','World axis',[['X','X'],['Y','Y'],['Z','Z']]],
    ['level','Command size',[['low','Low · 0.25 mm FD'],['high','High · 1.00 mm FD']]]
  ];
  return `<p>We digitally moved one measured frame in both directions on three axes. The fitter reduced
    geometric error in <strong id="motion-primary">${p.improved} of ${p.total}</strong> commands.
    Some error remained every time, even when image correlation was high.</p>
    <div class="metrics">
      ${metric('Largest residual',fixed(max,6)+' mm','RMS position error')}
      ${metric('Correct FD decisions',`${fd.low.correct+fd.high.correct} of ${p.total}`,'12 low and 12 high')}
      ${metric('Zero command',fixed(sham.rmsMm,2)+' mm','Separate control')}
    </div>
    <p class="small">Root mean square (RMS) error measures the distance from known positions across
      ${count(mask.measurementVoxels)} voxel centers. Framewise displacement (FD) adds absolute translations
      and rotations, counting each radian as 50 mm.</p>
    <div class="grid3 fc-grid">${fields.map(([id,label,options])=>`<label class="field">${label}
      <select id="motion-${id}" aria-controls="motion-plot motion-detail">
        ${options.map(([value,text])=>`<option value="${value}">${text}</option>`).join('')}
      </select></label>`).join('')}</div>
    <div class="grid2 fc-grid"><div id="motion-plot"></div><div id="motion-detail"></div></div>
    <p class="sr-only" role="status" id="motion-status"></p>
    <details id="motion-values"><summary>All 24 commands, correlations and displacement decisions</summary>
      <p class="small">Both magnitudes sit away from the threshold. The estimated FD crossed 0.5 mm for
        ${fd.high.correct} of 12 high commands and ${fd.low.incorrect} of 12 low commands.
        A correct decision can still leave a large position error.</p>
      ${allCases(r.cases)}
    </details>
    <details id="motion-method"><summary>Known positions, zero control and verification</summary>
      <p class="small">Each command starts from native volume index ${r.referenceIndex}, counting from zero.
        The digital movement uses trilinear interpolation and zero beyond the image boundary.
        The six-parameter fitter starts at zero and uses cubic interpolation at ${count(r.policy.fitSamples)} locations
        from a ${count(mask.fitMaskVoxels)}-voxel mask. Evaluation and fit points can overlap.</p>
      <p class="small">A reduction above 10⁻⁷ mm counts as improvement. Refused fits stay in the denominator.
        The zero-command image matched the measured frame bit for bit. Its fitted displacement was
        ${sham.fdMm} mm with correlation ${sham.finalCorrelation}. A separate calculation agreed on the fitted map
        to within ${errors.fittedMapMm.toExponential(3)} mm.</p>
      <p class="small">Two independent process executions produced the same JSON. The browser checks
        its digest, earlier acquisition, command order, paired results and thresholds. The offline verifier
        performs the image calculations.</p>
      <p class="small">Motion report SHA-256<br><code>${motionDigest}</code></p>
      <p class="small">${link('plan','Frozen plan')} · ${link('method','Verifier')} ·
        ${link('results','Results and reproduction')} · ${link('report','Published JSON')}</p>
    </details>
    <p class="method-note">All movements were digital and share one frame from this same water-phantom scan.
      No new scan, human observation or physical motion measurement was added. Resampling, 5 mm voxels and
      the sphere’s symmetry can affect estimates. These results cannot establish device or clinical accuracy.</p>
    <div class="actions"><button class="btn small" type="button" id="motion-export">Export motion JSON</button>
      <button class="btn small" type="button" id="motion-reset">Restore first pair</button></div>`;
}

function labelTable(host,label) {
  const wrapper=$('.table-wrap',host);
  wrapper.tabIndex=0;
  wrapper.setAttribute('role','region');
  wrapper.setAttribute('aria-label',label);
}

export function enableMotion(details,base) {
  const host=$('#motion-body',details);
  let requested=false;
  details.ontoggle=async()=>{
    if(!details.open||requested) return;
    requested=true;
    host.innerHTML='<p role="status">Checking the digital motion report…</p>';
    let evidence;
    try { evidence=await verifiedMotion(base); }
    catch {
      if(host.isConnected) host.innerHTML=notice('Could not verify digital motion against the original phantom study.','warn');
      return;
    }
    if(!host.isConnected) return;
    host.innerHTML=body(evidence.report);
    const get=id=>$('#motion-'+id,host);
    labelTable(get('values'),'All digital motion commands and fitted measurements');
    function update() {
      try {
        const pair=evidence.review(get('kind').value,get('axis').value,get('level').value);
        const panels=motionPanels(pair);
        get('plot').innerHTML=panels.plot;
        get('detail').innerHTML=panels.detail;
        labelTable(get('detail'),get('selection').textContent+' position errors and displacement');
        get('status').textContent=panels.status;
      } catch {
        get('plot').replaceChildren();
        get('status').textContent='Unknown movement. Restore the first pair.';
        get('detail').innerHTML=notice(get('status').textContent,'warn');
      }
    }
    for(const id of ['kind','axis','level']) get(id).onchange=update;
    get('reset').onclick=()=>{
      for(const id of ['kind','axis','level']) get(id).selectedIndex=0;
      update();
      get('kind').focus();
    };
    get('export').onclick=()=>download('EPI-MOTION-RECOVERY-RESULTS.json',evidence.text);
    update();
  };
  if(details.open) void details.ontoggle();
}
