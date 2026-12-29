import {$,download,esc,metric,table} from '../ui.mjs';
import {BOUNDARY_METHOD} from '../../../lib/lesion-boundaries.mjs';
import {BOUNDARY_INPUT,BOUNDARY_SCHEMA} from '../../../lib/vascular-boundaries.mjs';

const pct=x=>x==null?'—':(x*100).toFixed(2)+'%';
const mm=x=>x==null?'—':(x>0&&x<.001?x.toPrecision(3):x.toFixed(3))+' mm';
const num=x=>x.toLocaleString('en-US');
const errors=(a,n)=>num(a)+' / '+num(n);
const pairs={
  measured:'Both masks contain foreground. The distance compares nearest boundary points in each direction.',
  predictionEmpty:'The prediction is empty. Every reference point is missed. HD95 is undefined.',
  referenceEmpty:'The reference is empty. Every predicted point is excess. HD95 is undefined.',
  bothEmpty:'Both masks are empty. Neither distance nor Dice has a denominator.'
};

export function boundaryPairResults(r){
  return `<hr class="divider"><div class="eyebrow">Single pair · ${r.toleranceMm} mm tolerance · no export</div>
    <h3>Boundary agreement</h3><p>${pairs[r.status]}</p>
    <div class="metrics">${metric('Surface Dice',pct(r.surfaceDice),'Boundary voxel centres')}
      ${metric('HD95',mm(r.hd95Mm),'Larger directional distance')}
      ${metric('Voxel Dice',pct(r.voxelDice),'Exact label overlap')}</div>
    ${table(['From','Outside tolerance / total','95th percentile'],[
      ['Reference · missed',errors(r.missedPoints,r.referencePoints),mm(r.reference95Mm)],
      ['Prediction · excess',errors(r.excessPoints,r.predictedPoints),mm(r.predicted95Mm)]
    ],{numeric:[1,2]})}
    <p class="small muted">A dash means undefined. Each side uses the nearest point on the other boundary. Multiple points can share a match.</p>`;
}

function grouped(rows){
  const label=row=>esc(row.code??'All people');
  const pointRatio=(p,x,y)=>p?errors(p[x],p[y]):'—';
  return `<h3>Mean scores by person</h3>
    ${table(['Scanner','People','Dice pairs','Surface Dice','Voxel Dice','HD95 pairs','Mean HD95'],
      rows.map(r=>[label(r),r.people,r.definedDice,pct(r.meanSurfaceDice),pct(r.meanVoxelDice),
        r.definedHd95,mm(r.meanHd95Mm)]),{numeric:[1,2,3,4,5,6]})}
    <h3>Boundary points by direction</h3>
    <p>Missed points belong to the reference. Excess points belong to the prediction. Each lies farther from the other boundary than the chosen tolerance, or has no counterpart.</p>
    ${table(['Scanner','Missed / reference','Excess / predicted','Pooled surface Dice'],
      rows.map(r=>[label(r),pointRatio(r.points,'missedPoints','referencePoints'),
        pointRatio(r.points,'excessPoints','predictedPoints'),pct(r.points?.pooledSurfaceDice)]),{numeric:[1,2,3]})}
    <p class="small muted">The pooled score gives more weight to masks with more boundary points. The means above weight each person equally.</p>
    <details><summary>Empty masks and directional support</summary>
      ${table(['Scanner','Both empty','Only reference empty','Only prediction empty','Positive references','Positive predictions'],
        rows.map(r=>[label(r),r.bothEmpty,r.referenceEmpty,r.predictionEmpty,r.referencePeople,r.predictedPeople]),
        {numeric:[1,2,3,4,5]})}
    </details>`;
}

export function boundaryStudyResults(r){
  const o=r.overall;
  return `<hr class="divider"><div class="eyebrow">${o.people} people · ${r.maskFiles} masks · ${r.toleranceMm} mm tolerance</div>
    <h3>Overall boundary agreement</h3>
    <div class="metrics">${metric('Mean surface Dice',pct(o.meanSurfaceDice),o.definedDice+' defined pairs')}
      ${metric('Mean HD95',mm(o.meanHd95Mm),o.definedHd95+' defined pairs')}
      ${metric('Mean voxel Dice',pct(o.meanVoxelDice),o.definedDice+' defined pairs')}</div>
    <p>${o.bothEmpty} pairs had two empty masks. ${o.predictionEmpty} had only an empty prediction and ${o.referenceEmpty} had only an empty reference.
    A single empty mask scores zero on both Dice measures. Two empty masks are excluded. HD95 needs two nonempty boundaries.</p>
    ${r.byScanner?'':'<p class="notice">Scanner breakdown withheld. At least one scanner or measurement has only 1–4 contributing people.</p>'}
    <p class="small muted">A dash means undefined or withheld. Means require five contributing people, and pooled points require five per nonempty side.</p>
    ${grouped([o,...(r.byScanner||[])])}
    <details><summary>Review settings and provenance</summary>
      <p>${num(r.voxelValues)} binary values checked. The tolerance came from ${r.protocolSha256?'a separate setting outside the original outcome protocol':'the mask-only manifest'}.
      File digests verify bytes. They cannot establish approval, scanner identity or a prospective freeze.</p>
      ${[['Analysis',r.analysisSha256],['Manifest',r.manifestSha256],['Source',r.sourceSha256],['Vascular protocol',r.protocolSha256]]
        .filter(([,value])=>value).map(([key,value])=>`<p class="small">${key} SHA-256 <span class="review-digest">${esc(value)}</span></p>`).join('')}
    </details>
    <p class="small muted">Scanner summaries reuse the same people as the overall result. Acquisition, case mix and annotation differences can affect these scores.</p>`;
}

