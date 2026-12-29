import { renderDrills } from './replay-drills.mjs';
import { renderClock } from './encoder-restart-clock.mjs';
import { $, esc, notice, pageHead, metric, table, download } from '../ui.mjs';
import { MAX_BYTES, MAX_RECEIPTS, reviewRelease, reviewPilot, expenseString } from '../../../lib/pilot-review.mjs';

const n=v=>v==null?'Unknown':v.toLocaleString('en-US');
const pct=v=>v==null?'Unknown':(100*v).toFixed(1)+'%';
const ms=v=>v==null?'Unknown':v<1000?n(v)+' ms':(v/1000).toFixed(2)+' s';
const signed=(v,unit)=>v==null?'Withheld':(v>0?'+':'')+n(v)+unit;
const samples=row=>row?n(row.observations)+' measured of '+n(row.expected):'No observations supplied';
const input=(id,label)=>'<label class="field">'+label+
  '<input type="file" id="pr-'+id+'" multiple accept=".json,application/json" style="max-width:100%"></label>';

function installed({firstChecks,checks,expanded,restored,replay}) {
  const outcome=x=>x?esc(x.status)+' · '+ms(x.wallMillis):'Outside selection';
  return '<section class="card" id="pr-published"><div class="eyebrow">Recorded local checks · December 29, 2026</div>'+
    '<h2>Recovery and replay</h2><p>These runs used public research data on a single machine. '+
    'Team accounts in the queue exercise were generated. No independent human review or service availability was measured.</p>'+
    '<div class="metrics">'+
    metric('Expanded input checks',expanded.passed+' / '+expanded.selectedMethods,ms(expanded.wallMillis)+' · no skips')+
    metric('Training run restored',restored.filesCompared+' files',ms(restored.wallMillis.total)+' · one fit, no retraining')+
    metric('Interrupted EEG replay',ms(replay.submitToResultMillis),replay.attempts+' attempts · 327 recordings')+
    metric('Receipt restore',ms(replay.restoreMillis),'Database only · same host')+'</div>'+
    '<p id="pr-expanded">The expanded run added fMRI donor comparisons and the sleep review budget with context. '+
    'The first '+checks.selectedMethods+' methods also ran on an earlier release. That release passed '+
    firstChecks.passed+' / '+firstChecks.selectedMethods+' initially and '+checks.passed+' / '+checks.selectedMethods+' on retry.</p>'+
    '<p id="pr-two-attempts">CAMRI validation failed on the first run ('+ms(firstChecks.wallMillis)+'). '+
    'It passed in isolation and again when all '+checks.selectedMethods+' checks ran together ('+ms(checks.wallMillis)+'). '+
    'Both full runs used the same files and skipped no tests. The cause of the first failure remains unresolved.</p>'+
    '<details><summary>What each recovery test covered</summary>'+
    table(['Step','Observed','Boundary'],[
      ['Recheck the restored training result',ms(restored.verificationProcess.wallMillis),'Verification alone, one development run'],
      ['CPU used before interruption',ms(replay.usage.interruptedCpuMicros/1000),'Abort requested ten seconds after launch'],
      ['Reconnect the worker',ms(replay.workerReconnectMillis),'Includes testing restricted access'],
      ['Repeat the EEG analysis',ms(replay.measurement.wallMillis),'Successful invocation only, same source recordings'],
      ['Read back the database copy',ms(replay.restoreMillis),'Includes database creation and comparison']
    ])+
    '<p>The steps have different timing boundaries. Reconnect time excludes recomputation. The encrypted training copy was temporary. '+
    'A separate host and an off-site backup are still needed to test a real outage.</p>'+
    '<h3>Input-dependent tests</h3>'+table(['Check','Environment','First run','Repeat','Expanded'],
      expanded.methods.map((x,i)=>[esc(x.suite.replace(/^test_/,'').replaceAll('_',' ')),esc(x.runtime),
        outcome(firstChecks.methods[i]),outcome(checks.methods[i]),outcome(x)]))+
    '<p class="small muted">Each row describes one automated test. Multiple tests can reuse the same data. Later studies are outside this recorded selection.</p></details>'+
    '<p class="small"><a href="#research-labs/study-inventory">Inspect study sources</a> · '+
    '<a href="#research-labs/reproduce">Reproduce a comparison</a> · <a href="#account">Open team jobs</a></p></section>';
}

