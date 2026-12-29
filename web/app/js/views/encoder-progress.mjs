import {$,download,metric,table} from '../ui.mjs';
import {inspectProgress,inspectRecovery,startsFor,worklist} from '../../../lib/encoder-progress.mjs';

const format=n=>n.toLocaleString('en-US');
const duration=n=>n===null?'Unknown':(n/1000).toLocaleString('en-US',{maximumFractionDigits:3})+' s';
const stateLabel={unknown:'Uninspected',missing:'No file',resume:'Resume',
  finalize:'Needs finalization',finalized:'Finalized'};
const windowCell=w=>'<code>'+w.id+'</code><br>'+stateLabel[w.status]+(w.saved?' · '+w.saved+'/40 epochs':'');

export function progressPanel() {
  return `<section id="ep-panel" class="card" style="min-width:0;overflow-wrap:anywhere">
    <div class="eyebrow">Training plan · one paused rebuild</div>
    <h2>Which paired starts remain?</h2>
    <p>For each of 50 starts, one pre-cue fit and one post-cue fit must finish 40 epochs each.
    These five folds use the same 60 development participants. Keep the earlier 91-fit and 9-fit snapshots and both published studies separate.</p>
    <p>Stop the writers before using <code>eeg_development_progress.py</code> on the approved local workspace.
    Choose its aggregate JSON only. No model files, private ledgers or recordings.</p>
    <label class="field" style="grid-template-columns:minmax(0,1fr)">Progress JSON up to 16 KiB
      <input id="ep-file" type="file" accept=".json,application/json" style="min-width:0;width:100%"></label>
    <details id="ep-drill"><summary>Compare a recovery drill with this snapshot</summary>
      <p>Choose the progress file from before recovery above, then both original files below.
      Keep the writers paused until the second progress check ends. To inspect a single snapshot again, clear the drill files.</p>
      <label class="field" style="grid-template-columns:minmax(0,1fr)">Version 2 drill receipt · under 4 KiB
        <input id="ep-drill-file" type="file" accept=".json,application/json" style="min-width:0;width:100%"></label>
      <label class="field" style="grid-template-columns:minmax(0,1fr)">Progress after recovery · up to 16 KiB
        <input id="ep-after" type="file" accept=".json,application/json" style="min-width:0;width:100%"></label>
      <button id="ep-detach" class="btn" type="button">Clear drill files</button>
    </details>
    <div class="actions"><button id="ep-check" type="button" class="btn primary" disabled>Inspect progress</button>
      <button id="ep-export" type="button" class="btn" disabled>Save remaining work</button>
      <button id="ep-clear" type="button" class="btn">Clear snapshot</button></div>
    <p id="ep-status" role="status"></p><div id="ep-out"></div>
    <label class="field">Inspect a fold<select id="ep-fold">
      ${[1,2,3,4,5].map(i=>`<option value="${i}">Fold ${i} · starts ${6090+10*i}–${6099+10*i}</option>`).join('')}
    </select></label>
    <div id="ep-work"></div>
    <p class="small muted">Only public training indices appear here. This local check verifies reported accounting and software commitments.
    It cannot authenticate the person or workspace, replay validation losses, measure accuracy or permit scoring.</p>
  </section>`;
}

function overview(report) {
  const t=report.totals;
  const next=t.sameEpochGaps?'Investigate missing finalization receipts. The frozen join requires a continuous status at equal epoch counts.':
    t.remainingFits?'Review unfinished windows by fold. Recheck the private workspace before resuming.':
    !t.candidateForJoin?'All selected files are present. Final block receipts are missing. Preserve the evidence for investigation.':
    'Candidate for the independent join. The selected validation losses and restart comparison still need verification.';
  return `<div class="metrics">
    ${metric('Finalized fits',t.fits+' / 100',t.pre+' pre-cue · '+t.post+' post-cue')}
    ${metric('Paired starts',t.pairs+' / 50',t.remainingPairs+' pairs unfinished')}
    ${metric('Training epochs left',format(t.remainingEpochs),format(t.checkpointEpochs)+' saved on unfinished fits')}
    </div>
    <p id="ep-next"><strong>${next}</strong></p>
    <p>${t.remainingFits} unfinished fits · ${t.missingFits} without a saved file · ${t.partialFits} with a checkpoint.
    Of these checkpoints, ${t.awaitingFinalization} reached epoch 40 and still need finalization.
    A selected fit represents 40 training epochs even when selection favored an earlier epoch.</p>
    ${table(['Fold','Final fits','Pairs','Unfinished window with saved work','No file','Epochs left','Final receipt'],
      report.folds.map(r=>[r.fold,r.fits+' / 20',r.pairs+' / 10',
        r.checkpoint?r.checkpoint+' · '+r.checkpointEpochs+'/40':'None',r.missingFits,800-r.completedEpochs,
        r.timing.finalReceipt?'Present':r.fits===20?'Missing':'Pending']),{numeric:[0,1,2,4,5]})}
    <p><strong>${format(t.epochsWithoutTiming)} saved epochs without timing.</strong>
    ${format(t.epochsWithTiming)} timed epochs. ${t.sameEpochGaps} finalization gaps at the same epoch count.
    Final receipts cover ${t.finalReceipts} of 5 folds.</p>
    <details id="ep-timings"><summary>Timing evidence by fold and snapshot digest</summary>
    ${table(['Fold','Blocks','Timed','No timing','Since last receipt','Finalization gaps','CPU','Block time','Peak KiB'],
      report.folds.map(({fold,timing:r})=>[fold,r.blocks,r.epochsWithTiming,r.epochsWithoutTiming,
        r.tailGapEpochs,r.sameEpochGaps,duration(r.recordedCpuMillis),duration(r.summedBlockMillis),
        r.largestRecordedProcessKiB===null?'Unknown':format(r.largestRecordedProcessKiB)]),{numeric:[0,1,2,3,4,5,6,7,8]})}
    <p class="small">The last gap includes all saved epochs if no receipt exists.
    Times and peak process memory cover recorded blocks only. Concurrent blocks can overlap. These totals cannot establish elapsed wall time or machine peak memory.</p>
    <p class="small">Snapshot content SHA-256<br><code>${report.sha256}</code></p></details>`;
}