function picker(id,title,multiple=false){
  return `<label class="field">${title}<input id="boundary-${id}" style="max-width:100%" type="file" accept=".nii,.nii.gz,.gz" ${multiple?'multiple':''}></label>`;
}

function controls(){
  return `<div class="eyebrow">Private mask review · physical distance</div>
    <h2>Compare lesion boundaries</h2>
    <p>How closely do two outlines agree in millimeters? Choose a tolerance from your study plan before inspecting results. Use authorized, de-identified 3-D masks on the same verified grid.</p>
    <div class="grid2 fc-grid">
      <label class="field">Review type<select id="boundary-mode">
        <option value="single">Single pair · no export</option>
        <option value="batch">Scanner groups · manifest</option>
        <option value="holdout">Reuse holdout files above</option>
      </select></label>
      <label class="field">Boundary tolerance in mm · 0 to 100
        <input id="boundary-tolerance" type="number" inputmode="decimal" min="0" max="100" step="any" required autocomplete="off">
      </label>
    </div>
    <div id="boundary-single"><div class="grid2 fc-grid">
      ${picker('reference','Reference mask')}${picker('predicted','Predicted mask')}
    </div></div>
    <div id="boundary-batch" hidden><div class="grid2 fc-grid">
      <label class="field">Mask-only or vascular manifest<input id="boundary-manifest" style="max-width:100%" type="file" accept=".json,application/json"></label>
      ${picker('masks','All paired masks',true)}
    </div></div>
    <div id="boundary-holdout" hidden><p>Select the vascular manifest and masks in the holdout section above. This separate review checks the original study rules. Its boundary tolerance is outside the outcome protocol.</p></div>
    <div class="actions">
      <button type="button" class="btn primary" id="boundary-run" disabled>Measure boundaries</button>
      <button type="button" class="btn" id="boundary-clear">Cancel or clear boundaries</button>
      <span id="boundary-download"><button type="button" class="btn" id="boundary-export" disabled>Export scanner JSON</button></span>
    </div>
    <progress hidden id="boundary-progress" style="width:100%" aria-label="Mask pairs checked"></progress>
    <p id="boundary-status" role="status"></p>
    <p class="small muted">Files stay in this tab. No project history is saved. Scanner exports include coded groups, hashes and empty counts. Review disclosure risk before sharing. Clear reused holdout files separately above.</p>
    <details id="boundary-guide"><summary>How to prepare and interpret the comparison</summary>
      <h3>Choose the masks</h3>
      <p>Use unscaled binary uint8 or int16 NIfTI-1 with coded millimeter geometry, without extensions.
      The limit is 64 MiB compressed and expanded, 32 million voxels and 150,000 boundary points per mask. Each run allows 1 GiB of files, 512 million voxel values and two million points.
      A failed check, search limit or two-minute timeout stops the whole review.</p>
      <h3>Prepare scanner groups</h3>
      <p>Use 5–256 people, one pair per person, and a JSON file up to 2 MiB. For a mask-only manifest use exactly
      <code>schema</code> set to <code>${BOUNDARY_INPUT}</code>, <code>sourceSha256</code> for the reviewed inventory,
      <code>toleranceMm</code> matching this setting and <code>pairs</code> as a list.</p>
      <p>Each row has <code>person</code> (a private code), <code>scanner</code> (M plus three digits),
      <code>reference</code> and <code>predicted</code>. Each image has a distinct coded <code>name</code> ending in .nii or .nii.gz and
      a lowercase <code>sha256</code> of the exact file. A vascular manifest also works. In that case specify the tolerance separately.</p>
      <h3>Read the scores</h3>
      <p>A foreground voxel is on the boundary if a face touches background or the outside of the grid.
      We use the voxel centre and the full physical transform. Surface Dice is the fraction of boundary points within tolerance in both directions combined. This gives each centre one vote, regardless of physical surface area.</p>
      <p>HD95 takes the larger of the two directional 95th percentiles of nearest distances, rounding the rank up.
      A small HD95 can hide isolated errors. Header agreement cannot establish anatomical registration. These descriptive scores have no clinical threshold.</p>
    </details>
    <div id="boundary-results" hidden></div>`;
}

