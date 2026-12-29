import { $, download, esc, metric, notice, pageHead, table } from '../ui.mjs';
import { VASCULAR_INPUT, VASCULAR_MAX_BYTES, VASCULAR_SCHEMA } from '../../../lib/vascular-review.mjs';
import { enableBoundaries } from './vascular-boundaries.mjs';

const pct=value=>value===null?'—':(100*value).toFixed(1)+'%';
const f3=value=>value===null?'—':value.toFixed(3);
const count=n=>n.toLocaleString('en-US');

function guide(){
  return `<details id="vascular-guide"><summary>Prepare the review files</summary>
    <p>Use the same integer study clock for everyone. Set hour zero independently of any participant. Replace identifiers with stable private codes. Keep the original study, model and protocol records outside this workspace.</p>
    ${table(['JSON field','Required content'],[
      ['schema','<code>'+VASCULAR_INPUT+'</code>'],
      ['sourceSha256','Digest of the reviewed source inventory'],
      ['protocolSha256','Digest of the ordered protocol JSON'],
      ['protocol','Endpoint, model, freeze and timing settings'],
      ['development','Person code and lastOutcomeHour for each participant'],
      ['heldOut','One evaluation row and two masks per person']
    ])}
    <h3>Freeze the protocol</h3>
    <p>Serialize these fields in order as compact JSON before calculating the lowercase SHA-256 digest of its UTF-8 bytes.
    Use <code>endpoint</code> (E plus three digits), <code>modelSha256</code>, <code>freezeHour</code>,
    <code>predictByHours</code>, <code>targetHours</code>, <code>toleranceHours</code> and <code>threshold</code>.
    Specify the endpoint definition separately before examining the holdout.</p>
    <h3>Link the scans and outcomes</h3>
    <p>Each held-out row requires <code>person</code>, <code>site</code> (S plus three digits),
    <code>scanner</code> (M plus three digits), <code>onsetHour</code>, <code>scanHour</code>,
    <code>predictionHour</code>, <code>assessmentHour</code>, <code>probability</code>,
    <code>prediction</code> and <code>outcome</code>. Both binary fields use 0 or 1.
    The <code>reference</code> and <code>predicted</code> objects each contain <code>name</code> and <code>sha256</code> of the exact file, including compression.</p>
    <p>Each pair must share one millimeter grid, with coded transforms and 0/1 labels.
    Use 3-D NIfTI-1, uint8 or int16, without scaling or extensions. Up to 32 million voxels and 64 MiB per image before and after decompression.
    The review accepts up to 2 GiB of files and one billion decoded voxel values across all pairs.</p>
  </details>`;
}

function calibrationPanel(y) {
  if(!y.bins)return '<p class="small muted">The calibration table and plot are withheld because at least one occupied bin has fewer than five people.</p>';
  const x=v=>38+236*v, height=v=>184-158*v;
  return `<div class="grid2 fc-grid">
    <div><svg viewBox="0 0 302 231" width="100%" role="img" aria-label="Observed rates versus average model probabilities. The dashed line represents perfect agreement. Exact values follow.">
      <text x="38" y="13" font-size="11" fill="currentColor">Observed rate</text>
      ${[0,.25,.5,.75,1].map(v=>`<path d="M38 ${height(v)}H274 M${x(v)} 26V184" stroke="var(--line-strong)" opacity=".6"/>
        <text x="32" y="${height(v)+4}" font-size="10" text-anchor="end" fill="currentColor">${v*100}%</text>
        <text x="${x(v)}" y="201" font-size="10" text-anchor="middle" fill="currentColor">${v*100}%</text>`).join('')}
      <path d="M38 184L274 26" fill="none" stroke="currentColor" stroke-dasharray="4 4"/>
      ${y.bins.map(b=>`<circle cx="${x(b.meanProbability)}" cy="${height(b.observedRate)}" r="5" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="1.5"/>`).join('')}
      <text x="156" y="222" text-anchor="middle" font-size="11" fill="currentColor">Mean predicted probability</text>
    </svg></div>
    <div>${table(['Probability bin','People','Predicted','Observed'],y.bins.map(b=>[
      pct(b.lower)+' – '+pct(b.upper),b.people,pct(b.meanProbability),pct(b.observedRate)]),{numeric:[1,2,3]})}
      <p class="small muted">Points above the diagonal indicate that the event occurred more often than predicted.
      Bins include the lower endpoint. Only the final bin includes its upper endpoint. Empty bins are omitted.</p></div>
  </div>`;
}

