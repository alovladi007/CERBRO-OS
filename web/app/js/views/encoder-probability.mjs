import { $, download, esc, metric } from '../ui.mjs';

const names = { post:'After cue', band:'Band power', pre:'Before cue', neutral:'Neutral' };
const references = ['band', 'pre', 'neutral'];
const number = x => x.toLocaleString('en-US');
const fixed = x => x.toFixed(8);
const signed = x => (x > 0 ? '+' : '') + fixed(x).replace('-', '−');
const interval = (limits, format = fixed) => limits.map(format).join(' to ');
const binLabel = ({ start, end }) => `[${(start / 10).toFixed(1)}, ${(end / 10).toFixed(1)}${end === 10 ? ']' : ')'}`;
const option = (value, label, selected = false) =>
  `<option value="${value}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
const external = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;

// Preserve native table navigation and provide a keyboard scroll target at narrow widths.
function numericTable(label, headers, rows) {
  const heading = headers.map((text, i) => `<th scope="col"${i ? ' class="num"' : ''}>${text}</th>`).join('');
  const body = rows.map(([title, ...cells]) => `<tr><th scope="row" style="border-color:var(--line)">${title}</th>${
    cells.map(text => `<td class="num">${text}</td>`).join('')}</tr>`).join('');
  return `<div class="table-wrap" role="region" tabindex="0" aria-label="${esc(label)}">
    <table><thead><tr>${heading}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function probabilityPanel() {
  return `<section class="card" id="eprob-panel" aria-labelledby="eprob-title" style="min-width:0;overflow-wrap:anywhere">
    <div class="eyebrow">PhysioNet EEGMMIDB · Local probability review</div>
    <h2 id="eprob-title">How accurate are the probabilities of a right cue?</h2>
    <p>Compare model scores, reliability and ensemble size using two independently produced aggregate reports.</p>
    <details id="eprob-details"><summary id="eprob-summary">Review two local reports</summary>
      <p id="eprob-help">Select the two pooled public JSON outputs from <code>eeg_probability_public.py</code>,
        up to 32 KiB each. Use a separate run for each file. Keep raw recordings and private reports out of this review.</p>
      <p class="small">Files stay in this browser’s memory. The check compares exact bytes, source references and
        numerical consistency. Matching files cannot prove independent execution or authenticate the underlying data.</p>
      <div class="grid2 fc-grid">${['First', 'Second'].map(name => `<label class="field">${name} public report
        <input type="file" id="eprob-${name.toLowerCase()}" accept=".json,application/json"
          style="width:100%;min-width:0" aria-describedby="eprob-help"></label>`).join('')}</div>
      <div class="actions"><button type="button" class="btn primary" id="eprob-check" disabled>Check reports</button>
        <button type="button" class="btn" id="eprob-clear">Clear files</button></div>
      <p id="eprob-status" class="small" role="status" aria-atomic="true"></p>
      <div id="eprob-results"></div>
    </details></section>`;
}

function scores(report) {
  return numericTable('Brier scores and paired differences', ['Model', 'Brier score', '95% interval',
    'Minus after cue', 'Paired 95% interval'], ['post', ...references].map(key => {
    const model = report.models[key], effect = report.effects[key];
    return [names[key], fixed(model ? model.brier : report.neutral), model ? interval(model.interval) : 'Fixed',
      effect ? signed(effect.gain) : 'Reference', effect ? interval(effect.interval, signed) : '—'];
  }));
}

function interpretation(effect) {
  const [lo, hi] = effect.interval;
  if (lo <= 0 && hi >= 0) return 'Inconclusive. The paired interval includes zero.';
  return lo > 0 ? 'The interval favors the after-cue encoder.' : 'The interval favors the comparator.';
}

function contrastChart(effects, selected) {
  const largest = Math.max(...references.flatMap(key => {
    const row = effects[key];
    return [row.gain, ...row.interval].map(Math.abs);
  }));
  const limit = Math.max(1e-6, largest * 1.08);
  const x = value => 210 + 103 * value / limit;
  const rows = references.map((key, i) => {
    const { gain, interval:[lo, hi] } = effects[key];
    const active = key === selected;
    const color = active ? 'var(--accent)' : 'var(--ink-2)';
    return `<g transform="translate(0,${22 + 34 * i})">
      ${active ? '<rect y="-15" width="332" height="30" rx="5" fill="var(--accent-soft)"/>' : ''}
      <text x="6" y="4" font-size="12" font-weight="${active ? 700 : 400}">${names[key]}</text>
      <path d="M107 0H313" class="grid"/><path d="M210 -16V16" class="marker"/>
      <path d="M${x(lo)} 0H${x(hi)}M${x(lo)} -5v10M${x(hi)} -5v10" stroke="${color}" stroke-width="2"/>
      <circle cx="${x(gain)}" cy="0" r="4" fill="${color}"/></g>`;
  }).join('');
  const tick = limit.toPrecision(3);
  return `<svg class="chart" aria-hidden="true" focusable="false" viewBox="0 0 332 136"
      style="max-width:440px" fill="currentColor">${rows}
    <g class="tick"><text x="107" y="125">−${tick}</text><text x="210" y="125" text-anchor="middle">0</text>
      <text x="313" y="125" text-anchor="end">+${tick}</text></g></svg>`;
}

