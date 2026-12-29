import { $, esc, pageHead, notice, table, metric, download } from '../ui.mjs';
import { validateReliability } from '../../../lib/eeg-reliability.mjs';
import { evidence } from '../../../lib/eeg-reliability-evidence.mjs';
import { analyzeRouting, MAX_BYTES } from '../../../lib/routing-recording.mjs';

const num = n => n.toLocaleString('en-US');
const rate = (v, n) => n ? (v * 100 / n).toFixed(3) + '%' : 'Undefined';
const voltage = n => n === null ? 'Unresolved' : n.toFixed(2) + ' µV';
const groupNames = { baseline: 'Resting baseline', unilateralExecution: 'Left or right movement',
  unilateralImagery: 'Left or right imagery', bilateralExecution: 'Both fists or feet movement',
  bilateralImagery: 'Both fists or feet imagery' };

function quality(group) {
  const { channelSeconds, flaggedSeconds, seconds } = group;
  return `<div class="metrics">
      ${metric('Recordings', num(group.files), num(group.participants) + ' people')}
      ${metric('Channel measurements', num(group.samples), '64 EEG channels')}
      ${metric('Flagged seconds', num(flaggedSeconds), rate(flaggedSeconds, seconds) + ' of elapsed time')}
      ${metric('Clock failures', num(group.clockFailures), 'Recording headers and timestamps')}</div>
    ${table(['Screen', 'Count', 'Denominator', 'Share'], [
      ['Flat channel', group.flatChannelSeconds, channelSeconds, 'channel-seconds'],
      ['At or beyond digital limit', group.railChannelSeconds, channelSeconds, 'channel-seconds'],
      ['Peak-to-peak above 300 µV', group.largeChannelSeconds, channelSeconds, 'channel-seconds'],
      ['All 64 channels flat', group.allFlatSeconds, seconds, 'seconds'],
      ['Outside declared range', group.outOfRangeSamples, group.samples, 'samples']
    ].map(([k, value, total, unit]) => [k, num(value), num(total) + ' ' + unit, rate(value, total)]), {numeric:[1,3]})}
    <p>Each channel-second contains one second of samples from one electrode. The screens can overlap.
      A flag may reflect acquisition or padding. It does not establish signal loss or a neurological condition.</p>
    <p class="small muted">${num(group.hz128Files)} files at 128 Hz · ${num(group.hz160Files)} at 160 Hz ·
      ${num(group.seconds)} seconds at the original rates. Annotation channels are excluded.</p>`;
}

function bench(report) {
  const rows = Object.entries(report.replay).map(([name, r]) => [
    'Run ' + name.slice(1), num(r.recordings), r.swapsDetected + ' / ' + r.swapMisses,
    r.delaysDetected + ' / ' + r.delayMisses, r.exactRecoveries + ' / ' + r.recordings,
    r.falseAlarms + ' / ' + r.controls, num(r.abstentions), num(r.skipped)
  ]);
  return `<section class="card"><div class="eyebrow">Controlled software faults</div>
    <h2>Can a synchronized reference reveal a routing error?</h2>
    <p>We exchanged C3 and C4 and delayed FC3 by five native samples in copies of real recordings.
      A separate control used the same acquisition perturbations without the routing faults.
      Runs 04 and 12 come from the same people.</p>
    ${table(['Session', 'Tested', 'Swap hit / miss', 'Delay hit / miss', 'All 10 correct',
      'False alarms / controls', 'Unresolved controls', 'Skipped'], rows, {numeric:[1,2,3,4,5,6,7]})}
    <p>Unresolved faults count as misses when the affected channels cannot be recovered. A control can have both an unresolved match and a false alarm on different channels.</p>
    <h3>Paired error after alignment</h3>
    ${table(['Session', 'Resolved', 'Unresolved', 'Original RMSE', 'Aligned RMSE'],
      Object.entries(report.replay).map(([name,r]) => ['Run ' + name.slice(1), num(r.correctedRecordings),
        num(r.faultAbstentions), voltage(r.rawRmseUv), voltage(r.correctedRmseUv)]), {numeric:[1,2,3,4]})}
    <p class="muted small">Root mean square error uses only fully resolved recordings, with the same interior samples before and after alignment. These software tests cannot certify hardware.</p></section>`;
}

function localPanel(main) {
  const file = $('#routing-file', main), hz = $('#routing-rate', main);
  const run = $('#routing-run', main), save = $('#routing-export', main);
  const status = $('#routing-status', main), result = $('#routing-result', main);
  let active = null, generation = 0;
  function reset() {
    generation++;
    result.replaceChildren();
    status.textContent = '';
    active = null;
    save.disabled = true;
    run.disabled = !file.files.length;
  }
  const method = $('#routing-method', main);
  file.onchange = hz.oninput = method.onchange = reset;
  $('#routing-clear', main).onclick = () => { file.value = ''; reset(); };
  run.onclick = async () => {
    reset();
    const id = generation, source = file.files[0];
    if (!source) return;
    run.disabled = true;
    status.textContent = 'Checking synchronized samples…';
    try {
      if (source.size > MAX_BYTES) throw Error('Choose a CSV file up to 4 MiB.');
      const text = await source.text();
      if (generation !== id || !status.isConnected) return;
      const {labels, report} = analyzeRouting(text, hz.valueAsNumber, method.value);
      result.innerHTML = table(['Device', 'Reference match', 'Delay in samples', 'Delay in ms'],
        report.mapping.map(row => [esc(labels[row.device - 1]), row.reference === null ? 'Unresolved' :
          esc(labels[row.reference - 1]), row.delaySamples ?? '—', row.delayMs?.toFixed(3) ?? '—']), {numeric:[2,3]})
        + (report.unresolved ? notice('At least one channel is unresolved. No correction error was calculated.', 'warn') :
          `<div class="metrics">${metric('Raw RMSE',voltage(report.rawRmseUv))}${metric('Aligned RMSE',voltage(report.correctedRmseUv))}</div>`)
        + `<p>${report.method} A positive delay means the device signal arrived later.</p>`;
      active = report;
      save.disabled = false;
      status.textContent = num(report.samplesPerChannel) + ' paired samples per channel · ' + report.unresolved + ' unresolved.';
    } catch (err) {
      if (id === generation) status.textContent = err.message;
    } finally {
      if (id === generation) run.disabled = false;
    }
  };
  save.onclick = () => {
    if (active) download('cerebro-channel-routing.json', JSON.stringify(active, null, 2));
  };
}

