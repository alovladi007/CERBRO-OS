import { rebuild } from '../../../lib/encoder-rebuild-evidence.mjs';
import { coverage } from '../../../lib/encoder-coverage.mjs';
import { encoderPanel, wireEncoder } from './encoder-report.mjs';
import { $, download, esc, metric, notice, pageHead, table } from '../ui.mjs';
import { checkEncoderFolds, inventory, compareAudit, checkInventory, replaySummary, recoverySummary } from '../../../lib/study-inventory.mjs';

const fmt = n => n.toLocaleString('en-US');
const scope = {phys:'Original EDF bytes', bnci:'Original MAT files', cho:'Reduced arrays',
  sleep:'Ordered features', connect:'Archive bytes'};

export function renderInventory(main) {
  const data = inventory();
  if (!checkInventory() || !checkEncoderFolds(rebuild.folds,rebuild.numpy,rebuild.cpu)) {
    main.innerHTML = notice('Study counts disagree with the reviewed inputs. Export is disabled.', 'warn');
    return;
  }
  const mouse = data.mouseTotals;
  const bounds = coverage(data.encoderFolds,rebuild.folds);
  const independent = replaySummary(rebuild.numpy);
  const cpuCheck = replaySummary(rebuild.cpu);
  main.innerHTML = pageHead('Research laboratories', 'Study inventory',
    'Trace each result to its source and see which measurements came from the same people or animals.',
    '<a class="btn" href="#research-labs">Laboratories</a><button class="btn primary" id="inventory-export">Export inventory</button>') +
    `<section class="card">
      <div class="eyebrow">Three mouse studies · published results</div>
      <div class="metrics">${metric('Voltage samples',fmt(mouse.samples))}${metric('Overlapping windows',fmt(mouse.windows))}
      ${metric('Sweeps',fmt(mouse.sweeps))}</div>
      <p>Each prediction uses 40 time bins. Moving the window forward by five bins reuses 35 of them. The number of windows greatly exceeds the number of independent observations.</p>
    </section>
    <section class="card"><div class="actions"><label>Show studies
      <select id="inventory-filter"><option value="all">All studies</option><option value="human">Human</option>
      <option value="mouse">Mouse</option><option value="checked">Inputs checked</option></select></label>
      <span class="muted" id="inventory-count" aria-live="polite"></span></div>
      <div id="inventory-rows"></div>
      <p class="small muted">Input checks refer to the December 20, 2026 audit. Report only means that the published summary was available for review. Open a study for its methods, source credits and limitations.</p>
    </section>
    <section class="card"><div class="eyebrow">PhysioNet imagery · training only</div>
      <h2>EEG encoder validation</h2>
      <p>The same 60 training participants contribute 2,692 trials. Each of five folds holds out 12 people for model selection. Each start pairs a pre-cue model with a post-cue model.</p>
      <div id="replay-snapshot"></div>
      <details id="encoder-folds"><summary>Inspect the five validation folds</summary>
        <p>Each person contributes to validation once. Within each fold, the 12 people have equal weight in model selection, even if their trial counts differ.</p>
        ${table(['Fold','Training trials','Validation cues','Completed models','Pairs'], data.encoderFolds.rows.map(r =>
          [r.fold, fmt(r.trainingTrials), r.validationLeft+' left · '+r.validationRight+' right',
           r.pre+' pre · '+r.post+' post', r.pairs+' / 10']))}
        <p>Across all folds, 1,353 left cues and 1,339 right cues account for all 2,692 training trials.
        A pair requires both windows from the same start.</p>
      </details>
      <details id="rebuild-coverage"><summary>Compare the separate ${independent.total}-fit rebuild</summary>
        <p>A second run started from the original training signals. It contains ${independent.pre} pre-cue and ${independent.post} post-cue fits, including ${independent.pairs} complete pairs. Each fit passed two replays. Maximum validation loss differences were ${independent.error} for NumPy and ${cpuCheck.error} for PyTorch.</p>
        ${table(['Fold','Earlier fits','Rebuilt fits','Earlier pairs','Rebuilt pairs'],data.encoderFolds.rows.map((r,i)=>{
          const next=rebuild.folds.rows[i];
          return [r.fold,r.pre+r.post,next.pre+next.post,r.pairs,next.pairs];
        }),{numeric:[1,2,3,4]})}
        <p>Possible coverage if both sets were available together is <strong>${bounds.fits.join('–')} of 100</strong> distinct fits and ${bounds.pairs.join('–')} of 50 pairs. These are bounds from fold counts. We tried every placement of the rebuilt starts within each fold.</p>
        <p>The earlier files were unavailable for comparison. The same start can occur in both sets. Only an offline check of the original files can establish their exact overlap.</p>
      </details>
      <p>Only the offline scorer can verify all 100 models before evaluation. These counts cannot establish transfer accuracy.</p>
      <label>Inspect a local training report <input type="file" id="replay-file" accept=".json,application/json"></label>
      <p class="small muted">Choose aggregate output from eeg_recovery.py, eeg_numpy_replay.py or eeg_validation_replay.py. This browser checks report consistency only. The file stays on this device.</p>
      <div id="replay-status" role="status"></div>
    </section>
    ${encoderPanel}
    <section class="card"><div class="eyebrow">Offline verification</div><h2>Compare a local audit</h2>
      <p>Choose the aggregate JSON produced by <code>scripts/evidence_audit.py</code>. The comparison checks counts and fingerprints against the reviewed snapshot. It cannot authenticate the report or inspect its underlying recordings.</p>
      <div class="actions"><label>Audit JSON <input type="file" id="inventory-file" accept=".json,application/json"></label>
      <button class="btn" id="inventory-reference">Download reference</button>
      <button class="btn" id="inventory-clear">Clear</button></div>
      <div id="inventory-status" role="status"></div>
    </section>`;
  wireEncoder(main);
  function describe(report, title) {
    if (report?.schema === 'cerbro-recovery-v1') {
      const r = recoverySummary(report);
      return `<h3>${title} · Recovery</h3>
        <div class="metrics">${metric('Completed fits',r.total+' / 100')}${metric('Interrupted fits',r.partialFits)}
        ${metric('No saved epochs',r.absentFits)}</div>
        <p>${fmt(r.savedEpochs)} saved epochs across interrupted fits. ${fmt(r.remainingEpochs)} training epochs remain.
        A saved epoch cannot confirm a completed fit or its validation loss.</p>`;
    }
    const r = replaySummary(report);
    return `<h3>${title} · ${r.engine}</h3>
      <div class="metrics">${metric('Replayed fits',r.total+' / 100')}${metric('Complete pairs',r.pairs+' / 50')}
      ${metric('Remaining fits',r.remaining)}</div>
      <p>${r.pre} pre-cue and ${r.post} post-cue models. Paired starts in folds 1–5 are ${r.folds.join(', ')}.
      Maximum absolute loss difference between replay and stored validation is ${r.error}.</p>`;
  }
  const cpu = replaySummary(data.cpuReplay);
  $('#replay-snapshot',main).innerHTML = describe(data.encoderReplay,'December 20, 2026 snapshot') +
    `<p>PyTorch also replayed these same ${cpu.total} fits. The largest absolute loss difference was ${cpu.error}.</p>`;
  const replayFile = $('#replay-file',main), output = $('#replay-status',main);
  replayFile.onchange = async () => {
    const selected = replayFile.files[0];
    output.replaceChildren();
    if (!selected) return;
    try {
      if (selected.size > 16384) throw new Error();
      const local = JSON.parse(await selected.text());
      if (selected === replayFile.files[0]) output.innerHTML = describe(local,'Local report');
    } catch {
      if (selected === replayFile.files[0]) output.textContent = 'Choose a valid training report JSON file up to 16 KiB.';
    }
  };
  const rows = $('#inventory-rows',main), filter = $('#inventory-filter',main);
  const show = () => {
    const selected = data.studies.filter(s => filter.value === 'all' || s.kind === filter.value ||
        (filter.value === 'checked' && s.check));
    $('#inventory-count',main).textContent = selected.length + ' of ' + data.studies.length + ' studies';
    rows.innerHTML = table(['Study','Measurements','Input check','Interpretation'],selected.map(s => [
      `<a href="#research-labs/${s.route}">${esc(s.title)}</a>`,
      Object.entries(s.counts).map(([k,v]) => `<strong>${fmt(v)}</strong> ${esc(k)}`).join('<br>'),
      scope[s.check] || 'Report only', esc(s.note)]));
  };
  filter.onchange = show;
  show();
  const file = $('#inventory-file',main), status = $('#inventory-status',main);
  let generation = 0;
  $('#inventory-clear',main).onclick = () => {
    generation++;
    file.value = '';
    status.replaceChildren();
  };
  file.onchange = async () => {
    const id = ++generation, input = file.files[0];
    status.replaceChildren();
    if (!input) return;
    try {
      if (input.size > 16384) throw new Error();
      const result = compareAudit(JSON.parse(await input.text()));
      if (generation !== id || !status.isConnected) return;
      const checked = data.studies.filter(s => s.check);
      const matches = checked.filter(s => result[s.check] === 'Match').length;
      status.innerHTML = notice(matches + ' of ' + checked.length + ' study reports match the reference.',
        matches === checked.length ? 'good' : 'warn') +
        table(['Study','Comparison'],checked.map(s => [esc(s.title),esc(result[s.check])]));
    } catch {
      if (generation === id) status.textContent = 'Choose a valid aggregate audit JSON file up to 16 KiB.';
    }
  };
  $('#inventory-export',main).onclick = () => download('cerbro-study-inventory.json', JSON.stringify(data,null,2));
  $('#inventory-reference',main).onclick = () => download('cerbro-input-checks.json', JSON.stringify(data.audit,null,2));
}