function comparison(report, key) {
  const effect = report.effects[key];
  const { gain, lower, tied, higher } = effect;
  const name = names[key];
  const bounds = interval(effect.interval, signed);
  const conclusion = interpretation(effect);
  const people = `The after-cue score was lower for ${lower} people, tied for ${tied} and higher for ${higher}.`;
  return `<div class="grid2 fc-grid">
    <div><div class="eyebrow">${key === 'band' ? 'Primary' : 'Secondary'} comparison · Brier units</div>
      <h3>${name} minus after cue</h3>
      <p class="result-big" style="font-size:clamp(26px,4vw,38px)" id="eprob-gain">${signed(gain)}</p>
      <p>Paired 95% interval<br><strong id="eprob-interval">${bounds}</strong></p>
      <p id="eprob-conclusion">${conclusion}</p><p id="eprob-counts" class="small">${people}</p></div>
    <div>${contrastChart(report.effects, key)}
      <p class="small muted">Dots show mean differences. Lines show paired intervals. A positive difference
        favors the after-cue encoder. All models used the same trials.</p></div></div>`;
}

// A shared horizontal scale aligns fixed-size bin means with a separate count
// histogram. A selected empty bin has a highlighted column but no probability dot.
function reliabilityPlot(bins, selected, name) {
  const left = 51, top = 14, span = 278, bottom = top + span;
  const x = value => left + span * value;
  const y = value => bottom - span * value;
  const peak = Math.max(...bins.map(b => b.trials));
  const ticks = [0, .25, .5, .75, 1].map(value => `
    <path d="M${left} ${y(value)}h${span}M${x(value)} ${top}v${span}" class="grid"/>
    <text class="tick" text-anchor="middle" x="${x(value)}" y="309">${value}</text>
    <text class="tick" text-anchor="end" x="${left - 6}" y="${y(value) + 4}">${value}</text>`).join('');
  const marks = bins.map(row => {
    const active = row === selected;
    const fill = active ? 'var(--accent)' : 'var(--chart-2)';
    const bars = 42 * row.trials / peak;
    const center = x((row.start + row.end) / 20);
    const { meanProbability:p, observedRate:r } = row;
    const dot = row.trials ? `
      ${active ? `<path d="M${x(p)} ${y(p)}V${y(r)}" stroke="var(--accent)" stroke-dasharray="3 2"/>
        <circle cx="${x(p)}" cy="${y(r)}" r="7.5" fill="none" stroke="var(--ink)" stroke-width="1.5"/>` : ''}
      <circle data-eprob-point="${row.start}" cx="${x(p)}" cy="${y(r)}" r="4.5" fill="${fill}"
        stroke="var(--bg-elev)" stroke-width="1.2"/>` : '';
    return `${dot}<path d="M${x(row.start / 10)} 395v6" class="axis"/>
      <rect data-eprob-bar="${row.start}" x="${center - 10}" y="${395 - bars}" width="20" height="${bars}" fill="${fill}"/>
      <text data-eprob-count="${row.start}" x="${center}" y="${390 - bars}" font-size="12" text-anchor="middle">${row.trials}</text>`;
  }).join('');
  const targets = bins.map(row => `<rect data-eprob-pick="${row.start}" x="${x(row.start / 10)}" y="6"
    width="${span * (row.end - row.start) / 10}" height="390" fill="transparent" style="cursor:pointer"><title>${
      esc(binLabel(row) + ' · ' + row.trials + ' trials · ' + row.contributors + ' people')}</title></rect>`).join('');
  return `<svg class="chart" style="max-width:420px;margin:0 auto" role="img" viewBox="0 0 350 406"
      fill="currentColor" aria-label="${name}. Observed right cue fraction against predicted probability.
      Raw trial counts below. Exact values in the bin table.">
    <rect data-eprob-span="" x="${x(selected.start / 10)}" y="${top}"
      width="${span * (selected.end - selected.start) / 10}" height="${span}" fill="var(--accent-soft)"/>
    ${ticks}<path d="M${left} ${bottom}L${x(1)} ${top}" class="marker" stroke-width="1.5"/>
    <text x="190" y="328" font-size="12" text-anchor="middle">Mean probability of a right cue</text>
    <text transform="translate(11,153) rotate(-90)" font-size="12" text-anchor="middle">Observed fraction of right cues</text>
    <text x="43" y="390" text-anchor="end" font-size="11">Trials</text>
    <path d="M${left} 395h${span}v6" class="axis"/>${marks}${targets}</svg>`;
}