export function enableBoundaries(main,holdout){
  const panel=$('#vascular-boundaries',main);
  panel.innerHTML=controls();
  const el=id=>$('#boundary-'+id,panel);
  const mode=el('mode'),tolerance=el('tolerance'),run=el('run'),save=el('export'),out=el('results');
  const status=el('status'),progress=el('progress');
  const local=['reference','predicted','manifest','masks'].map(el);
  const [reference,predicted,manifest,masks]=local;
  let active=null,timer=null,report=null;
  const observer=new MutationObserver(()=>{if(!panel.isConnected)stop();});
  function selection(){
    if(mode.value==='single')return {files:[reference.files[0],predicted.files[0]]};
    const source=mode.value==='batch'?{manifest,masks}:holdout;
    return {manifest:source.manifest.files[0],files:Array.from(source.masks.files)};
  }
  function guidance(){
    if(!tolerance.validity.valid||!Number.isFinite(tolerance.valueAsNumber))return 'Enter a tolerance from 0 to 100 mm.';
    const data=selection();
    if(mode.value==='single')return data.files.every(Boolean)?'':'Select a reference and a prediction.';
    return data.manifest&&data.files.length?'':'Choose a manifest and all paired masks.';
  }
  function stop(){
    if(active){
      active.terminate();
      active=null;
      holdout.input.inert=false;
    }
    clearTimeout(timer);
    observer.disconnect();
    progress.hidden=true;
    for(const field of [mode,tolerance,...local])field.disabled=false;
    run.disabled=!!guidance();
  }
  function reset(message){
    stop();
    report=null;
    save.disabled=true;
    out.replaceChildren();
    out.hidden=true;
    status.textContent=message||guidance()||'Ready for local review.';
  }
  function changeMode(){
    for(const key of ['single','batch','holdout'])el(key).hidden=mode.value!==key;
    for(const field of local)field.value='';
    el('download').hidden=mode.value==='single';
    reset();
  }
  changeMode();
  mode.onchange=changeMode;
  for(const field of local)field.onchange=()=>reset();
  tolerance.oninput=()=>reset();
  for(const field of [holdout.manifest,holdout.masks,holdout.clear]){
    field.addEventListener(field===holdout.clear?'click':'change',()=>{if(mode.value==='holdout')reset();});
  }
  el('clear').onclick=()=>{
    tolerance.value='';
    changeMode();
    status.textContent='Boundary review cleared.';
  };
  save.onclick=()=>{
    if(report)download('Cerebro-Scanner-Boundaries.json',JSON.stringify(report,null,2));
  };
  run.onclick=()=>{
    reset();
    if(run.disabled)return;
    if(holdout.manifest.disabled){reset('Finish or clear the holdout review first.');return;}
    const selected=selection();
    if(selected.files.length>512){reset('Choose at most 512 masks.');return;}
    try{
      const worker=active=new Worker(new URL('../../../lib/vascular-boundaries-worker.mjs',import.meta.url),{type:'module'});
      observer.observe(main,{childList:true});
      holdout.input.inert=true;
      for(const field of [mode,tolerance,...local,run])field.disabled=true;
      status.textContent='Checking geometry and boundary points…';
      progress.removeAttribute('value');progress.hidden=false;
      timer=setTimeout(()=>{if(active===worker)reset('Two-minute review limit reached. No results retained.');},120000);
      worker.onerror=worker.onmessageerror=()=>{
        if(active===worker)reset('Local worker unavailable. Use HTTPS or localhost.');
      };
      worker.onmessage=({data})=>{
        if(active!==worker||!panel.isConnected)return;
        if(data.done){
          progress.max=data.total;progress.value=data.done;
          status.textContent=`Checked ${data.done} of ${data.total} pairs.`;
          return;
        }
        stop();
        if(mode.value==='single'&&data.pair?.method===BOUNDARY_METHOD){
          out.innerHTML=boundaryPairResults(data.pair);
          status.textContent='One pair checked. Single-pair measurements stay in this view.';
        }else if(mode.value!=='single'&&data.result?.schema===BOUNDARY_SCHEMA){
          report=data.result;
          out.innerHTML=boundaryStudyResults(report);
          save.disabled=false;
          status.textContent=`Reviewed ${report.overall.people} people. Only group summaries can be exported.`;
        }else{
          reset(data.error||'Unable to review masks.');
          return;
        }
        out.hidden=false;
        for(const wrapper of out.querySelectorAll('.table-wrap')){
          wrapper.tabIndex=0;
          wrapper.setAttribute('role','region');
          wrapper.setAttribute('aria-label',Array.from(wrapper.querySelectorAll('th'),th=>th.textContent).join(', '));
        }
      };
      worker.postMessage({...selected,mode:mode.value,toleranceMm:tolerance.valueAsNumber});
    }catch{reset('Unable to start the local boundary analysis.');}
  };
}
