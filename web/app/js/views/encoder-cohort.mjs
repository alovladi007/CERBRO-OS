import { $, table, download, esc } from '../ui.mjs';
import { inspectCohorts, replayNames } from '../../../lib/encoder-cohort.mjs';
import { progressPanel, wireProgress } from './encoder-progress.mjs';

const number=x=>x.toLocaleString('en-US');
const points=x=>(x>0?'+':'')+x.toFixed(3);
const time=ms=>(ms/60000).toFixed(2)+' min';
const memory=kib=>(kib/1024).toFixed(1)+' MiB';

export function cohortPanel() {
  return progressPanel()+'<section class="card" id="ec-panel" style="overflow-wrap:anywhere">'+
    '<div class="eyebrow">Rebuild verification · local files</div><h2>Link training to its evaluation</h2>'+
    '<p>Select the original development JSON from <code>eeg_development_join.py</code>. Optionally add the separate '+
    'reports from <code>eeg_cohort_score.py</code>. Each report must match the original development file byte for byte by its recorded SHA-256.</p>'+
    '<p class="small muted">Use only aggregate JSON up to 64 KiB each from the pinned CPython 3.12.16 rebuild. Files stay in this browser. The check cannot verify who ran the scripts, whether they repeated the calculation or whether the recordings and models are genuine.</p>'+
    '<label class="field">Completed development report<input id="ec-dev" type="file" accept=".json,application/json"></label>'+
    '<label class="field">Cohort reports (optional, up to three)<input id="ec-cohorts" type="file" accept=".json,application/json" multiple></label>'+
    '<div class="actions"><button class="btn primary" id="ec-check" disabled>Check linkage</button>'+
    '<button class="btn" id="ec-export" disabled>Save inspection</button><button class="btn" id="ec-clear">Clear files</button></div>'+
    '<p id="ec-status" role="status" aria-live="polite"></p><div id="ec-out"></div></section>';
}

export function renderLinked(report,renderMetrics) {
  const {development:d,studies,missing}=report;
  const groups=Object.values(studies);
  const heading='<h3>Development · 60 participants and 2,692 trials</h3>'+
    '<p>Five folds, 100 fits, 50 matched starts and 4,000 epochs. The separate pre-cue restart check reported the same epoch, loss and 21 parameter tensors.</p>'+
    '<p>Largest absolute validation error · PyTorch '+d.torchError.toExponential(3)+' · NumPy '+d.numpyError.toExponential(3)+'.</p>'+
    '<p><strong>'+number(d.epochsWithTiming)+' of 4,000 epochs with recorded timing.</strong> '+
    (d.epochsWithoutTiming?number(d.epochsWithoutTiming)+' epochs have no timing record. The following measurements cover only the measured blocks. ':'')+
    'CPU '+time(d.recordedCpuMillis)+' · summed block time '+time(d.summedBlockMillis)+' · largest recorded process '+memory(d.peakKiB)+'. Overlapping work means summed times can exceed elapsed time.</p>'+
    '<details><summary>Timing by fold and development fingerprint</summary>'+
    table(['Fold','Blocks','Timed epochs','Missing timing','CPU','Block time','Peak memory'],
      d.folds.map((r,i)=>[i+1,r.blocks,r.epochsWithTiming,r.epochsWithoutTiming,time(r.recordedCpuMillis),time(r.summedBlockMillis),memory(r.largestRecordedProcessKiB)]),
      {numeric:[0,1,2,3,4,5,6]})+
    '<p class="small">Development report SHA-256<br><code>'+esc(d.sha256)+'</code></p></details>'+
    '<h3>Linked evaluations · '+groups.length+' of 3</h3>'+
    (missing.length?'<p id="ec-missing">No linked results for '+missing.map(k=>replayNames[k]).join(', ')+'. Earlier publications remain separate.</p>':'');
  if (!groups.length) return heading;
  return heading+renderMetrics({studies:Object.fromEntries(groups.map(row=>[row.cohort,row.study]))})+
    '<h3>Which trials changed?</h3><p>The two models in each row scored the same trials. Corrected means that only the post-cue encoder was correct. Lost means only the comparator was correct. The trial counts cannot reconstruct an equal-participant mean.</p>'+
    table(['Cohort','Comparator','Both correct','Corrected','Lost','Both wrong'],groups.flatMap(row=>
      ['pre','spatial'].map(k=>{
        const j=row.joint['post-'+k];
        return [replayNames[row.cohort],k==='pre'?'Before cue':'Spatial EEG',j.bothCorrect,j.corrected,j.lost,j.bothWrong];
      })),{numeric:[2,3,4,5]})+
    '<h3>Post-cue change from prior evaluations</h3>'+
    table(['Cohort','Minus Dec 23 (pp)','Minus Dec 24 (pp)'],groups.map(row=>[
      replayNames[row.cohort],points(row.minusDecember23Points),points(row.minusDecember24Points)]),{numeric:[1,2]})+
    '<p class="small muted">The comparisons reuse participants. Rounded changes in percentage points do not identify which trials changed across runs. The 10,000 within-cohort resamples condition on the fitted models. Cue direction can be predictive without voluntary control.</p>';
}

export function wireCohort(main,renderMetrics) {
  wireProgress(main);
  const get=id=>$('#ec-'+id,main);
  const dev=get('dev'), files=get('cohorts'), out=get('out'), status=get('status'), save=get('export'), check=get('check');
  let current=null, seq=0;
  function invalidate() {
    ++seq;
    current=null;
    save.disabled=true;
    check.disabled=!dev.files.length;
    out.replaceChildren();
    status.textContent='';
  }
  dev.onchange=files.onchange=invalidate;
  get('clear').onclick=()=>{
    dev.value=''; files.value=''; invalidate();
    status.textContent='Selected files and inspection cleared.';
  };
  save.onclick=()=>{
    if (current) download('Cerebro-linked-eeg-inspection.json',JSON.stringify(current,null,2));
  };
  check.onclick=async()=>{
    invalidate();
    const request=seq;
    check.disabled=true;
    status.textContent='Checking the development and cohort records…';
    try {
      const report=await inspectCohorts(dev.files[0],files.files);
      if (request!==seq || !out.isConnected) return;
      out.innerHTML=renderLinked(report,renderMetrics);
      for (const [index,region] of [...out.querySelectorAll('.table-wrap')].entries()) {
        region.tabIndex=0;
        region.setAttribute('role','region');
        region.setAttribute('aria-label','EEG inspection '+(index+1)+' · '+
          [...region.querySelectorAll('thead th')].map(cell=>cell.textContent).join(', '));
      }
      current=report;
      status.textContent='The reported training checks and available cohort links are consistent.';
      save.disabled=false;
    } catch {
      if (request===seq && out.isConnected)
        status.textContent='These files could not be linked. Use the original development JSON and one report per cohort from that rebuild.';
    } finally {
      if (request===seq && out.isConnected) check.disabled=!dev.files.length;
    }
  };
}
