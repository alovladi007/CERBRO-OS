import { $, $$, pageHead, table, metric, logRun, download } from '../ui.mjs';
import { store } from '../store.mjs';
import { STAGES, COHORTS, MODELS, SCOPES, MAX_REVIEW_BYTES, REVIEW_VERSION, makeReview, checkReview } from '../../../lib/sleep-review.mjs';

const count = n => n.toLocaleString('en-US');
const pct = n => n === null ? 'Undefined' : (n * 100).toFixed(2) + '%';
const field = (key, label, values, initial) => `<label class="field">${label}
  <select id="sr-${key}">${Object.entries(values).map(([k, v]) =>
    `<option value="${k}"${k === initial ? ' selected' : ''}>${v}</option>`).join('')}</select></label>`;
const keyList = ['cohort', 'scope', 'model', 'stage'];

function results({ recipe: { stage, scope, model }, result, source, matrix, sha256 }) {
  const focus = result.stages[stage], ex = source.exclusions;
  const off = matrix[stage].map((v, i) => i === stage ? 0 : v);
  const max = Math.max(...off), largest = off.indexOf(max);
  const bars = STAGES.map((name, i) => {
    const n = matrix[stage][i];
    return `<div class="sr-bar${i === stage ? ' hit' : ''}"><span>${name}</span>
      <div><i style="width:${100 * n / focus.reference}%"></i></div><b>${count(n)}</b><span>${pct(n / focus.reference)}</span></div>`;
  }).join('');
  return `<div class="eyebrow">${source.study} · ${source.nights} nights · ${source.people} people</div>
    <h2>${MODELS[model]} on ${count(result.epochs)} rated windows</h2>
    <p>${source.design} Each window contributes 30 seconds.</p>
    <div class="metrics">${metric('Accuracy', pct(result.accuracy), count(result.matched) + ' matches')}
    ${metric('Macro F1', pct(result.macroF1), 'Equal weight per stage')}
    ${metric('Mean recall', pct(result.balanced), 'Across five stages')}
    ${metric('Cohen’s κ', result.kappa.toFixed(3), 'Adjusted for chance')}</div>
    <h3>When the reference stage was ${focus.name}</h3>
    <p>${count(focus.missed)} of ${count(focus.reference)} predictions disagreed.${max ?
      ` The most frequent error was ${STAGES[largest]} (${count(max)} windows).` : ''}</p>
    <div class="sr-bars" aria-label="Predicted stages for ${focus.name}">${bars}</div>
    <p class="small muted">The highlighted row matches the technician’s rating. Percentages use all ${focus.name} windows.</p>
    <details><summary>All stages and denominators</summary>
      ${table(['Reference stage', 'Rated', 'Predicted', 'Matched', 'Recall', 'Precision', 'F1'],
        result.stages.map(s => [s.name, count(s.reference), count(s.predicted), count(s.matched),
          pct(s.recall), pct(s.precision), pct(s.f1)]), { numeric: [1, 2, 3, 4, 5, 6] })}
      <p>Precision is undefined for stages the model never predicted. A missed stage with no predictions has zero F1.</p>
      ${table(['Rated ↓ / Predicted →', ...STAGES], matrix.map((row, i) =>
        [STAGES[i], ...row.map(count)]), { numeric: [1, 2, 3, 4, 5] })}
    </details>
    <details><summary>Source, exclusions and limits</summary>
      <p>Of ${count(ex.original)} complete windows, ${count(ex.unknown)} were unscored,
      ${count(ex.movement)} marked movement, and ${count(ex.amplitude)} outside the amplitude limits.
      ${count(ex.trailingSeconds)} trailing seconds lay outside complete windows.</p>
      ${scope === 'sleepContext' ? `<p>A further ${count(ex.outsideContext)} windows fell outside the interval defined by the first and last sleep ratings plus 30 minutes at either end. This uses known labels.</p>` : ''}
      <p>These are pooled epoch summaries. A reviewer can check the published counts and arithmetic here.
      Checking the recordings, model fits and participant-level intervals requires a separate analysis.</p>
      <p>${source.attribution} <a href="https://doi.org/${source.doi}" rel="noopener noreferrer" target="_blank">${source.doi}</a> · ${source.license}.</p>
      <p class="small">Protocol revision <code>${source.protocol}</code></p>
      <p class="small">Review SHA-256 <code>${sha256}</code></p>
    </details>`;
}

