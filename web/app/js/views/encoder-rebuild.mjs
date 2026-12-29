import { $, download, esc, metric, table } from '../ui.mjs';

const titles = {post:'After cue', pre:'Before cue', spatial:'Spatial EEG'};
const percentage = number => (100*number).toFixed(2)+'%';
const signed = number => (number>0?'+':'')+number.toFixed(3).replace('-', '−');
const pp = number => signed(100*number);
const duration = ms => (ms/3600000).toFixed(2)+' h';

export function rebuildPanel() {
  return '<section class="card" id="er-complete" aria-labelledby="er-title" style="overflow-wrap:anywhere">'+
    '<div class="eyebrow">PhysioNet · December 29 rebuild</div>'+
    '<h2 tabindex="-1" id="er-title">How well did the rebuilt model predict the cue?</h2>'+
    '<div role="status" id="er-status">Checking both published EEG reports…</div><div id="er-body"></div></section>';
}

// The plot uses percentage positions, not a viewport-dependent SVG scale.
// Visible numeric intervals and the table remain available without the graphic.
function plot(models) {
  return '<figure id="er-plot" style="margin:1rem 0;border-block:1px solid var(--line);padding:1rem 0">'+
    '<figcaption><strong>Balanced accuracy</strong> · 95% participant intervals</figcaption>'+
    Object.entries(titles).map(([k,title])=>{
      const {balancedAccuracy,bootstrap95:[lo,hi]}=models[k];
      return `<div style="margin-top:12px;font-variant-numeric:tabular-nums">
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:.2rem 1rem;flex-wrap:wrap">
          <strong>${title}</strong><span>${percentage(balancedAccuracy)} &nbsp; <span class="small muted">${percentage(lo)} to ${percentage(hi)}</span></span>
        </div>
        <div aria-hidden="true" style="position:relative;height:20px;display:flex;align-items:center;margin-inline:5px">
          <div style="width:100%;border-top:1px solid var(--line-strong)"></div>
          <div style="position:absolute;left:50%;inset-block:0;border-left:1px dashed var(--muted)"></div>
          <div data-interval="${k}" style="position:absolute;left:${100*lo}%;width:${100*(hi-lo)}%;border-block:2px solid var(--chart-${k==='post'?1:2});border-radius:3px"></div>
          <span data-point="${k}" style="position:absolute;left:${100*balancedAccuracy}%;transform:translateX(-50%);background:var(--chart-${k==='post'?1:2});width:11px;height:11px;border-radius:50%"></span>
        </div></div>`;
    }).join('')+
    '<div class="small muted" style="display:grid;grid-template-columns:1fr 2fr 1fr"><span>0%</span><span style="text-align:center">Chance · 50%</span><span style="text-align:right">100%</span></div></figure>';
}

