import { $, metric, download, notice, table } from '../ui.mjs';
import { clockText, clockSha256, reviewTrainingClock, gapReview } from '../../../lib/encoder-restart-clock.mjs';

const seconds=x=>x.toLocaleString('en-US')+' s';
const boundaries={
  'signal-9':'Forced exit · signal 9',
  'stop-request':'Supervisor stop request',
  budget:'Planned block end',
  complete:'Final block'
};
function bars(result,limit) {
  const span=Math.max(limit,result.maximum);
  const line=100*limit/span;
  return '<p class="small">Seconds from the recorded boundary to the next launch. The vertical mark is your selected limit. Each row uses the same scale from 0 to '+seconds(span)+'.</p>'+
    result.rows.map(r=>{
      const width=100*r.nextLaunchSeconds/span;
      return `<div style="display:grid;grid-template-columns:4.7em minmax(0,1fr) 5em;align-items:center;gap:8px;margin:9px 0">
        <span>Run ${r.attempt}</span>
        <div aria-hidden="true" style="position:relative;height:12px;background:var(--bg-sunken)">
          <div style="height:100%;width:${width}%;background:var(--accent)"></div>
          <i style="position:absolute;inset-block:-4px;left:calc(${line}% - 1px);border-left:2px solid var(--accent-2)"></i>
        </div>
        <span style="text-align:right;font-variant-numeric:tabular-nums">${seconds(r.nextLaunchSeconds)}</span>
      </div>`;
    }).join('');
}

export function timelineSummary(clock,kind,limit) {
  const result=gapReview(clock,kind,limit);
  return '<div class="metrics">'+
    metric('Relaunched within '+seconds(limit),result.within+' / '+result.count,'Observed launches only')+
    metric('Median gap',seconds(result.median),'Range '+seconds(result.minimum)+' to '+seconds(result.maximum))+
    metric('Epochs retained',String(result.savedEpochs),'Across these '+result.count+' attempts')+'</div>'+
    bars(result,limit)+
    (kind==='stop-request'?'<p>These two start times are measured from the request to stop. Exact exit times are unavailable.</p>':
      kind==='budget'?'<p>These blocks ended normally at their budget. Their gaps include scheduling between blocks.</p>':
      '<p>Signal 9 identifies a forced exit. The signal alone does not identify its cause. The next launch includes the time spent waiting for resources and checking the checkpoint.</p>');
}

export async function renderClock(root) {
  try {
    const clock=await reviewTrainingClock();
    if (!root.isConnected) return;
    root.innerHTML=`<section class="card" id="pr-clock" style="min-width:0;overflow-wrap:anywhere">
      <div class="eyebrow">EEG development · fold 5 · December 29, 2026</div>
      <h2>How long did training take to restart?</h2>
      <p>This fold finished all 20 fits over 17 attempts. Eight attempts ended with a forced exit.
      The first launch and last completion were 2 h 14 min 14 s apart on one shared CPU host.</p>
      <div class="grid2">
        <label class="field">Start the clock at
          <select id="pr-boundary">${Object.entries(boundaries).filter(([k])=>k!=='complete')
            .map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select>
        </label>
        <label class="field">Compare with a wait of
          <select id="pr-limit">${[1,2,5,10,15,30,60].map(n=>'<option value="'+60*n+'"'+(n===2?' selected':'')+'>'+n+(n===1?' minute':' minutes')+'</option>').join('')}</select>
        </label>
      </div>
      <div id="pr-gaps" aria-live="polite"></div>
      <p class="small muted">These limits are for exploration. Each gap ends when the supervisor launches the next process. It can take longer to save a new epoch. No service target or computing charge was recorded.</p>
      <details id="pr-clock-detail"><summary>Inspect all 17 attempts</summary>
        <p>Seven blocks recorded training time for ${clock.totalTimed} epochs.
        The next checkpoint check confirmed the other ${clock.noTiming} after interruptions. Missing training times remain unknown.</p>
        ${table(['Run','Launch (s)','Boundary (s)','Observed end','New epochs','Total epochs','Next launch gap','Training CPU','Checkpoint check'],
          clock.rows.map(r=>[r.attempt,r.launchSecond,r.observedSecond,boundaries[r.boundary],r.gained,r.verifiedEpochs,
            r.nextLaunchSeconds===null?'Finished':seconds(r.nextLaunchSeconds),
            r.timed?seconds(r.processCpuMillis/1000):'Unknown',
            r.timed?'Not needed':seconds(r.verificationMillis/1000)]),{numeric:[0,1,2,4,5,6,7,8]})}
        <p>The first launch is time zero. Each checkpoint check happens during the gap.
        The seven timed blocks used ${seconds(clock.recordedCpuMillis/1000)} of CPU in total.
        A whole-fold CPU total and host memory peak are unavailable.</p>
        <p class="small">Timing record SHA-256<br><code>${clockSha256}</code></p>
      </details>
      <div class="actions"><button type="button" class="btn" id="pr-clock-export">Export all 17 timings</button>
        <a class="btn" href="#research-labs/study-inventory">Check training progress</a></div>
    </section>`;
    const filter=$('#pr-boundary',root),limit=$('#pr-limit',root),output=$('#pr-gaps',root);
    const update=()=>{output.innerHTML=timelineSummary(clock,filter.value,Number(limit.value));};
    filter.onchange=limit.onchange=update;
    $('#pr-clock-export',root).onclick=()=>download('Cerebro-EEG-resume-times.json',clockText());
    const wrap=$('.table-wrap',root);
    if (wrap) {
      wrap.tabIndex=0;
      wrap.setAttribute('role','region');
      wrap.setAttribute('aria-label','Training attempts and launch gaps');
    }
    update();
  } catch {
    if(root.isConnected)root.innerHTML=notice('The recorded training times failed verification.','warn');
  }
}