export function renderSignalAudit(main) {
  const report = validateReliability(evidence);
  main.innerHTML = pageHead('Research / Signal reliability', 'EEG quality and channel routing',
    'Examine native samples from PhysioNet and test timing against a synchronized reference.',
    '<a href="#research-labs" class="btn">All laboratories</a><button class="btn primary" id="signal-audit-export">Export study</button>')
    + `<section class="card"><div class="eyebrow">EEGMMIDB 1.0.0 · ${report.scope === 'all' ? 'Full archive' : 'Unilateral imagery runs only'}</div>
      <h2>Recording quality</h2>
      <p>Each of the 109 participants contributed 14 recordings. Compare rest, movement and imagery using the same amplitude screen. Each second counts once even if several channels are flagged.</p>
      <details id="signal-coverage"><summary>Compare all five recording groups</summary>
        ${table(['Group','Files','Seconds','Flagged seconds','Time flagged','Channel-seconds above 300 µV'],
          Object.entries(groupNames).map(([key,label])=>{const g=report.groups[key];
            return [label,num(g.files),num(g.seconds),num(g.flaggedSeconds),rate(g.flaggedSeconds,g.seconds),rate(g.largeChannelSeconds,g.channelSeconds)];
          }),{numeric:[1,2,3,4,5]})}
        <p class="small">Percentages pool measured time. Recording lengths differ and the same participants contribute to every group. The original 327 imagery recordings are already included.</p>
      </details>
      <label class="field">Recording group<select id="signal-audit-group">
        <option value="all">All audited recordings</option>${Object.keys(report.groups).map(k =>
          `<option value="${k}">${groupNames[k]}</option>`).join('')}</select></label>
      <div id="signal-audit-summary" aria-live="polite"></div></section>`
    + bench(report)
    + `<section class="card"><div class="eyebrow">Local analysis</div><h2>Check a paired recording</h2>
      <p><a href="#device-qualification">Check an equipment registration and later sessions</a> if you have calibration and timing records.</p>
      <p>Choose a synchronized CSV with 128 to 8,192 consecutive samples and 1 to 16 channels in microvolts.
        Use a common clock. Number samples from zero. Files stay in this tab.</p>
      <p class="small">Example header <code>sample,ref_C3,ref_C4,dev_C3,dev_C4</code>.
        List all reference columns first and device columns in matching order.</p>
      <div class="grid2"><label class="field">CSV or TSV up to 4 MiB<input type="file" style="max-width:100%" id="routing-file" accept=".csv,.tsv"></label>
      <label class="field">Shared sampling rate (Hz)<input id="routing-rate" type="number" min="16" max="50000" step="1" required></label></div>
      <label class="field">Matching rule<select id="routing-method">
        <option value="absolute">Absolute margin</option>
        <option value="relative">Relative margin · experimental</option></select></label>
      <p class="small">The experimental rule requires four equal quarters and agreement in at least three.
        It recovered more swaps in a controlled test. Added noise often left channels unresolved.
        <a href="#research-labs/routing-native">Compare both rules on 109 people</a>.</p>
      <div class="actions"><button class="btn primary" id="routing-run" disabled>Check routing</button>
        <button class="btn" id="routing-export" disabled>Export mapping</button><button class="btn" id="routing-clear">Clear file</button></div>
      <p id="routing-status" role="status"></p><div id="routing-result"></div>
      <p class="small muted">The export contains column numbers, timing and error estimates. It omits labels, filenames and waveforms.</p></section>
      <section class="card"><h2>Source and checks</h2>
        <p>Schalk G (2009), <a href="${report.source.doi}" target="_blank" rel="noreferrer noopener">EEG Motor Movement/Imagery Dataset</a>, PhysioNet, ODC-By 1.0. The second reader, ${esc(report.crossCheck.method)}, checked ${num(report.crossCheck.files)} recordings. These reads add no observations to the totals.</p>
        <details><summary>Interpretation limits</summary><ul>${report.limitations.map(s => '<li>' + esc(s) + '</li>').join('')}</ul></details>
      </section>`;
  const group = $('#signal-audit-group', main);
  group.onchange = () => {
    $('#signal-audit-summary', main).innerHTML = quality(group.value === 'all' ? report.totals : report.groups[group.value]);
  };
  group.onchange();
  $('#signal-audit-export', main).onclick = () => download('cerebro-eeg-reliability.json', JSON.stringify(report,null,2));
  localPanel(main);
}