function grouped(title,rows){
  const body=rows?table(['Group','People','Dice','IoU','Volume MAE (mL)','Predicted','Observed','Brier','ECE'],rows.map(r=>[
    esc(r.code),r.people,pct(r.overlap.meanDice),pct(r.overlap.meanIoU),f3(r.overlap.meanAbsoluteVolumeErrorMl),
    pct(r.outcome.meanProbability),pct(r.outcome.observedRate),f3(r.outcome.brier),pct(r.outcome.expectedCalibrationError)
  ]),{numeric:[1,2,3,4,5,6,7,8]}):'<p class="small muted">Withheld because at least one group contains fewer than five people.</p>';
  return '<h3>'+title+'</h3>'+body;
}

export function vascularResults(r) {
  const {overlap:o,outcome:y,timing:t}=r.overall;
  return `<div class="eyebrow">Later holdout · ${r.holdoutPeople} people · ${r.maskFiles} images</div>
    <h2>Lesion overlap</h2>
    <div class="metrics">${metric('Mean Dice',pct(o.meanDice),o.defined+' defined pairs')}
      ${metric('Mean intersection over union',pct(o.meanIoU))}
      ${metric('Pooled voxel Dice',pct(o.pooledVoxelDice))}
      ${metric('Volume error',f3(o.meanAbsoluteVolumeErrorMl)+' mL','Mean absolute difference')}</div>
    <p>${o.bothEmpty} pairs had two empty masks and were excluded from mean overlap.
      ${o.missed} had a positive reference and an empty prediction.
      ${o.extra} had a positive prediction and an empty reference.</p>
    <p class="small muted">Mean scores weight people equally. Pooled Dice weights voxel contributions across pairs. A dash marks a measurement without a valid denominator.</p>
    <hr class="divider"><h2>Outcome calibration · ${esc(r.endpoint)}</h2>
    <p>The model predicted an average event probability of <strong>${pct(y.meanProbability)}</strong>.
    The observed rate was <strong>${pct(y.observedRate)}</strong> at ${r.targetHours} hours after onset, with a tolerance of ${r.toleranceHours} hours.</p>
    <div class="metrics">${metric('Brier score',f3(y.brier),'Mean squared probability error')}
      ${metric('Calibration gap',(y.calibrationGap*100).toFixed(1)+' pp','Predicted minus observed')}
      ${metric('Expected calibration error',pct(y.expectedCalibrationError),'Five fixed bins')}
      ${metric('Decision threshold',pct(r.threshold),'At or above is positive')}</div>
    ${calibrationPanel(y)}
    ${table(['True positives','False positives','True negatives','False negatives','Sensitivity','Specificity'],[
      [y.tp,y.fp,y.tn,y.fn,pct(y.sensitivity),pct(y.specificity)]],{numeric:[0,1,2,3,4,5]})}
    <hr class="divider"><h2>Site and scanner comparisons</h2>
    <p class="small muted">These two summaries reuse the same people. MAE means mean absolute error. ECE is the weighted absolute gap across probability bins. Small strata can be unstable.</p>
    ${grouped('By site',r.bySite)}<hr class="divider">${grouped('By scanner',r.byScanner)}
    <hr class="divider"><details><summary>Study clock and provenance</summary>
      <p>${r.developmentPeople} development participant${r.developmentPeople===1?'':'s'} contributed outcomes before the freeze.
      Held-out scans occurred an average of ${t.meanScanHours.toFixed(1)} hours after onset.
      Predictions followed at ${t.meanPredictionHours.toFixed(1)} hours and assessments at ${t.meanAssessmentHours.toFixed(1)} hours after onset.</p>
      <p>The declared prediction deadline was ${r.predictByHours} hours after onset.
      We checked ${count(r.voxelValues)} binary voxel values across all image pairs.</p>
      ${[['Manifest',r.manifestSha256],['Protocol',r.protocolSha256],['Source inventory',r.sourceSha256],['Model',r.modelSha256]]
        .map(([name,hash])=>`<p class="small">${name} SHA-256 <code>${esc(hash)}</code></p>`).join('')}
      <p>The browser verifies image and protocol digests. It cannot independently verify the source inventory, model, identities, approvals or time of registration.</p>
    </details>`;
}

