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

const runs = {
  cho:'Cho · Dec 23 and 24',
  graz:'Graz · Dec 23 and 24',
  source:'PhysioNet · Dec 23 and 24',
  sourceRepeat:'PhysioNet · Dec 23 and 29',
  sourceThreeRuns:'PhysioNet · Dec 23, 24 and 29'
};
const count = n=>n.toLocaleString('en-US');

function band(label,key,row) {
  const {correct,disagreements:[low,high],trials}=row;
  const x=n=>100*n/trials+'%';
  return '<div style="margin-top:.85rem;font-variant-numeric:tabular-nums">'+
    '<div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px">'+
      '<strong>'+label+'</strong>'+
      '<span class="small muted">'+correct.map(count).join(' → ')+' correct</span>'+
      '<span style="margin-left:auto">'+count(low)+' to '+count(high)+' of '+count(trials)+'</span></div>'+
    '<svg data-bound="'+key+'" width="100%" height="18" style="display:block;overflow:visible" aria-hidden="true">'+
      '<line x1="0%" x2="100%" y1="9" y2="9" stroke="var(--line-strong)"/>'+
      '<line x1="50%" x2="50%" y1="1" y2="17" stroke="var(--muted)"/>'+
      '<g stroke="var(--chart-'+(key==='all'?1:2)+')">'+
        '<line data-range="'+key+'" x1="'+x(low)+'" x2="'+x(high)+'" y1="9" y2="9" stroke-width="5"/>'+
        [low,high].map(n=>'<line x1="'+x(n)+'" x2="'+x(n)+'" y1="3" y2="15" stroke-width="2"/>').join('')+
      '</g></svg></div>';
}

// Select only one of the five published comparisons and one of the two
// prespecified windows. Equal totals never imply identical trial decisions.
export function renderBounds(report,choice,period) {
  if (!Object.hasOwn(runs,choice) || !['post','pre'].includes(period)) throw Error('Unknown EEG comparison');
  const historical=report.historical.cohorts;
  const cohort=historical[choice] ?? historical.source;
  const group=Object.hasOwn(historical,choice)?report.historical:report[choice];
  const {left,right,disagreements}=(group===report.historical?cohort:group)[period];
  const correct=left.correct.map((n,i)=>n+right.correct[i]);
  const change=correct[1]-correct[0], [low,high]=disagreements;
  let reading;
  if (correct.length===3) {
    reading='Count a trial once if any of the three runs disagree. At least <strong>'+count(low)+
      '</strong> trials would have different predictions.';
  } else if (!low) {
    reading='Both runs have identical correct counts for each cue. Those counts alone allow up to <strong>'+
      count(high)+'</strong> different predictions.';
  } else {
    reading='The later run got '+count(Math.abs(change))+(change>0?' more':' fewer')+
      ' trials right overall. The cue counts require at least <strong>'+count(low)+'</strong> different predictions.';
  }
  const chart='<figure style="margin:1rem 0"><figcaption><strong>Possible disagreements</strong> · '+
    count(cohort.participants)+' people<br><span class="small muted">Correct answers in run order · '+
    group.order.map(day=>'Dec '+day.slice(-2)).join(' → ')+'</span></figcaption>'+
    band('All cues','all',{correct,disagreements,trials:cohort.trials})+
    band('Left cues','left',left)+band('Right cues','right',right)+
    '<div aria-hidden="true" class="small muted" style="display:flex;justify-content:space-between">'+
    '<span>0%</span><span>50%</span><span>100%</span></div></figure>';
  return {reading,chart};
}

async function wireBounds(root,rebuild) {
  try {
    const {checkedCohortAudit}=await import('../../../lib/encoder-cohort-audit.mjs');
    const {report,text}=await checkedCohortAudit(rebuild);
    if (!root.isConnected) return;
    root.innerHTML='<hr class="divider"><div class="eyebrow">Across training runs · December 2026</div>'+
      '<h3 id="er-bound-title">How many predictions could differ?</h3>'+
      '<p>Assume each run scored the same labeled trials. The published counts limit how many predictions could change. They cannot tell us which ones did.</p>'+
      '<div class="form-grid">'+
      '<label class="field" style="min-width:0;grid-template-columns:minmax(0,1fr)">Cohort and runs'+
        '<select id="er-bound-run">'+Object.entries(runs).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')+'</select></label>'+
      '<label class="field" style="min-width:0;grid-template-columns:minmax(0,1fr)">EEG window'+
        '<select id="er-bound-window"><option value="post">After cue</option><option value="pre">Before cue</option></select></label></div>'+
      '<div id="er-bound-result"><p id="er-bound-reading" class="verdict" role="status" aria-atomic="true"></p>'+
      '<div id="er-bound-chart"></div></div>'+
      '<p class="small muted">Each bar spans the lowest to highest possible share of that row’s trials. These limits have no confidence level. Only PhysioNet has a December 29 result.</p>'+
      '<details><summary>How the limits work</summary>'+
      '<p>For each cue, subtract the smallest correct count from the largest. Add those two differences to find the fewest trials that could disagree.</p>'+
      '<p>Each disagreement needs at least one correct and one incorrect answer. For each cue, total all correct answers and all incorrect answers across the runs. The maximum is the smallest of these two totals and the number of distinct trials.</p>'+
      '<p>Participant scores and other evidence could narrow these limits. Each trial counts once here. The balanced accuracy above gives each person equal weight.</p></details>'+
      '<div class="actions"><button class="btn" type="button" id="er-save-audit">Save all comparisons</button>'+
      '<span class="small muted">Aggregate JSON matches the Python audit.</span></div>';
    const run=$('#er-bound-run',root), period=$('#er-bound-window',root);
    const draw=()=>{
      const {reading,chart}=renderBounds(report,run.value,period.value);
      $('#er-bound-reading',root).innerHTML=reading;
      $('#er-bound-chart',root).innerHTML=chart;
    };
    run.onchange=period.onchange=draw;
    $('#er-save-audit',root).onclick=()=>download('EEG-COHORT-AUDIT.json',text);
    draw();
  } catch {
    if (!root.isConnected) return;
    root.removeAttribute('aria-labelledby');
    root.setAttribute('role','status');
    root.textContent='The cross-run comparison could not be verified against the Python audit. Its chart and download are unavailable.';
  }
}

export async function wireRebuild(main) {
  const status = $('#er-status',main), body = $('#er-body',main);
  if (!status || !body) return;
  try {
    const source = await import('../../../lib/encoder-rebuild.mjs');
    const result = await source.checkedRebuild();
    if (!body.isConnected) return;
    body.innerHTML = evidence(result)+'<section id="er-bounds" aria-labelledby="er-bound-title"></section>';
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
    await wireBounds($('#er-bounds',body),result);
    if (!body.isConnected) return;
    status.className='small muted';
    status.textContent='Development and evaluation reports match · one of three cohorts repeated';
  } catch {
    if (!body.isConnected) return;
    body.replaceChildren();
    status.textContent='The rebuilt EEG evidence could not be verified. Results and downloads are withheld. The earlier studies and local inspector remain available.';
  }
}
