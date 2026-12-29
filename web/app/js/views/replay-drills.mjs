import { $, download, esc, metric, notice, table } from '../ui.mjs';
import { drillText, drillPin } from '../../../lib/replay-drill-evidence.mjs';
import { verifyDrills, selectDrills } from '../../../lib/replay-drill-review.mjs';

const interruptions={'250ms':'After 250 ms','10s':'After 10 s','delay-unrecorded':'Delay unknown',none:'None'};
const ms=x=>x==null?'—':x.toLocaleString('en-US')+' ms';
const cpu=x=>x==null?'—':x<1000?x+' µs':x<1000000?(x/1000).toFixed(2)+' ms':(x/1000000).toFixed(3)+' s';

function detail({method,runs,stats},methods) {
  if (!stats) {
    const reason=method==='epi-motion'?
      'The phantom run stopped under memory pressure before returning a receipt.':
      'The worker needs the complete EEG archive. The imagery-only check uses a smaller set.';
    return '<p><strong>No verified receipt.</strong> '+reason+' Attempts, CPU time and restore time are unknown.</p>';
  }
  const delayNote=stats.missingDelays?
    '<p class="small muted">The interruption delay is missing from '+stats.missingDelays+
    (stats.missingDelays===1?' earlier report.':' earlier reports.')+' The recorded CPU time is still available.</p>':'';
  const total=stats.attemptCpuMicros;
  const ratio=total && stats.interruptedCpuMicros!==null?stats.interruptedCpuMicros/total:null;
  const chart=ratio===null?'':'<p>Interrupted attempts used <strong>'+cpu(stats.interruptedCpuMicros)+
    '</strong> of the recorded CPU time ('+(ratio*100).toFixed(2)+'%).</p>'+
    '<div aria-hidden="true" style="display:flex;height:9px;background:var(--bg-sunken);overflow:hidden">'+
    '<span style="width:'+(100*ratio)+'%;background:var(--accent-2)"></span>'+
    '<span style="flex:1;background:var(--accent)"></span></div>';
  return '<div class="metrics">'+metric('Attempts',stats.attempts,runs.length+' retained '+(runs.length===1?'report':'reports'))+
    metric('Retried',stats.interrupted,'Verified after interruption')+
    metric('Recorded CPU',cpu(total),'All attempts in this selection')+
    metric('Largest attempt',(stats.peakAttemptKiB/1024).toFixed(1)+' MiB','Peak memory of one process')+'</div>'+
    chart+delayNote+'<h3>What happened on each run</h3>'+
    table(['Analysis','Interruption','Reconnect','Submit to result','Restore','CPU before stop','Total CPU'],
      runs.map(r=>[esc(methods.get(r.method)),interruptions[r.interruption],ms(r.workerReconnectMillis),
        ms(r.submitToResultMillis),ms(r.restoreMillis),cpu(r.interruptedCpuMicros),cpu(r.attemptCpuMicros)]),
      {numeric:[2,3,4,5,6]})+
    '<p class="small muted">Reconnect time falls inside the wait for a result. Restore measures a separate database copy on the same host. '+
    'CPU time includes all recorded attempts and can differ from elapsed time. A dash marks a run with no interruption.</p>';
}

export async function renderDrills(root,release) {
  try {
    const report=await verifyDrills();
    if(!root.isConnected)return;
    const labels=new Map(release.methods.map(m=>[m.kind,m.label]));
    const gaps=report.methodsWithoutVerifiedReport.map(k=>esc(labels.get(k))).join(' and ');
    root.innerHTML='<section id="pr-drills" class="card" style="overflow-wrap:anywhere">'+
      '<div class="eyebrow">Recorded database recovery tests</div><h2>Which analyses survived a worker restart?</h2>'+
      '<p id="dr-coverage"><strong>'+report.coverage.filter(v=>v.verifiedAfterRetry).length+' of '+report.coverage.length+
      ' methods</strong> have a verified retry and a matching restored receipt. '+
      (gaps?'Missing verified receipts for '+gaps+'.':'Every method has a retained receipt.')+'</p>'+
      '<p>These tests used generated team accounts and a local database. The interrupted EEG example above is included once. '+
      'No person reviewed these jobs. A match means the worker reproduced the installed reference.</p>'+
      '<label class="field">Inspect a method<select id="dr-method" style="max-width:100%;width:100%">'+
      '<option value="all">All retained reports</option>'+
      report.coverage.map(r=>'<option value="'+esc(r.method)+'">'+esc(labels.get(r.method))+'</option>').join('')+
      '</select></label><div id="dr-result" aria-live="polite"></div>'+
      '<details><summary>Evidence and limits</summary><p>An earlier CHB-MIT run exited without a receipt. Its cause remains unknown. '+
      'An earlier phantom run stopped under memory pressure without a receipt. Neither stopped run has a measured duration here. The later successful phantom rerun is counted separately. The retained reports cannot establish a completion rate or a cost per job.</p>'+
      '<p>These checks do not establish off-site recovery or service availability. The export includes the entire reviewed set, even when one method is selected.</p>'+
      '<p>Full set SHA-256<br><code>'+drillPin+'</code></p>'+
      '<div class="actions"><button class="btn" id="dr-download">Save all receipts</button>'+
      '<button class="btn" id="dr-report">Save audit summary</button></div></details></section>';
    const select=$('#dr-method',root),result=$('#dr-result',root);
    const update=()=>{result.innerHTML=detail(selectDrills(report,select.value),labels);};
    select.onchange=update;
    $('#dr-download',root).onclick=()=>download('cerebro-recovery-receipts.json',drillText());
    $('#dr-report',root).onclick=()=>download('cerebro-recovery-audit.json',JSON.stringify(report,null,2)+'\n');
    update();
  } catch {
    if(root.isConnected) root.innerHTML=notice('The installed database recovery evidence failed verification. No receipt totals are available.','warn');
  }
}
