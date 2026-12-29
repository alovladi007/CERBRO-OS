import {$,download,esc} from '../ui.mjs';
import {STAGES,SCOPES} from '../../../lib/sleep-review.mjs';
import {sleepCheckpointText} from '../../../lib/sleep-checkpoint-evidence.mjs';
import {verifiedSleepCheckpoint,sleepCheckpointDigest,checkpointComparison,matchesCheckpointReceipt}
  from '../../../lib/sleep-checkpoint.mjs';

const count=n=>n.toLocaleString('en-US');
const percent=x=>(100*x).toFixed(2)+'%';
const base='https://github.com/alovladi007/CERBRO-OS/blob/';
const operators=base+'a8285daa2be586f429704a48f35ba5c1be03ae0f/scripts/';

function bar(label,n,total) {
  return `<div style="margin:14px 0">
    <div class="inline" style="justify-content:space-between">
      <strong>${label}</strong><span>${count(n)} / ${count(total)} · ${percent(n/total)}</span>
    </div>
    <svg aria-hidden="true" width="100%" height="15" style="display:block">
      <rect width="100%" height="9" y="3" rx="4" fill="var(--line)"/>
      <rect width="${100*n/total}%" height="9" y="3" rx="4" fill="var(--accent)"/>
    </svg></div>`;
}

function comparison(row,scope) {
  const note=scope==='full'?'All retained windows include long wake periods.':
    'The original sleep boundaries and 30-minute margins use the technician ratings. This subset reuses the same predictions.';
  return `<figure style="margin:16px 0">
    <figcaption><strong>${row.reference}</strong> · ${SCOPES[scope]} · ${count(row.epochs)} epochs</figcaption>
    ${bar('Same stage after reload',row.identical,row.epochs)}
    ${bar('Same stage as the technician',row.ratingMatches,row.epochs)}
    <p><strong>${count(row.ratingDisagreements)}</strong> predictions differed from the rating in this selection.</p>
    <p class="small muted">${note} The percentages weight epochs equally. A disagreement does not tell us which label is right.</p>
    </figure>`;
}

function details(r) {
  const d=r.indexedDigests;
  return `<details id="sleep-checkpoint-checks"><summary>What was verified offline?</summary>
    <p>The Cassette fit used all ${count(r.training.epochs)} retained epochs from ${r.training.nights} nights in
      ${r.training.people} people. Both numerical solutions used the same 36 features and an intercept.
      An anonymous temporary file held those coefficients for the reload. No weights were published.</p>
    <p>Coefficient bits and scores from the same matrix calculation matched exactly after reload.
      A separate program summed the products one at a time. The greatest spread among all solutions and
      implementations was <strong>${r.maxScoreSpread.toExponential(3)}</strong> across ${count(r.scorePositions)}
      score positions. The limit was ${r.absoluteTolerance.toExponential()}. Even one changed stage would have failed the test.</p>
    <p>All ${d.psg} recording digests and ${d.annotations} annotation digests were distinct. The two studies
      use different person identifiers. Shared participants and re-encoded signals remain possible.
      This check cannot determine what other models saw in training.</p>
    <p>Both offline runs reproduced these counts. The browser checks the released receipt against both studies,
      including all 50 reference-by-prediction counts. It cannot replay private signals or score new recordings.</p>
    <p>${esc(r.attribution)} <a target="_blank" rel="noopener noreferrer" href="https://doi.org/${esc(r.doi)}">Source</a>
      · <a target="_blank" rel="noopener noreferrer" href="https://physionet.org/content/sleep-edfx/view-license/1.0.0/">${esc(r.license)}</a>
      · <a target="_blank" rel="noopener noreferrer" href="${base}${r.protocol}/docs/SLEEP-CHECKPOINT-PLAN.md">Frozen plan</a>
      · <a target="_blank" rel="noopener noreferrer" href="${operators}sleep_checkpoint.py">Operator</a>
      · <a target="_blank" rel="noopener noreferrer" href="${operators}sleep_checkpoint_scalar.py">Independent scorer</a></p>
    <p>Private checkpoint · ${count(r.checkpointBytes)} bytes · SHA-256 <code class="review-digest">${r.checkpointSha256}</code></p>
    <p>Public receipt · ${count(sleepCheckpointText.length)} bytes · SHA-256 <code class="review-digest">${sleepCheckpointDigest}</code></p>
    </details>`;
}