function recoveryOverview(review) {
  const r=review.receipt;
  const millis=n=>(n/1000).toLocaleString('en-US',{maximumFractionDigits:3});
  return `<div id="ep-match" class="card">
    <div class="eyebrow">Same-host recovery · consistent records</div>
    <h3>Both progress files match the restored inventory</h3>
    <p>The operator reports comparing ${format(r.filesCompared)} files across five folds.
    That includes ${r.completedFits} selected models, ${r.partialFits} unfinished checkpoints,
    ${r.receiptsCompared} timing receipts and five training records.</p>
    <p>The check took ${millis(r.elapsedMicros.total)} ms. Peak process memory was ${format(r.peakKiB)} KiB.</p>
    <details><summary>Recovery times and source digests</summary>
    ${table(['Step','Milliseconds'],[['Inspect original','source'],['Encrypt','seal'],['Restore and compare','readback'],
      ['Recheck inventory','recheck'],['Clean up and verify','finalChecks']].map(([step,k])=>[step,millis(r.elapsedMicros[k])]),{numeric:[1]})}
    <p>Progress file SHA-256<br><code>${r.progressFileSha256}</code></p>
    <p>Drill receipt SHA-256<br><code>${review.receiptSha256}</code></p></details>
    <p>The operator used a temporary encrypted copy on the same host and discarded it.
    Independent recovery and a durable off-site backup remain unverified. The drill excludes the training cache and scores no participants.</p>
    </div>`;
}

function regions(container) {
  for (const box of container.querySelectorAll('.table-wrap')) {
    box.tabIndex=0;
    box.setAttribute('role','region');
    box.setAttribute('aria-label',[...box.querySelectorAll('th')].map(h=>h.textContent).join(', '));
  }
}

export function wireProgress(main) {
  const get=id=>$('#ep-'+id,main),file=get('file'),fold=get('fold'),status=get('status');
  const check=get('check'),save=get('export'),out=get('out'),work=get('work');
  const receipt=get('drill-file'),after=get('after');
  let report=null,sequence=0;
  function displayFold() {
    const start=Number(fold.value);
    const rows=startsFor(start,report);
    const pairs=rows.filter(r=>r.paired===true).length;
    work.innerHTML='<p>'+(report?'Fold '+start+' · '+pairs+' pairs finalized · '+(10-pairs)+' unfinished.':
      'Plan only. No progress snapshot has been checked.')+'</p>'+
      table(['Start','Pre-cue window','Post-cue window','Pair'],rows.map(r=>[r.seed,windowCell(r.pre),windowCell(r.post),
        r.paired===null?'Unknown':r.paired?'Finalized':'Unfinished']));
    regions(work);
  }
  function reset() {
    sequence++;
    report=null;
    save.disabled=true;
    const drill=receipt.files.length || after.files.length;
    check.textContent=drill?'Check recovery':'Inspect progress';
    check.disabled=file.files.length!==1 || !!(drill && (receipt.files.length!==1 || after.files.length!==1));
    status.textContent=(receipt.files.length!==after.files.length)?'Add both drill files or clear them.':'';
    out.replaceChildren();
    displayFold();
  }
  fold.onchange=displayFold;
  file.onchange=receipt.onchange=after.onchange=reset;
  get('detach').onclick=()=>{
    receipt.value=after.value='';
    reset();
  };
  get('clear').onclick=()=>{
    file.value=receipt.value=after.value='';
    fold.value='1';
    reset();
    status.textContent='Progress cleared. Showing the training plan.';
    file.focus();
  };
  save.onclick=()=>{
    if (report) download('Cerebro-development-worklist.json',JSON.stringify(worklist(report),null,2)+'\n');
  };
  check.onclick=async()=>{
    reset();
    if (check.disabled) return;
    const id=sequence,selected=file.files[0],seal=receipt.files[0],second=after.files[0];
    const live=()=>out.isConnected && id===sequence && selected===file.files[0] && seal===receipt.files[0] && second===after.files[0];
    check.disabled=true;
    status.textContent='Checking the training plan and five fold reports…';
    try {
      const drill=seal?await inspectRecovery(selected,seal,second):null;
      const result=drill?.progress ?? await inspectProgress(selected);
      if (!live()) return;
      report=result;
      out.innerHTML=(drill?recoveryOverview(drill):'')+overview(report);
      regions(out);
      displayFold();
      save.disabled=false;
      status.textContent=drill?'The recovery receipt agrees with both progress files.':'Snapshot accounting is consistent. This is a planning report only.';
    } catch {
      if (live()) {
        reset();
        status.textContent=seal?'Cannot verify recovery. Check the original version 2 receipt and the two unedited progress files.':'Cannot verify this snapshot. Use the original five-fold progress JSON up to 16 KiB.';
      }
    } finally {if (live()) check.disabled=false;}
  };
  reset();
}
