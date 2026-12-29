import { $, download, esc, metric, notice } from '../ui.mjs';
import { decoderCondition, decoderConditions, decoderStudyDigest, decoderStudyScripts,
  decoderStudyText, verifiedDecoderStudy } from '../../../lib/edf-decoder-evidence.mjs';

const count = n => n.toLocaleString('en-US');
const external = (url, label) =>
  `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
const conditions = {
  sham: ['Sham', 'Unchanged control',
    'Only the version name changed. The reference and candidate produced identical outputs.'],
  exchange: ['Exchange', 'Exchange EEG weights',
    'Exchanging the two EEG weights changed the output for long stretches. The eye channel kept its original weight.'],
  delay: ['Delay', 'Delay by 10 ms',
    'Using the previous sample produced more, shorter intervals than the exchange. The first frame has no previous sample and is excluded.'],
  contrast: ['Contrast', 'Exchange versus delay',
    'This compares the two altered outputs directly. They differed by more than 1 µV at least once each night. The first frame is excluded.'],
  restore: ['Restore', 'Restore original settings',
    'The reader opened the same range again. Restoring the original settings reproduced the baseline on every frame.']
};

function chart(study, selected) {
  return decoderConditions.map(key => {
    const { percent } = decoderCondition(study, key);
    const label = esc(conditions[key][0]);
    return `<div class="bar-row" role="listitem" aria-current="${selected === key}">
      <span>${selected === key ? '<strong>'+label+'</strong>' : label}</span>
      <div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${percent}%"></div></div>
      <span class="num">${percent.toFixed(2)}%</span></div>`;
  }).join('');
}

function finding(row, key) {
  const c = row.classification;
  const classification = c ? `<p class="small"><strong>${c.distinguishable} distinguishable</strong> ·
    ${c.miss} missed · ${c.ambiguous} ambiguous nights</p>` : '';
  const intervals = row.framesPerInterval === null ? 'No frames above tolerance' :
    row.framesPerInterval.toFixed(1)+' frames per interval on average';
  return `<h3>${esc(conditions[key][1])}</h3>
    <p>${esc(conditions[key][2])}</p>
    <div class="metrics">${metric('Frames above 1 µV', count(row.failures), 'of '+count(row.compared)+' compared')}
      ${metric('Intervals', count(row.intervals), intervals)}</div>${classification}`;
}

function method(study) {
  const repo = 'https://github.com/alovladi007/CERBRO-OS/blob/';
  return `<details id="decoder-study-method"><summary>How the comparison was checked</summary>
    <p>Each excerpt began 9.75 seconds after the first sample and crossed three record boundaries.
    The two EEG channels and horizontal eye channel shared a 100 Hz clock. Other channels had different rates.
    The reference weights were 1, −0.5 and 0.25 in that order.</p>
    <p>To classify each change we used the same 2,999 frames per night. A change was missed if it never
    differed from baseline by more than 1 µV. Otherwise it was ambiguous if the two altered outputs
    never differed by more than 1 µV. All other changes were distinguishable.</p>
    <p>Independent Python code and the browser reader running under Node agreed on
    ${count(study.timestampChecks)} timestamps, ${count(study.calibratedValues)} calibrated values
    and the corresponding original digital samples. The values included ${count(study.eegValues)} EEG
    and ${count(study.eogValues)} eye measurements. Both implementations located the same intervals.
    Two runs produced identical group reports and count once.</p>
    <p class="small">Uses information from ${external('https://doi.org/'+study.doi, study.attribution)}
    · ${external('https://physionet.org/content/sleep-edfx/view-license/1.0.0/', study.license)}.
    ${external(repo+study.planCommit+'/docs/EDF-DECODER-PLAN.md', 'Frozen protocol')} ·
    ${external(repo+decoderStudyScripts+'/scripts/verify_edf_decoder.py', 'Verification code')}</p>
    <p class="small">Report SHA-256<br><code class="review-digest">${decoderStudyDigest}</code></p>
    </details>`;
}

// A self-contained public panel. It never reads the active replay, selected file or workspace.
export async function mountDecoderStudy(host) {
  let study;
  try {
    study = await verifiedDecoderStudy();
  } catch {
    host.innerHTML = notice('The published decoder report could not be verified. Reopen a complete release.', 'warn');
    return;
  }
  host.innerHTML = `<section class="card" id="decoder-study-panel" style="margin-top:20px" aria-labelledby="decoder-study-title">
    <div class="eyebrow">Published engineering check · Sleep Telemetry</div>
    <h2 id="decoder-study-title">Can replay tell a channel swap from a delay?</h2>
    <p>Both deliberate changes were distinguishable in <strong>${study.nightsBothDistinguishable} of ${study.nights}
    recordings</strong>, on both nights for all ${study.codesBothDistinguishableBothNights} study codes.
    Each recording contributed one fixed 30-second excerpt. These software changes provide no evidence
    of a real wiring fault or device latency.</p>
    <div class="grid2 fc-grid">
      <div>
        <h3>Frames above tolerance</h3>
        <div role="list" aria-label="Share of compared frames above 1 µV" id="decoder-study-bars"></div>
        <p class="small muted">Each bar shows the share of compared frames where the two outputs differed
        by more than 1 µV. Consecutive differences form one interval. The chance of detecting a real fault remains unknown.</p>
      </div>
      <div>
        <label class="field">Inspect a comparison
          <select id="decoder-study-condition" aria-controls="decoder-study-result">
            ${decoderConditions.map(key => `<option value="${key}"${key === 'exchange' ? ' selected' : ''}>${esc(conditions[key][1])}</option>`).join('')}
          </select>
        </label>
        <div role="status" aria-atomic="true" id="decoder-study-result"></div>
      </div>
    </div>
    ${method(study)}
    <div class="actions"><button type="button" class="btn" id="decoder-study-export">Download group report JSON</button></div>
    <p class="small muted">The download contains only the published aggregate. Your local recording and settings stay separate.</p>
  </section>`;
  const chooser = $('#decoder-study-condition', host);
  const result = $('#decoder-study-result', host);
  const bars = $('#decoder-study-bars', host);
  function refresh() {
    const key = chooser.value;
    const row = decoderCondition(study, key);
    result.dataset.condition = key;
    result.dataset.compared = String(row.compared);
    result.dataset.failures = String(row.failures);
    result.innerHTML = finding(row, key);
    bars.innerHTML = chart(study, key);
  }
  chooser.onchange = refresh;
  $('#decoder-study-export', host).onclick = () => download('EDF-DECODER.json', decoderStudyText);
  refresh();
}