export function renderSleepReview(main, digest) {
  const projectId = store.project.id;
  main.innerHTML = pageHead('Research / Sleep physiology', 'Review sleep results',
    'Recalculate agreement from the published counts. Export your selection so another researcher can check it offline.',
    '<a class="btn" href="#research-labs/sleep-review-budget">Review budget</a> <a class="btn" href="#research-labs/sleep-transitions">Stage changes</a> <a class="btn" href="#research-labs/sleep-validation">Sleep study</a>')
  + `<div id="sleep-review" class="stack">
    <div class="card grid4" id="sr-controls">
    ${field('cohort', 'Study', COHORTS, 'telemetry')}${field('scope', 'Window', SCOPES, 'full')}
    ${field('model', 'Model input', MODELS, 'combined')}${field('stage', 'Reference stage', STAGES, '1')}</div>
    <div class="sr-layout">
      <section class="card" id="sr-results" aria-live="polite"></section>
      <div class="stack">
        <section class="card"><h2>Exchange evidence</h2>
          <p>The file includes the selected settings, stage counts, calculated results and source references. Project notes and individual records stay out of the file.</p>
          <div class="actions"><button id="sr-export" class="btn primary" disabled>Export review</button>
          <button id="sr-save" class="btn" disabled>Queue for review</button></div>
          <hr class="divider">
          <label class="field">Reopen a review file<input type="file" id="sr-file" accept=".json,application/json"></label>
          <p class="muted small">Checked locally against this release. Maximum 32 KiB.</p>
          <p role="status" id="sr-status"></p>
        </section>
        <section class="card" id="sr-review" hidden><h2>Record your assessment</h2>
          <p>This records a local decision on the imported file. Author identity and independent review are unverified.</p>
          ${field('decision', 'Assessment', { checked: 'Counts and methods agree', investigate: 'Needs investigation' }, 'checked')}
          <button class="btn actions" id="sr-confirm">Save assessment</button>
        </section>
        <section class="card"><h2>Reproduction steps</h2>
          <ol><li>Choose a reference stage and inspect its errors.</li><li>Export the review and reopen it in a second browser profile.</li>
          <li>Compare the source and methods, then record the assessment in that project.</li></ol>
          <a href="#library/runs">Open local run history</a>
        </section>
      </div>
    </div></div>`;
  const root = $('#sleep-review', main), el = key => $('#sr-' + key, root);
  let active, generation = 0;
  function reset() {
    active = null;
    el('status').textContent = '';
    el('review').hidden = true;
    el('export').disabled = el('save').disabled = true;
    el('results').textContent = 'Checking the release…';
    return ++generation;
  }
  async function update(file, saved) {
    const id = reset();
    try {
      const recipe = Object.fromEntries(keyList.map(k => [k, k === 'stage' ? Number(el(k).value) : el(k).value]));
      if (file && file.size > MAX_REVIEW_BYTES) throw Error('Choose a review file up to 32 KiB.');

      if (saved && !saved.recipe) throw Error('The selected project has no matching saved review.');
      const review = file ? await checkReview(await file.text()) : await makeReview(saved?.recipe ?? recipe);
      if (saved && review.sha256 !== digest) throw Error('The saved review differs from this release.');
      if (generation !== id || !root.isConnected) return;
      active = review;
      for (const key of keyList) el(key).value = review.recipe[key];
      el('results').innerHTML = results(review);
      el('status').textContent = file
        ? 'File matches this release. All 25 counts and recalculated results agree.'
        : 'Calculated from 25 published counts.';
      el('export').disabled = el('save').disabled = false;
      el('review').hidden = !file;
      el('confirm').disabled = false;
      el('decision').value = 'checked';
    } catch (err) {
      if (generation !== id) return;
      el('results').textContent = 'No review loaded. Change a study setting or select another file.';
      el('status').textContent = err.message;
    }
  }
  for (const control of $$('#sr-controls select', root)) control.onchange = () => update();
  el('file').onchange = event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) update(file);
  };
  el('export').onclick = () => {
    if (active) download('cerebro-sleep-' + active.sha256.slice(0, 12) + '.json', JSON.stringify(active, null, 2));
  };
  async function record(state, button) {
    const review = active, id = generation;
    if (!review || button.disabled) return;
    button.disabled = true;
    try {
      const { recipe, sha256, source, result } = review;
      const run = await logRun('sleep-review', { recipe, sha256 }, {
        state, dataset: source.dataset, study: source.study, windows: result.epochs,
        accuracy: result.accuracy, macroF1: result.macroF1
      }, { methodVersion: REVIEW_VERSION, projectId, resultData: review });
      if (generation !== id) return;
      el('status').textContent = run.persistence === 'local' ?
        (state === 'pending' ? 'Queued in this project. Export the review to share it.' : 'Assessment saved in this project.')
        : 'This change was not saved to disk. Export the review before leaving.';
      button.disabled = run.persistence === 'local';
    } catch {
      if (generation === id) {
        button.disabled = false;
        el('status').textContent = 'Unable to save in this project. Export the review to keep it.';
      }
    }
  }
  el('save').onclick = () => record('pending', el('save'));
  el('confirm').onclick = () => record(el('decision').value, el('confirm'));
  const saved = digest && store.project.runs.find(r => r?.tool === 'sleep-review' && r.input?.sha256 === digest);
  update(null, digest ? saved?.input || {} : null);
}