function binReadout(row) {
  const title = `<h3>Probability bin ${binLabel(row)}</h3>`;
  if (!row.trials) return title + '<p>No trials. The weight is zero and both means are undefined.</p>';
  const direction = row.observedRate > row.meanProbability ? 'above' :
    row.observedRate < row.meanProbability ? 'below' : 'equal to';
  return title + `<div class="metrics" style="grid-template-columns:repeat(2,minmax(0,1fr))">
    ${metric('Mean probability', fixed(row.meanProbability))}
    ${metric('Observed fraction', fixed(row.observedRate))}
    ${metric('Trials', number(row.trials), 'From ' + row.contributors + ' people')}
    ${metric('Participant weight', (100 * row.totalWeight).toFixed(3) + '%')}</div>
    <p class="small">In this bin, the observed fraction of right cues was ${direction} the mean probability.</p>`;
}

function reliabilityTable(bins, key) {
  return numericTable('Probability bins for ' + names[key], ['Bin', 'Trials', 'People', 'Weight share', 'Mean probability',
    'Observed fraction'], bins.map(b => [binLabel(b), b.trials, b.contributors, b.totalWeight,
    b.meanProbability ?? 'Undefined', b.observedRate ?? 'Undefined']));
}

// The verified report retains ten slots. Only the first slot of a span is
// an observation. Its remaining slots must never appear as empty bins.
export function probabilityBins(slots, key, index) {
  const bins = slots.filter((b, i) => b.start === i);
  const selected = bins.find(row => row.start <= index && index < row.end);
  return {
    choices:bins.map(row => option(row.start, binLabel(row) + ' · ' + number(row.trials) + ' trials',
      row === selected)).join(''),
    plot:reliabilityPlot(bins, selected, names[key]),
    readout:binReadout(selected),
    table:reliabilityTable(bins, key)
  };
}

function ensembleView(ensemble, size) {
  const { sizes, expected, subsets } = ensemble;
  const i = sizes.indexOf(size);
  const rows = sizes.map((k, j) => [k + (k === size ? ' <span class="tag accent">Selected</span>' : ''),
    k * 5, subsets[j], fixed(expected.post[j]), fixed(expected.pre[j])]);
  return `<div id="eprob-size-result">
    <p><strong>${size * 5} fits per window</strong> · ${subsets[i]} possible ${subsets[i] === 1 ? 'subset' : 'subsets'}</p>
    <div class="metrics">${['post','pre'].map(key => {
      const values = expected[key];
      return metric(names[key], fixed(values[i]), signed(values[i] - values.at(-1)) + ' vs all fits');
    }).join('')}</div></div>
    ${numericTable('Expected Brier scores by ensemble size', ['Starts', 'Fits per window', 'Subsets',
      'After cue', 'Before cue'], rows)}`;
}