const reasons={source:'Source or dependencies',timeout:'Timed out',mismatch:'Different result',memory:'Memory limit',
  interrupted:'Retry limit',worker:'Worker failure'};
const costGate={'incomplete-expenses':'Expense coverage is incomplete','unreconciled-jobs':'Submissions are incomplete',
  'open-jobs':'Some jobs are still open','no-verified-jobs':'No job was verified'};
function summary(s,title,methods) {
  const j=s.observedStates,c=s.comparison,rev=s.observedReviews;
  const labels=Object.fromEntries(methods.map(m=>[m.kind,m.label]));
  const label=s.reconciled?'All registered submissions accounted for':s.submitted===null?'Sample only. The number submitted is unknown':
    n(s.missingReceipts)+' of '+n(s.submitted)+' submissions have no receipt';
  const gates=s.cost?.reason?costGate[s.cost.reason]:!s.cost?'No settlement evidence':s.cost.basis+' · '+s.cost.scope;
  const flags=Object.entries(s.observedFailureReasons).filter(([,value])=>value);
  return '<section class="card"><div class="eyebrow">'+title+'</div><h2>'+label+'</h2>'+
    '<div class="metrics">'+metric('Observed receipts',n(s.observed),'Submitted · '+n(s.submitted))+
    metric('Verified completion',pct(s.verifiedCompletion),n(j.verified)+' verified')+
    metric('Observed failures',n(j.failed),'Across all submissions · '+n(s.failedJobs))+
    metric('Different results',n(c.discrepancies),n(c.observed)+' comparisons reached a result')+'</div>'+
    '<p>'+n(j.queued)+' queued · '+n(j.running)+' running · '+n(j.cancelled)+' cancelled</p>'+
    (flags.length?'<h3>Why jobs failed</h3>'+table(['Reason','Observed jobs'],flags.map(([k,v])=>[reasons[k],n(v)])):'')+
    '<h3>Methods in this selection</h3>'+
    (s.observed?table(['Public method','Observed','Verified','Failed','Mismatches','Median worker time'],
      Object.entries(s.byMethod).map(([k,m])=>[esc(labels[k]),n(m.observed),n(m.verified),n(m.failed),n(m.mismatches),
        ms(m.successfulInvocation.wall.medianMillis)]),{numeric:[1,2,3,4,5]}):'<p>No receipt was supplied.</p>')+
    '<p class="small muted">Only verified invocations contribute to median worker time. A different result counts as a failure. '+
    'Missing inputs and timeouts do not enter the result comparison.</p>'+
    '<p>Decisions on verified jobs · '+n(rev.accepted)+' accepted · '+n(rev.investigate)+' flagged · '+n(rev.unreviewed)+' unreviewed</p>'+
    '<h3>Operations</h3>'+table(['Measure','Value','Coverage'],[
      ['Median setup time',ms(s.setup?.medianMillis),samples(s.setup)],
      ['Median interruption to restart',ms(s.resume?.medianMillis),samples(s.resume)+' · '+n(s.resume?.waiting)+' waiting'],
      ['Access exceptions',n(s.access?.exceptions),s.access?n(s.access.recorded)+' recorded · '+s.access.coverage:'No access log supplied'],
      ['Settled expense per verified job',expenseString(s.cost?.perVerifiedMicros,s.cost?.currency),esc(gates)]
    ])+'</section>';
}
function output(r,methods) {
  const c=r.changes;
  const diff=c?'<section class="card"><h2>Current period minus earlier period</h2>'+
    table(['Measure','Change'],[['Verified completion',signed(c.verifiedChangePP==null?null:Math.round(100*c.verifiedChangePP)/100,' percentage points')],
      ['Access exceptions',signed(c.accessChange,'')],['Median setup',signed(c.setupMedianChangeMillis,' ms')],
      ['Median interruption to restart',signed(c.resumeMedianChangeMillis,' ms')]])+
    '<p>Completion changes require reconciled, closed periods with the same set of methods and at least one submission each. '+
    'Timing changes use measured records only. Compare coverage, workload and period lengths before interpreting differences.</p></section>':'';
  return diff+summary(r.current,r.sample?'Receipt sample':'Current period',methods)+(r.earlier?summary(r.earlier,'Earlier period',methods):'');
}

