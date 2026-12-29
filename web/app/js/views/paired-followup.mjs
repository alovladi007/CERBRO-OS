import { $, pageHead, notice, metric, table, download, fmt, icon } from '../ui.mjs';
import { FOLLOWUP_HEADER, followupDesign, FollowupError, MAX_FOLLOWUP_BYTES } from '../../../lib/paired-followup.mjs';
import { visitWindows } from '../../../lib/longitudinal-review.mjs';

const labels = {imaging: 'Imaging', cognition: 'Cognition', persistence: 'Last value',
  personalSlope: 'Personal slope', groupSlope: 'Group slope', sameMeasure: 'One measure', bothMeasures: 'Two measures'};
const interval = pair => pair.map(v => fmt(v, 5)).join(' to ');
const dataTable = (name, headers, rows) => table(headers, rows, {numeric: headers.slice(1).map((_,i) => i+1)})
  .replace('<div class="table-wrap">', '<div class="table-wrap" tabindex="0" role="region" aria-label="' + name + '">');

function coverage(report) {
  const development = report.development, evaluation = report.evaluation;
  return '<section class="card" id="followup-coverage"><h2>Who could contribute?</h2>' +
    dataTable('Early history by partition', ['Group','Assigned','Incomplete baseline','Incomplete interim','Eligible'],
      [['Development', development], ['Evaluation', evaluation]].map(([name, g]) =>
        [name, g.assigned, g.noBaseline, g.noInterim, g.eligible])) +
    '<p>Each person appears once. Interim exclusions come after baseline exclusions. Both measures must be available at both early visits.</p>' +
    dataTable('Eligible evaluation participants at follow-up', ['Outcome','Eligible','Forecasts','Observed','Absent visit','Blank value'],
      Object.entries(report.outcomes).map(([name,g]) =>
        [labels[name], g.eligible, g.issued, g.observed, g.absentVisit, g.blankMeasurement])) +
    '<p><strong>' + report.bothObserved + '</strong> eligible evaluation participants had both outcomes. A missing value cannot tell us why a measurement was unavailable.</p></section>';
}

// Same zero point and scale for the observed bootstrap interval and the all-person bounds.
function plot(contrast) {
  const {ci95, fullGroupBounds, delta} = contrast;
  const limit = Math.max(...[delta, ...ci95, ...fullGroupBounds].map(Math.abs)) || 1;
  const x = v => 164 + 142 * v / limit;
  const bar = (pair, y, color) => '<path d="M' + x(pair[0]) + ' ' + y + ' H' + x(pair[1]) +
    ' M' + x(pair[0]) + ' ' + (y-6) + 'v12 M' + x(pair[1]) + ' ' + (y-6) +
    'v12" fill="none" stroke="var(--' + color + ')" stroke-width="3"/>';
  return '<svg viewBox="0 0 328 138" width="100%" font-size="12" aria-hidden="true" focusable="false" fill="currentColor">' +
    '<text x="4" y="14">95% bootstrap interval</text><text x="4" y="69">Missing outcome bounds</text>' +
    '<path d="M22 36H306 M22 90H306" stroke="var(--line-strong)"/>' +
    '<path d="M164 20V106" stroke="currentColor" stroke-dasharray="3 3"/>' +
    bar(ci95, 36, 'accent') + bar(fullGroupBounds, 90, 'chart-2') +
    '<circle cx="' + x(delta) + '" cy="36" r="5" fill="var(--accent)" stroke="var(--bg-elev)"/>' +
    '<text x="4" y="126">−' + fmt(limit, 4) + '</text><text x="164" y="126" text-anchor="middle">0</text>' +
    '<text x="324" y="126" text-anchor="end">+' + fmt(limit, 4) + '</text></svg>';
}

