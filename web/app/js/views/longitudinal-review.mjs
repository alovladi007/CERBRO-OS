import { $, pageHead, metric, table, download, notice } from '../ui.mjs';
import { reviewLongitudinal, MAX_LONGITUDINAL_BYTES, visitWindows } from '../../../lib/longitudinal-review.mjs';
import { LONGITUDINAL_EVIDENCE } from '../../../lib/longitudinal-review-evidence.mjs';

const count = n => n.toLocaleString('en-US');
const fmt = n => n == null ? '—' : n.toLocaleString('en-US', {maximumFractionDigits: 3});
const ci = result => result?.interval95 ? result.interval95.map(fmt).join(' to ') : 'Unavailable';
const delta = result => result?.mean == null ? '—' : fmt(result.mean);
const periods = ['Baseline', 'Interim', 'Final'];
const names = {imaging: 'Imaging measure', cognition: 'Cognitive measure', value: 'Study measure'};

function history(group, label, n) {
  const rows = group.windows.map((window, i) =>
    [periods[i], count(window.measured), count(window.blank), count(window.absent)]);
  const bias = group.baselineByRetention;
  return '<section><h3>' + label + ' · ' + count(n) + ' people</h3>'
    + table(['Visit', 'Measured', 'Blank', 'Absent'], rows, {numeric: [1,2,3]})
    + '<p>' + count(group.noBaseline) + ' without a baseline value. Of ' + count(group.baseline) +
      ' with a baseline, ' + count(group.absentFinal) + ' had no final visit and ' + count(group.blankFinal) +
      ' had a blank final measurement. ' + count(group.returnedAfterGap) + ' contributed a pair despite a missing interim value.</p>'
    + (bias ? '<p>Mean baseline among those with a final value was ' + fmt(bias.paired)
      + ', compared with ' + fmt(bias.lost) + ' among those without one.</p>' :
      '<p class="small muted">Baseline comparison by retention requires at least five people in both groups.</p>')
    + '</section>';
}

function forecast(f) {
  const models = [
    ['Last observed value', f.persistenceMae, null],
    ['Individual slope', f.personalMae, f.personalMinusPersistence],
    ['Development slope', f.pooledMae, f.pooledMinusPersistence],
  ];
  const max = Math.max(...models.map(row => row[1] ?? 0), 1e-12);
  const scale = value => value == null ? '—' :
    '<svg viewBox="0 0 112 10" width="112" height="10" aria-hidden="true">' +
    '<rect width="112" height="10" rx="4" fill="currentColor" opacity=".09"/>' +
    '<rect width="' + 112 * (value/max) + '" height="10" rx="4" fill="#0b9488"/></svg>';
  return '<h3>Forecast error at the final visit</h3><p>' + count(f.eligible) +
    ' evaluation participants had both early values. ' + count(f.missingFinal) +
    ' had no final measurement, leaving ' + count(f.evaluated) + ' for the comparison. ' +
    count(f.trainingPeople) + ' development participants contributed early slopes.</p>' +
    table(['Forecast', 'Relative size', 'Mean absolute error', 'Difference from last value', '95% interval'],
      models.map(([label, value, difference]) => [label, scale(value), fmt(value), delta(difference), difference ? ci(difference) : '—']),
      {numeric: [2,3,4]}) +
    '<p class="small muted">Smaller errors are better. A negative paired difference favors the slope. ' +
    'All methods use the same evaluation participants. The individual slope uses two early values. ' +
    'The development slope averages early rates across different people. Both forecasts start from the interim value.</p>';
}