async function read(files) {
  if(files.length>MAX_RECEIPTS || files.some(f=>!f.size) || files.reduce((a,f)=>a+f.size,0)>MAX_BYTES)throw Error();
  const rows=[];
  for(const file of files)rows.push(new Uint8Array(await file.arrayBuffer()));
  return rows;
}

export async function render(main) {
  main.innerHTML=pageHead('Overview / Operations','Replay and recovery',
    'Review a month of team activity or inspect the measured recovery tests below.',
    '<a class="btn" href="#overview/observation" id="pr-observer">Observe a sleep review</a> <a class="btn" href="#overview">Project overview</a>')+
    '<section id="pr-import" class="card"><h2>Review team activity</h2>'+
    '<p>Choose one reporting window or a set of original team replay receipts. For a comparison, use one window per period. '+
    'Each selection can contain up to 1,000 jobs and 2 MiB of JSON.</p>'+
    '<div class="grid2">'+input('current','Current window or receipt files')+input('earlier','Earlier window · optional')+'</div>'+
    '<div class="actions"><button class="btn primary" id="pr-read" disabled>Review locally</button>'+
    '<button class="btn" id="pr-clear">Clear files</button><button class="btn" id="pr-save" disabled>Export aggregate</button></div>'+
    '<p role="status" id="pr-status"></p>'+
    '<details><summary>Preparing a reporting window</summary>'+
    '<p>Export receipts from Team jobs. A sample can show recorded failures. To measure completion, a team operator must reconcile '+
    'all receipts with the independent submission register for that period. Use UTC start and end times. Include failed, cancelled and unfinished jobs. '+
    'The optional earlier period must end before or at the start of the current period. Duplicate jobs are rejected.</p>'+
    '<p>Use the cerebro-pilot-window-v1 format documented in the repository under Pilot measures. Keep unavailable setup, recovery, access and expense records null. '+
    'A settled cost per verified job requires complete expenses, a closed reconciled period and at least one verified job.</p></details>'+
    '<p class="small muted">Files are processed in memory. They are never added to a project or sent to a server. '+
    'The browser checks receipt structure and installed method fingerprints. Authentication and source-file checks remain with the operator. '+
    'Small counts and expenses may identify a team. Review the aggregate before sharing it.</p></section>'+
    '<div id="pr-results"></div><div id="pr-evidence"></div><div id="pr-replay-drills"></div><div id="pr-training-clock"></div>';
  const root=$('#pr-import',main), evidence=$('#pr-evidence',main), results=$('#pr-results',main);
  const field=name=>$('#pr-'+name,root);
  const training=$('#pr-training-clock',main);
  let token=0,verified,report;
  const refresh=()=>{
    token++;
    report=null;
    field('save').disabled=true;
    field('read').disabled=!verified || !field('current').files.length;
    results.replaceChildren();
    field('status').textContent='';
  };
  field('current').onchange=field('earlier').onchange=refresh;
  field('clear').onclick=()=>{field('current').value=field('earlier').value='';refresh();};
  field('read').onclick=async()=>{
    refresh();
    const request=token;
    field('read').disabled=true;
    field('status').textContent='Checking the selected evidence…';
    try {
      const current=[...field('current').files], earlier=[...field('earlier').files];
      const summary=await reviewPilot(await read(current),await read(earlier));
      if(request!==token || !root.isConnected)return;
      results.innerHTML=output(summary,verified.methods);
      report=summary;
      field('save').disabled=false;
      field('status').textContent='Review ready. Check coverage before interpreting the results.';
    } catch {
      if(request===token)field('status').textContent='Review unavailable. Check file sizes, receipt fingerprints, submission coverage, duplicates and period order.';
    } finally {
      if(request===token)field('read').disabled=false;
    }
  };
  field('save').onclick=()=>{
    if(report)download('cerebro-operations-summary.json',JSON.stringify(report,null,2)+'\n');
  };
  try {
    verified=await reviewRelease();
    if(!root.isConnected)return;
    evidence.innerHTML=installed(verified);
    void renderDrills($('#pr-replay-drills',main),verified);
    void renderClock(training);
    refresh();
  } catch {
    verified=null;
    field('read').disabled=true;
    evidence.innerHTML=notice('The release evidence failed verification. Reopen this page from a checked installation.','warn');
  }
}