function contrastView(outcome, contrast) {
  const [lo, hi] = contrast.fullGroupBounds;
  const reason = outcome.bounds === 'complete' ? 'All eligible people have this outcome.' :
    outcome.bounds === 'conservative-range' ? 'With fewer than ten missing outcomes, the bounds use the full declared range per missing person.' :
    'For every missing outcome the largest possible difference equals the distance between the two forecasts.';
  const sign = hi < 0 ? 'The entire range favors the first rule.' : lo > 0 ? 'The entire range favors the reference.' :
    (lo === 0 && hi === 0) ? 'The two rules have equal mean error across the eligible group.' : 'The bounds include equal error.';
  return '<div class="metrics">' +
    metric(labels[contrast.left], fmt(outcome.rules[contrast.left].mae, 5), 'Mean absolute error') +
    metric(labels[contrast.right], fmt(outcome.rules[contrast.right].mae, 5), 'Reference error') +
    metric('Paired difference', '<b id="followup-delta">' + fmt(contrast.delta, 5) + '</b>', 'First minus reference') +
    '</div><p>Negative differences favor the first rule. The dot marks the observed difference and the dashed line marks equal error.</p>' +
    '<div class="grid2 fc-grid"><div>' + plot(contrast) + '</div><div><h3>Observed outcomes</h3>' +
    '<p><strong id="followup-ci">' + interval(contrast.ci95) + '</strong> · 95% bootstrap interval for the paired difference among ' +
    outcome.observed + ' observed people, with a fresh development fit in each draw.</p>' +
    '<h3>All eligible people</h3><p><strong id="followup-bounds">' + interval(contrast.fullGroupBounds) +
    '</strong> · possible paired differences across ' + outcome.eligible + ' people, including ' + outcome.missing + ' missing outcomes.</p>' +
    '<p>' + reason + ' ' + sign + ' These limits keep forecasts fixed. They describe missing outcomes separately from sampling uncertainty.</p></div></div>';
}

function addReview(host, report) {
  const scored = Object.keys(report.outcomes).filter(k => report.outcomes[k].status === 'scored');
  const note = report.development.eligible < report.design.minTrain ?
    'Fewer than 40 eligible development people. No forecasts were fitted.' :
    'Each outcome needs 25 observed evaluation participants for scoring. Other outcomes show coverage only.';
  host.innerHTML = coverage(report) +
    (scored.length < 2 ? notice(note, 'warn') : '') +
    (scored.length ? '<section class="card"><h2>Compare forecast errors</h2>' +
      '<div class="grid2"><label class="field">Outcome<select id="followup-outcome">' +
      scored.map(key => '<option value="' + key + '">' + labels[key] + '</option>').join('') +
      '</select></label><label class="field">Forecast comparison<select id="followup-comparison"></select></label></div>' +
      '<p id="followup-scale"></p><div id="followup-contrast" aria-live="polite"></div>' +
      '<details id="followup-all"><summary>Errors for all five rules</summary><div id="followup-rules"></div></details></section>' : '') +
    '<section class="card"><h2>Interpretation</h2><p>' + report.method + '</p><p>' + report.interpretation +
    '</p>' + notice(report.limits, 'warn') + '</section>';
  if (!scored.length) return;
  const select = $('#followup-outcome', host), comparison = $('#followup-comparison', host);
  function compare() {
    const data = report.outcomes[select.value];
    $('#followup-contrast', host).innerHTML = contrastView(data, data.contrasts[comparison.selectedIndex]);
  }
  function choose() {
    const key = select.value, data = report.outcomes[key];
    comparison.innerHTML = data.contrasts.map(({left, right}, i) => '<option value="' + i + '">' + labels[left] +
      ' vs ' + labels[right].toLowerCase() + '</option>').join('');
    $('#followup-scale', host).textContent = 'Target day ' + report.design.horizon + '. Errors use ' + labels[key].toLowerCase() +
      ' units. The forecast range is ' + interval(report.design.ranges[key]) + '.';
    $('#followup-rules', host).innerHTML = dataTable('Forecast error by rule', ['Rule','Mean absolute error','95% interval','Signed error','All-person bounds'],
      Object.entries(data.rules).map(([rule, r]) => [labels[rule], fmt(r.mae,5), interval(r.ci95), fmt(r.signedError,5), interval(r.fullGroupBounds)])) +
      '<p>Signed error is forecast minus observation. The last column bounds mean absolute error across all eligible people.</p>';
    compare();
  }
  select.onchange = choose;
  comparison.onchange = compare;
  choose();
}