export function renderVascularReview(main) {
  main.innerHTML=pageHead('Research / Neurovascular lab','Lesion and outcome review',
    'Compare paired lesion masks and check whether a frozen model’s probabilities match later outcomes at each site and scanner.',
    '<a class="btn" href="#research-labs/aneurysm-review">Aneurysm masks</a> <a class="btn" href="#research-labs">All laboratories</a>')+
    `<section class="card" id="vascular-input">
      <div class="eyebrow">Local review · 5–256 held-out people</div>
      <h2>Check a temporal holdout</h2>
      <p>Development outcomes must precede the freeze. Each new person contributes one scan pair, one prediction and one assessment. We check file hashes, grid alignment and timing before reporting scores.</p>
      ${notice('Use authorized, de-identified research files only. Matching grids cannot prove anatomical alignment. Inspect registration separately. No clinical use.','warn')}
      <div class="grid2 fc-grid">
        <label class="field">Study manifest · JSON up to 2 MiB<input style="max-width:100%" id="vascular-manifest" type="file" accept=".json,application/json"></label>
        <label class="field">Paired lesion masks · NIfTI-1<input style="max-width:100%" id="vascular-masks" type="file" accept=".nii,.nii.gz,.gz" multiple></label>
      </div>
      <div class="actions">
        <button type="button" class="btn primary" id="vascular-run" disabled>Review holdout</button>
        <button type="button" class="btn" id="vascular-clear">Cancel or clear</button>
        <button type="button" class="btn" id="vascular-export" disabled>Export aggregate JSON</button>
      </div>
      <progress style="width:100%" hidden id="vascular-progress" aria-label="Validated mask pairs"></progress>
      <p id="vascular-status" role="status">Choose the manifest and all matching image pairs.</p>
      <p class="small muted">The files stay in this tab. Project history is unchanged. The export includes group codes and study hashes. Keep it private until disclosure review.</p>
      ${guide()}
    </section><section id="vascular-results" class="card" hidden></section>
    <section class="card" id="vascular-boundaries"></section>`;
  const el=id=>$('#vascular-'+id,main);
  const manifest=el('manifest'),masks=el('masks'),run=el('run'),clear=el('clear'),out=el('results'),
    save=el('export'),status=el('status'),progress=el('progress');
  let active=null,report=null;
  const observer=new MutationObserver(()=>{if(!run.isConnected)stop();});
  function stop(){
    active?.terminate();
    active=null;
    observer.disconnect();
    manifest.disabled=masks.disabled=false;
    run.disabled=!manifest.files.length||!masks.files.length;
    progress.hidden=true;
  }
  function reset(){
    stop();
    out.replaceChildren();out.hidden=true;
    report=null;save.disabled=true;
  }
  function changed(){
    reset();
    status.textContent=run.disabled?'Choose the manifest and all matching image pairs.':
      masks.files.length+' images selected. Ready for local review.';
  }
  function makeTablesAccessible(scope){
    for(const wrapper of scope.querySelectorAll('.table-wrap')){
      wrapper.tabIndex=0;wrapper.setAttribute('role','region');
      wrapper.setAttribute('aria-label',Array.from(wrapper.querySelectorAll('th'),th=>th.textContent).join(', '));
    }
  }
  makeTablesAccessible(el('guide'));
  manifest.onchange=masks.onchange=changed;
  clear.onclick=()=>{
    manifest.value=masks.value='';
    reset();
    status.textContent='Local review cleared.';
  };
  enableBoundaries(main,{manifest,masks,clear,input:el('input')});
  save.onclick=()=>{if(report)download('Cerebro-Vascular-Review.json',JSON.stringify(report,null,2));};
  run.onclick=()=>{
    reset();
    if(run.disabled)return;
    const file=manifest.files[0];
    if(!file.size||file.size>VASCULAR_MAX_BYTES||masks.files.length>512){
      status.textContent='Choose one JSON manifest up to 2 MiB and at most 512 masks.';
      return;
    }
    try{
      const worker=active=new Worker(new URL('../../../lib/vascular-review-worker.mjs',import.meta.url),{type:'module'});
      observer.observe(main,{childList:true});
      run.disabled=manifest.disabled=masks.disabled=true;
      progress.hidden=false;progress.value=0;progress.max=1;
      status.textContent='Checking the protocol and participant split…';
      worker.onerror=worker.onmessageerror=()=>{
        if(active===worker){reset();status.textContent='Local worker unavailable. Use HTTPS or localhost.';}
      };
      worker.onmessage=({data})=>{
        if(active!==worker||!run.isConnected)return;
        if(data.done){
          progress.max=data.total;progress.value=data.done;
          status.textContent=`Checked ${data.done} of ${data.total} pairs.`;
          return;
        }
        stop();
        if(data.result?.schema!==VASCULAR_SCHEMA){
          status.textContent=data.error||'Unable to review this study.';
          return;
        }
        report=data.result;
        out.innerHTML=vascularResults(report);out.hidden=false;
        makeTablesAccessible(out);
        save.disabled=false;
        status.textContent=`Reviewed ${report.holdoutPeople} held-out people. No person codes or images are included in the export.`;
      };
      worker.postMessage({manifest:file,files:Array.from(masks.files)});
    }catch{
      reset();
      status.textContent='Unable to start local analysis. Use HTTPS or localhost.';
    }
  };
}