function evidence(result) {
  const d = result.inspection.development;
  const cohort = result.inspection.studies.source;
  const {study:{models,differences,starts}, joint} = cohort;
  const description = key => {
    const [low, high] = differences['post-'+key].bootstrap95;
    if (low>0) return 'favors the after-cue encoder';
    if (high<0) return 'favors '+titles[key].toLowerCase();
    return 'includes zero';
  };
  return '<p>On the same 43 held-out people and 1,918 trials, the after-cue encoder reached <strong id="er-accuracy">'+
    percentage(models.post.balancedAccuracy)+'</strong>. The paired interval against spatial EEG '+description('spatial')+
    '. The other 60 people supplied the 2,692 development trials.</p>'+
    '<p class="small">Graz and Cho were unavailable for this rebuild. The two earlier studies below have separate transfer results. All three use previously studied participants. Cues may influence predictions, so these results cannot establish voluntary control.</p>'+
    plot(models)+
    '<h3>What changed on the same trials?</h3><p>Each person has equal weight. Within each person, left and right instructions receive equal weight. A positive paired difference favors the after-cue encoder.</p>'+
    table(['After cue minus','Change (pp)','Paired 95% interval (pp)','Corrected trials','New errors'],
      ['pre','spatial'].map(k=>{
        const delta=differences['post-'+k], paired=joint['post-'+k];
        return [titles[k],pp(delta.change),delta.bootstrap95.map(pp).join(' to '),paired.corrected,paired.lost];
      }),{numeric:[1,2,3,4]})+
    '<p class="small muted">The intervals use 10,000 paired resamples of people with the fitted models held fixed. Raw trial counts have different weights and cannot recover the participant mean.</p>'+
    '<details id="er-trials"><summary>Inspect class errors and training variability</summary>'+
    table(['Method','Left correct','Left called right','Right called left','Right correct','People above 50%','Tied','Below'],
      Object.entries(titles).map(([k,title])=>[title,...models[k].confusion.flat(),models[k].above,models[k].tied,models[k].below]),
      {numeric:[1,2,3,4,5,6,7]})+
    '<h3>Ten five-fold starts</h3>'+
    table(['Window','Lowest','Mean','Highest'],['pre','post'].map(k=>[titles[k],percentage(starts[k].min),percentage(starts[k].mean),percentage(starts[k].max)]),{numeric:[1,2,3]})+
    '<p>The score above averages probabilities across all 50 after-cue fits before classifying a trial. This table shows the range across ten smaller five-fit ensembles.</p>'+
    '<p id="er-priors">After-cue change from December 23 was '+signed(cohort.minusDecember23Points)+
    ' percentage points and from December 24 was '+signed(cohort.minusDecember24Points)+
    ' percentage points. Aggregate scores cannot identify exactly which trials changed across studies.</p></details>'+
    '<details id="er-receipts"><summary>Check 100 fits, 50 pairs and training interruptions</summary>'+
    '<div class="metrics">'+metric('Verified epochs','4,000','5 folds × 800')+metric('Timed epochs',d.epochsWithTiming.toLocaleString('en-US'),d.epochsWithoutTiming.toLocaleString('en-US')+' without timing')+
    metric('Recorded CPU',duration(d.recordedCpuMillis),'Measured blocks only')+metric('Largest process',(d.peakKiB/1024).toFixed(1)+' MiB','Reported block peak')+'</div>'+
    '<p>Each fold produced ten before-and-after pairs. The largest absolute discrepancy in replayed validation loss was '+d.torchError.toExponential(3)+
    ' for PyTorch and '+d.numpyError.toExponential(3)+' for NumPy. The first before-cue fit matched the recovery test in its selected epoch, loss and all 21 tensors.</p>'+
    table(['Fold','Blocks','Timed epochs','Missing timing','CPU time','Block time'],
      d.folds.map((v,i)=>[i+1,v.blocks,v.epochsWithTiming,v.epochsWithoutTiming,duration(v.recordedCpuMillis),duration(v.summedBlockMillis)]),
      {numeric:[0,1,2,3,4,5]})+
    '<p>Work overlapped between folds. Adding block times does not measure elapsed time. Timing gaps from interrupted blocks remain unknown.</p>'+
    '<p class="small">Development SHA-256<br><code>'+esc(result.developmentDigest)+'</code></p>'+
    '<p class="small">Evaluation SHA-256<br><code>'+esc(result.sourceDigest)+'</code></p></details>'+
    '<div class="actions"><button class="btn" id="er-save-join">Save development JSON</button>'+
    '<button class="btn" id="er-save-score">Save evaluation JSON</button>'+
    '<button class="btn" id="er-open-check">Check these files locally</button></div>'+
    '<p class="small muted">Downloads contain aggregate evidence only. The browser checks the file digests and their internal links. It does not rerun training.</p>';
}

export async function wireRebuild(main) {
  const status = $('#er-status',main), body = $('#er-body',main);
  if (!status || !body) return;
  try {
    const source = await import('../../../lib/encoder-rebuild.mjs');
    const result = await source.checkedRebuild();
    if (!body.isConnected) return;
    body.innerHTML = evidence(result);
    body.querySelectorAll('.table-wrap').forEach((region,index)=>{
      region.tabIndex=0;
      region.setAttribute('role','region');
      region.setAttribute('aria-label',['Paired trial changes','Class errors','Training starts','Timing by fold'][index]);
    });
    $('#er-save-join',body).onclick=()=>download('EEG-DEVELOPMENT-JOIN.json',source.developmentText);
    $('#er-save-score',body).onclick=()=>download('EEG-SOURCE-REPLAY.json',source.sourceText);
    $('#er-open-check',body).onclick=()=>{
      const input=$('#ec-dev',main);
      input?.scrollIntoView({block:'center'});
      input?.focus({preventScroll:true});
    };
    status.className='small muted';
    status.textContent='Development and evaluation reports match · one of three cohorts repeated';
  } catch {
    if (!body.isConnected) return;
    body.replaceChildren();
    status.textContent='The rebuilt EEG evidence could not be verified. Results and downloads are withheld. The earlier studies and local inspector remain available.';
  }
}