function methods(report, digest) {
  const plan = 'https://github.com/alovladi007/CERBRO-OS/blob/' + report.protocol + '/docs/EEG-PROBABILITY-PLAN.md';
  const release = 'https://github.com/alovladi007/CERBRO-OS/blob/' + report.release.protocol + '/docs/EEG-PROBABILITY-RELEASE-PLAN.md';
  return `<details id="eprob-methods"><summary>Study design, checks and sources</summary>
    <p>Development used ${number(report.developmentTrials)} trials from ${report.developmentPeople} other people.
      Each encoder averaged ${report.windowFits} fits. The band classifier used logistic regression on log power
      in three frequency ranges, 8–12, 12–20 and 20–30 Hz, each excluding the upper limit.
      It used the same ten EEG channels and 320 samples at 160 Hz as the after-cue encoder.
      The earlier spatial classifier supplied only decisions.</p>
    <p>Each trial contributes the squared difference between the model probability and the cue label,
      zero for left and one for right. We averaged within each person, preserving their actual mix of cues,
      then gave people equal weight. Neutral always predicts a right cue with probability 0.5.</p>
    <p>The intervals use the same ${number(report.resamples)} draws of ${report.participants} people with replacement.
      We took the 2.5th and 97.5th percentiles. Differences were paired within person, with ties within
      10<sup>−12</sup>. The intervals condition on these fits and retained trials. They omit retraining variation
      and adjustments for multiple comparisons.</p>
    <p>The protocol requires a complete source replay, independent checks on band power and probability estimates,
      and exhaustive subset calculations. The browser checks the two local aggregates. It cannot rerun training
      or verify the original recordings.</p>
    <p class="small">Uses information from Gerwin Schalk (2009),
      ${external('https://doi.org/10.13026/C28G6P', 'EEG Motor Movement/Imagery Dataset v1.0.0')},
      PhysioNet · ${external('https://physionet.org/content/eegmmidb/view-license/1.0.0/', 'ODC-By 1.0')} ·
      ${external('https://pubmed.ncbi.nlm.nih.gov/15188875/', 'Schalk et al. (2004)')} ·
      ${external('https://doi.org/10.1038/s44360-026-00096-z', 'Pollard et al. (2026)')} ·
      ${external(plan, 'Probability analysis plan')} · ${external(release, 'Public pooling plan')}</p>
    ${[['Aggregate', digest], ['Method', report.methodSha256], ['Source evaluation', report.sourceReportSha256],
       ['Development', report.developmentReportSha256]].map(([name, hash]) =>
      `<p class="small">${name} SHA-256<br><code class="review-digest">${esc(hash)}</code></p>`).join('')}
  </details>`;
}

function panelBody(report, digest) {
  return `<div class="eyebrow">Matched local reports · Exploratory follow-up</div>
    <p id="eprob-support">All ${report.participants} held-out people contributed ${number(report.trials)} two-second trials.
      This analysis reuses the same people and recordings as the earlier PhysioNet evaluation.</p>
    <p>The Brier score measures squared probability error. Smaller is better.
      Each person counts equally, with equal weight for each of their trials.
      The main comparison tests the after-cue encoder against a simpler classifier using after-cue frequency bands.</p>
    <p id="eprob-primary"><strong>After cue versus band power.</strong> ${interpretation(report.effects.band)}</p>
    <div class="fc-grid" style="max-width:27rem">
      <label class="field">Compare after-cue EEG with<select id="eprob-reference" aria-controls="eprob-comparison">
        ${references.map(key => option(key, (key === 'neutral' ? 'Neutral (always 0.5)' : names[key]) +
          (key === 'band' ? ' · Primary' : ' · Secondary'))).join('')}
      </select></label></div>
    <div id="eprob-comparison"></div>
    <p class="sr-only" id="eprob-announcement" role="status" aria-atomic="true"></p>
    <h3>Scores and paired differences</h3>
    <p class="small">Compare the same people in each row. Intervals for a difference use paired errors.
      Scroll across a table to see all its columns.</p>
    ${scores(report)}
    <hr class="divider">
    <h3>Do predicted probabilities match the observed right cues?</h3>
    <p>Each dot shows a nonempty bin. Above the dashed line, right cues were more frequent than predicted.
      Both axes use participant weights. The bars show raw trial counts.</p>
    <p class="small">To protect privacy, adjacent bins can be combined on the same side of 0.5.
      Each nonempty range represents at least five people. Bin widths may differ across models.
      These display groups leave the model scores unchanged.</p>
    <div class="grid2 fc-grid"><div>
      <label class="field">Probability model<select id="eprob-model" aria-controls="eprob-plot eprob-bin eprob-selected eprob-bins">
        ${['post','band','pre'].map(key => option(key, names[key])).join('')}</select></label>
      <label class="field">Inspect probability bin<select id="eprob-bin" aria-controls="eprob-plot eprob-selected"></select></label>
      <p class="small muted">Choose a bin here or select its column in the plot.
        Each bin includes its lower endpoint. Only the last bin includes its upper endpoint.</p>
      <div id="eprob-selected" role="status" aria-atomic="true"></div>
    </div><div id="eprob-plot"></div></div>
    <details id="eprob-bin-table"><summary>Exact values for each public probability bin</summary>
      <p class="small">Weight share is the fraction of total participant weight. A person may contribute to several bins.
        Bins with no trials have undefined means.
        These descriptions use the original probabilities without recalibration.</p>
      <div id="eprob-bins"></div>
    </details>
    <hr class="divider">
    <h3>How does the number of fits affect expected error?</h3>
    <p>One start combines the same initialization index across five folds.
      Choose how many of the ten starts to include per window. Each possible subset of that size
      has equal probability, with no repeated starts.</p>
    <div class="fc-grid" style="max-width:27rem"><label class="field">Starts per window
      <select id="eprob-size" aria-controls="eprob-ensemble">${report.ensemble.sizes.map(k =>
        option(k, k + (k === 1 ? ' start' : ' starts') + ' · ' + k * 5 + ' fits', k === 10)).join('')}</select></label>
    </div>
    <div id="eprob-ensemble"></div>
    <p class="small">The values are expected Brier scores over subsets of the frozen fits.
      Differences use all fits as the reference. This selection leaves the scores and reliability plot above unchanged.
      These estimates cannot establish savings in training time or deployment cost.</p>
    <hr class="divider">
    <p>These data cannot establish transfer to another site, voluntary control, clinical safety or suitability
      for operating a device. The bin comparisons are descriptive.</p>
    ${methods(report, digest)}
    <div class="actions">
      <button class="btn small" type="button" id="eprob-reset">Reset comparisons</button>
      <button class="btn small" type="button" id="eprob-export">Export probability JSON</button>
    </div>`;
}