export async function mountSleepCheckpoint(root,telemetryWindow) {
  const report=await verifiedSleepCheckpoint();
  const full=report.scopes.full;
  root.innerHTML=`<div class="eyebrow">Sleep Telemetry · Reproducibility</div>
    <h2>Did reloading the classifier change any stage?</h2>
    <p id="sleep-checkpoint-summary"><strong>All ${count(report.identicalDecisions)} decisions matched after reload.</strong>
      The same combined EEG and horizontal EOG classifier still differed from the historical rating on
      <strong>${count(full.disagreements)} epochs</strong> across ${report.evaluation.nights} nights in ${report.evaluation.people} people.</p>
    <p>Compare software agreement with rating agreement. These previously studied epochs
      provide no new clinical validation.</p>
    <div class="form-grid">
      <label class="field" style="grid-template-columns:minmax(0,1fr)">Checkpoint window
        <select id="sleep-checkpoint-scope" aria-controls="sleep-checkpoint-result telemetry-results">
          ${Object.entries(SCOPES).map(([key,name])=>`<option value="${key}">${name}</option>`).join('')}
        </select></label>
      <label class="field" style="grid-template-columns:minmax(0,1fr)">Technician rating
        <select id="sleep-checkpoint-stage" aria-controls="sleep-checkpoint-result">
          <option value="all">All reference stages</option>
          ${report.stages.map((key,i)=>`<option value="${key}">${STAGES[i]}</option>`).join('')}
        </select></label>
    </div>
    <p class="small muted">The window also updates the Sleep Telemetry comparison above.</p>
    <div id="sleep-checkpoint-result" aria-live="polite" aria-atomic="true"></div>
    ${details(report)}
    <h3>Check a rerun receipt</h3>
    <p class="small" id="sleep-checkpoint-help">Choose the unchanged aggregate JSON from a private rerun.
      This page compares bytes locally and sends nothing. Even a whitespace change affects the check.
      A matching file alone cannot prove who ran the analysis.</p>
    <label class="field" style="grid-template-columns:minmax(0,1fr)">Aggregate receipt
      <input type="file" accept=".json,application/json" style="min-width:0;max-width:100%" id="sleep-checkpoint-file"
        aria-describedby="sleep-checkpoint-help sleep-checkpoint-status"></label>
    <p id="sleep-checkpoint-status" role="status"></p>
    <div class="actions"><button type="button" class="btn" id="sleep-checkpoint-export">Export checkpoint receipt</button></div>`;

  const el=key=>$('#sleep-checkpoint-'+key,root);
  const scope=el('scope'),stage=el('stage'),file=el('file'),status=el('status');
  const update=()=>{
    scope.value=telemetryWindow.value;
    const row=checkpointComparison(report,scope.value,stage.value);
    el('result').innerHTML=comparison(row,scope.value);
  };
  telemetryWindow.addEventListener('change',update);
  scope.onchange=()=>{
    telemetryWindow.value=scope.value;
    telemetryWindow.dispatchEvent(new Event('change',{bubbles:true}));
  };
  stage.onchange=update;
  update();
  el('export').onclick=()=>download('Cerebro-Sleep-Checkpoint.json',sleepCheckpointText);
  let selection=0;
  file.onchange=async()=>{
    const ticket=++selection,f=file.files[0];
    file.value='';
    status.textContent=f?'Comparing the selected receipt locally…':'';
    if(!f) return;
    let match=false;
    try {match=await matchesCheckpointReceipt(f);} catch { /* Keep errors and file details local. */ }
    if(ticket!==selection) return;
    status.textContent=match?'Exact match to the published group receipt.':
      'No exact match. Check the original aggregate JSON, including the final newline.';
  };
}