function outcome(name, result, report, published) {
  const held = result.evaluation, dev = result.development;
  const attrition = held.absentFinal + held.blankFinal;
  const title = published ? 'Voice recordings · HNR' : names[name];
  return '<section class="card"><div class="eyebrow">Evaluation group · target day ' + report.horizon + '</div>' +
    '<h2>' + title + '</h2><div class="metrics">' +
    metric('Endpoint pairs', count(held.change.n), 'of ' + count(report.evaluationPeople) + ' evaluation participants') +
    metric('Mean paired change', delta(held.change), '95% interval · ' + ci(held.change)) +
    metric('Change per 30 days', delta(held.changePer30Days), '95% interval · ' + ci(held.changePer30Days)) +
    metric('Missing final value', count(attrition), 'of ' + count(held.baseline) + ' with a baseline') + '</div>' +
    '<p>Each change is final minus baseline for the same person. The mean observed span was ' +
    fmt(held.pairedDays) + ' days. The 30-day rate uses each person’s actual interval.</p>' +
    forecast(result.forecast) +
    '<details><summary>Visit coverage, missingness and attrition</summary>' +
    '<div class="grid2">' + history(held, 'Evaluation', report.evaluationPeople) +
    history(dev, 'Development', report.developmentPeople) + '</div>' +
    table(['Group', 'Endpoint pairs', 'Mean change', '95% interval'], [
      ['Development', count(dev.change.n), delta(dev.change), ci(dev.change)],
      ['Evaluation', count(held.change.n), delta(held.change), ci(held.change)],
    ], {numeric: [1,2,3]}) + '</details></section>';
}

function publishedCredit({source, coverage: c}) {
  return '<section class="card"><div class="eyebrow">Public data · Oxford telemonitoring study</div>' +
    '<h2>Parkinsons Telemonitoring</h2><p>Each of 42 people contributed repeated voice recordings. ' +
    'The analysis follows the recorded HNR voice feature. It excludes the interpolated clinical scores. ' +
    'Changes in this feature cannot establish disease progression.</p>' +
    '<details><summary>Data source and exclusions</summary><p>Of ' + count(c.sourceRows) + ' rows, ' +
    count(c.negativeTimeRows) + ' predated recruitment and ' + count(c.outsideWindowRows) +
    ' fell outside the visit windows. The remaining ' + count(c.retainedRows) + ' rows contributed ' +
    count(c.personDays) + ' person-days and ' + count(c.visits) + ' visit summaries. Each day contributes one median. ' +
    'The visit uses the median of those daily values and the median observed day.</p>' +
    '<p>Participant codes determined a fixed 21 / 21 split before forecasting. This is an exploratory comparison in one cohort.</p>' +
    '<p>' + source.credit + ' · <a href="' + source.doi + '" target="_blank" rel="noopener noreferrer">Dataset</a>' +
    ' · <a href="' + source.licenseUrl + '" target="_blank" rel="noopener noreferrer">' + source.license + '</a>.</p>' +
    '<p>Tsanas, Little, McSharry and Ramig, <em>Accurate Telemonitoring of Parkinson’s Disease Progression by Noninvasive Speech Tests</em>, 2010.</p></details></section>';
}

function results(bundle) {
  const {report} = bundle, published = Boolean(bundle.source);
  const aligned = report.aligned;
  return (published ? publishedCredit(bundle) :
    '<section class="card"><div class="eyebrow">Local analysis</div><h2>' + count(report.rows) + ' visit rows</h2>' +
    '<p>' + count(report.developmentPeople) + ' development and ' + count(report.evaluationPeople) + ' evaluation participants.</p></section>') +
    (aligned ? '<section class="card"><h2>Same-visit alignment</h2>' +
      table(['Group', ...periods, 'Both endpoints'], ['development','evaluation'].map(key => [
        key === 'evaluation' ? 'Evaluation' : 'Development', ...aligned[key].sameVisit.map(count), count(aligned[key].bothEndpoints)
      ]), {numeric: [1,2,3,4]}) +
      '<p>Counts require both imaging and cognitive measurements at the same visit. Each outcome below uses its own available pairs.</p></section>' : '') +
    Object.entries(report.outcomes).map(([name, data]) => outcome(name, data, report, published)).join('') +
    '<section class="card"><h2>Interpretation limits</h2><p>' + report.method + '</p><p>' +
    report.uncertainty + ' Intervals describe observed participants and do not correct for selective follow-up or multiple comparisons.</p>' +
    notice(report.limitations, 'warn') + '</section>';
}