function boundsFields(key) {
  return '<div class="grid2">' + ['min','max'].map(limit =>
    '<label class="field">' + labels[key] + (limit === 'min' ? ' minimum' : ' maximum') +
    '<input id="followup-' + key + '-' + limit + '" type="number" min="-1000000000" max="1000000000" step="any" required autocomplete="off"></label>'
  ).join('') + '</div>';
}

export function renderPairedFollowup(main) {
  main.innerHTML = pageHead('Research / Longitudinal studies', 'Paired follow-up forecasts',
    'Does the second measure improve predictions? Compare the same people across rules and check what missing outcomes could change.',
    '<a class="btn" href="#research-labs/longitudinal-review">Longitudinal review</a> <a class="btn" href="#research-labs/dallas-forecast">Dallas analysis</a>') +
    '<div id="followup-review" class="stack" style="grid-template-columns:minmax(0,1fr)"><section class="card"><h2>Set the study ranges</h2>' +
    '<p>Use the valid measurement limits from your protocol, in the units of your file. Choose them before looking at follow-up values. ' +
    'Every forecast stays within these limits.</p>' + boundsFields('imaging') + boundsFields('cognition') +
    '<div class="grid2"><label class="field">Target day<input id="followup-horizon" type="number" min="30" max="3650" step="1" value="180"></label>' +
    '<label class="field">Authorized local visit CSV · up to 2 MiB<input id="followup-file" type="file" style="width:100%;min-width:0" accept=".csv,text/csv"></label></div>' +
    '<p>Visit 0 is baseline. Visit 1 is where forecasts start. Missing outcomes at visit 2 are allowed. ' +
    'Use at least 40 eligible development people and 25 observed evaluation people per scored measure.</p>' +
    '<details id="followup-guide"><summary>CSV format and visit windows</summary>' +
    '<p>Use this exact header with plain UTF-8, no quotes or spaces around commas.</p><p style="overflow-wrap:anywhere"><code>' +
    FOLLOWUP_HEADER + '</code></p><div class="actions"><button class="btn" id="followup-template">Download header</button></div>' +
    '<p>Give each person a unique pseudonymous code of 1 to 48 letters, digits, underscores or hyphens, starting with a letter or digit. ' +
    'Assign development or evaluation before review. Keep one person in one partition and keep relatives together. ' +
    'Use one chronological row per recorded visit. Omit absent visits. Leave missing measurements empty. Keep observed zeros.</p>' +
    '<p>Include up to 2,500 people with at least five per partition. Use the same units across visits, no identifiers or dates. ' +
    'Days are elapsed from the study origin. Window starts are inclusive and ends are exclusive. Displayed limits are rounded.</p>' +
    '<div id="followup-windows"></div></details>' +
    '<details><summary>Forecast and uncertainty methods</summary><p>Compare carrying the last value forward, a personal slope, a development mean slope ' +
    'and two ridge regressions. Both regressions learn early daily change from development baseline values. One uses the target measure. ' +
    'The other adds the second measure. Both apply the fitted rule to interim values. No ages or final dates enter the models.</p>' +
    '<p>Two thousand draws resample development and observed evaluation participants separately with replacement. All rules share the same people within each draw. ' +
    'The intervals do not account for systematic dropout. The missing outcome bounds use declared ranges without filling in outcomes.</p></details>' +
    '<p class="small muted">Local processing only. No project history is created. The JSON contains counts, settings and aggregate estimates. ' +
    'Review small counts and ranges before sharing. Research only.</p>' +
    '<div class="actions"><button class="btn primary" id="followup-run" disabled>Compare forecasts</button>' +
    '<button class="btn" id="followup-clear">Cancel or clear</button>' +
    '<button class="btn" id="followup-export" disabled>' + icon('download',16) + ' Export aggregate JSON</button></div>' +
    '<progress id="followup-progress" aria-label="Forecast comparison" hidden></progress>' +
    '<p id="followup-status" role="status">Set the ranges and choose a local visit file.</p></section>' +
    '<div id="followup-results" style="grid-template-columns:minmax(0,1fr)" hidden></div></div>';

  const root = $('#followup-review', main), get = name => $('#followup-' + name, root);
  const file = get('file'), run = get('run'), save = get('export'), status = get('status'), progress = get('progress');
  const results = get('results'), horizon = get('horizon'), ranges = ['imaging','cognition'].map(name =>
    [get(name + '-min'),get(name + '-max')]);
  let job = null, report = null;
  const observer = new MutationObserver(() => { if (!root.isConnected) stop(); });
  function stop() {
    observer.disconnect();
    job?.terminate();
    job = null;
    progress.hidden = true;
    run.disabled = !file.files.length;
  }
  function reset(message) {
    stop();
    report = null;
    results.classList.remove('stack');
    results.hidden = true;
    results.replaceChildren();
    save.disabled = true;
    status.textContent = message;
  }
  function schedule() {
    try {
      get('windows').innerHTML = dataTable('Visit day windows', ['Visit','Start day','End day'],
        visitWindows(horizon.valueAsNumber).map(([lo,hi], i) => [i,fmt(lo),fmt(hi)]));
    } catch {
      get('windows').textContent = 'Choose a whole target day from 30 to 3,650.';
    }
  }
  schedule();
  [horizon, ...ranges.flat()].forEach(input => {
    input.oninput = () => { reset('Review settings changed. Choose a file or compare with the current settings.'); schedule(); };
  });
  file.onchange = () => reset(file.files.length ? 'File selected. Check the ranges before comparing.' : 'Choose a local CSV.');
  get('template').onclick = () => download('paired-followup-header.csv', FOLLOWUP_HEADER + '\n', 'text/csv;charset=utf-8');
  get('clear').onclick = () => {
    file.value = '';
    horizon.value = '180';
    ranges.flat().forEach(input => { input.value = ''; });
    reset('Cleared the local study and settings.');
    schedule();
  };
  save.onclick = () => {
    if (report) download('cerebro-paired-followup.json', JSON.stringify(report, null, 2) + '\n');
  };
  run.onclick = () => {
    reset('Checking local visits…');
    const source = file.files[0];
    if (!source) return;
    try {
      const [imaging, cognition] = ranges.map(pair => pair.map(input => input.valueAsNumber));
      const options = {horizon: horizon.valueAsNumber, imaging, cognition};
      followupDesign(options);
      if (source.size > MAX_FOLLOWUP_BYTES) throw new FollowupError('Use a UTF-8 CSV up to 2 MiB.');
      const active = job = new Worker(new URL('../../../lib/paired-followup-worker.mjs', import.meta.url), {type: 'module'});
      file.value = '';
      run.disabled = true;
      progress.removeAttribute('value');
      progress.hidden = false;
      observer.observe(document.body, {childList:true, subtree:true});
      active.onerror = active.onmessageerror = () => {
        if (job === active) reset('The local worker failed. Check the installation and retry.');
      };
      active.onmessage = ({data}) => {
        if (job !== active || !root.isConnected) return;
        if (data.done) {
          progress.max = data.total;
          progress.value = data.done;
          status.textContent = 'Checking participants and refitting forecast rules…';
          return;
        }
        stop();
        if (data.error) { reset(data.error); return; }
        report = data.result;
        addReview(results, report);
        results.classList.add('stack');
        results.hidden = false;
        const n = Object.values(report.outcomes).filter(outcome => outcome.status === 'scored').length;
        status.textContent = n ? 'Review ready. Scored ' + n + ' of 2 outcomes.' : 'Coverage only. No outcome met the scoring thresholds.';
        save.disabled = false;
      };
      active.postMessage({file: source, options});
    } catch (error) {
      reset(error instanceof FollowupError ? error.message : 'Unable to start the local study.');
    }
  };
}