function install(panel, report, text) {
  const get = name => $('#eprob-' + name, panel);
  const reference = get('reference'), model = get('model'), bin = get('bin'), size = get('size');
  const say = value => { get('announcement').textContent = value; };
  function compare() {
    get('primary').hidden = reference.value === 'band';
    get('comparison').innerHTML = comparison(report, reference.value);
    const effect = report.effects[reference.value];
    say(`${names[reference.value]} minus after cue ${signed(effect.gain)}.
      Paired 95% interval ${interval(effect.interval, signed)}. ${interpretation(effect)}`);
  }
  function inspect(index, changeModel = false) {
    const view = probabilityBins(report.models[model.value].bins, model.value, index);
    if (changeModel) {
      bin.innerHTML = view.choices;
      get('bins').innerHTML = view.table;
    }
    get('plot').innerHTML = view.plot;
    get('selected').innerHTML = view.readout;
  }
  function changeSize() {
    get('ensemble').innerHTML = ensembleView(report.ensemble, Number(size.value));
    const i = report.ensemble.sizes.indexOf(Number(size.value));
    const { pre, post } = report.ensemble.expected;
    say(`${Number(size.value) * 5} fits per window. Expected Brier score after cue ${fixed(post[i])}.
      Before cue ${fixed(pre[i])}.`);
  }
  function reset() {
    reference.value = 'band';
    model.value = 'post';
    size.value = '10';
    inspect(5, true);
    changeSize();
    compare();
  }
  reference.onchange = compare;
  model.onchange = () => inspect(Number(bin.value), true);
  bin.onchange = () => inspect(Number(bin.value));
  get('plot').onclick = event => {
    const target = event.target.closest('[data-eprob-pick]');
    if (!target) return;
    bin.value = target.dataset.eprobPick;
    inspect(Number(bin.value));
  };
  size.onchange = changeSize;
  get('reset').onclick = () => { reset(); reference.focus(); };
  get('export').onclick = () => download('EEG-PROBABILITY-LOCAL.json', text);
  reset();
}

export function wireProbability(main) {
  const panel = $('#eprob-panel', main);
  if (!panel) return;
  const get = name => $('#eprob-' + name, panel);
  const status = get('status'), out = get('results'), check = get('check');
  const first = get('first'), second = get('second');
  let sequence = 0;
  function invalidate() {
    ++sequence;
    out.replaceChildren();
    out.removeAttribute('aria-busy');
    status.textContent = '';
    check.disabled = !(first.files.length && second.files.length);
  }
  first.onchange = second.onchange = invalidate;
  get('clear').onclick = () => {
    first.value = second.value = '';
    invalidate();
    status.textContent = 'Files and results cleared.';
    first.focus();
  };
  check.onclick = async () => {
    invalidate();
    if (check.disabled) return;
    const current = sequence, a = first.files[0], b = second.files[0];
    check.disabled = true;
    out.setAttribute('aria-busy', 'true');
    status.textContent = 'Checking both local reports…';
    try {
      const { checkedProbability } = await import('../../../lib/encoder-probability.mjs');
      const { report, digest, text } = await checkedProbability(a, b);
      if (current !== sequence || !main.contains(panel)) return;
      out.innerHTML = panelBody(report, digest);
      install(panel, report, text);
      status.textContent = 'The two local reports match and passed the consistency checks.';
    } catch {
      if (current !== sequence || !main.contains(panel)) return;
      out.replaceChildren();
      status.textContent = 'The reports could not be verified. Select two matching pooled public JSON files up to 32 KiB each. Results and export are withheld.';
    } finally {
      if (current === sequence) {
        out.removeAttribute('aria-busy');
        check.disabled = false;
      }
    }
  };
}