export function renderLongitudinalReview(main) {
  main.innerHTML = pageHead('Research / Neurodegeneration', 'Longitudinal review',
    'Follow the same people across visits and compare forecasts against carrying the last value forward.',
    '<a class="btn" href="#research-labs/paired-followup">Paired follow-up forecasts</a> <a class="btn" href="#research-labs/dallas-forecast">Recall and MRI forecasts</a> <a class="btn" href="#research-labs/degeneration">Neurodegeneration lab</a>') +
    '<div id="lr-review" class="stack"><section class="card"><h2>Review repeated visits</h2>' +
    '<p>Use the published analysis or select an authorized, pseudonymized CSV. Local rows stay in this tab. ' +
    'The export contains summary counts and estimates only. Check small groups before sharing.</p>' +
    '<div class="grid2"><label class="field">Target day for local data<input id="lr-horizon" type="number" min="30" max="3650" step="1" value="180"></label>' +
    '<label class="field">Local visit CSV · up to 3 MiB<input id="lr-file" type="file" accept=".csv,text/csv"></label></div>' +
    '<div class="actions"><button id="lr-export" class="btn primary">Export aggregate review</button>' +
    '<button id="lr-public" class="btn">Show public study</button><button id="lr-clear" class="btn">Clear review</button></div>' +
    '<p role="status" id="lr-status"></p><details><summary>CSV format and visit schedule</summary>' +
    '<p>Use one of these two exact headers, without quotes. Leave an outcome blank when no measurement is available.</p>' +
    '<p><code>person,partition,visit,day,value</code></p><p><code>person,partition,visit,day,imaging,cognition</code></p>' +
    '<p>Use one stable code per person, up to 48 letters, digits, underscores or hyphens, starting with a letter or digit. ' +
    'Assign every person to either <code>development</code> or <code>evaluation</code> before analysis. ' +
    'Keep at least five distinct people in each group. Use consistent units within each column.</p>' +
    '<p>Supply up to 60,000 rows of 256 characters each. Record each visit once, in order within person. Omit absent visits and retain people with missing values. ' +
    'Days are elapsed from the protocol origin. Windows include their lower bound and exclude their upper bound.</p>' +
    '<div id="lr-windows"></div><p>For target D the windows are [0, D/6), [D/3, 2D/3) and [5D/6, 7D/6). The table rounds to three decimals. The public study uses day 180.</p>' +
    '</details></section><div id="lr-results" class="stack"></div></div>';
  const root = $('#lr-review', main), el = name => $('#lr-' + name, root);
  let generation = 0, current = null;
  function show(bundle, status) {
    generation++;
    current = bundle;
    el('export').disabled = !bundle;
    el('results').innerHTML = bundle ? results(bundle) : '';
    el('status').textContent = status;
  }
  function schedule() {
    try {
      const windows = visitWindows(el('horizon').valueAsNumber);
      el('windows').innerHTML = table(['Visit','Index','Start day','End day'],
        windows.map(([a,b],i) => [periods[i], i, fmt(a), fmt(b)]), {numeric:[1,2,3]});
    } catch (error) {
      el('windows').textContent = error.message;
    }
  }
  function published() {
    el('horizon').value = '180';
    schedule();
    show(LONGITUDINAL_EVIDENCE, 'Public analysis · 42 people, 126 visits, target day 180.');
  }
  el('horizon').oninput = () => {
    schedule();
    show(null, 'Select a local file for the new target day or show the public study.');
  };
  el('public').onclick = published;
  el('clear').onclick = () => show(null, 'Review cleared. No visit rows were saved.');
  el('file').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    show(null, 'Checking local visits…');
    const token = generation;
    try {
      if (file.size > MAX_LONGITUDINAL_BYTES) throw Error('Choose a CSV up to 3 MiB.');
      const horizon = el('horizon').valueAsNumber;
      visitWindows(horizon);
      const text = await file.text();
      if (token !== generation || !root.isConnected) return;
      const report = reviewLongitudinal(text, horizon);
      show({report}, 'Local review ready. Only the aggregate result remains in this view.');
    } catch (error) {
      if (generation === token && root.isConnected) {
        show(null, error instanceof DOMException ? 'Unable to read the selected file.' : error.message);
      }
    }
  };
  el('export').onclick = () => {
    if (current) download('cerebro-longitudinal-review.json', JSON.stringify(current, null, 2));
  };
  published();
}
