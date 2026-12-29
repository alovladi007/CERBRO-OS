import { $, pageHead, metric, table, download, notice } from '../ui.mjs';
import { readCHBSignalEvidence } from '../../../lib/chb-signal-evidence.mjs';
import { CHB_ANNOTATIONS as source, reviewEvents, MAX_EVENT_BYTES } from '../../../lib/event-review.mjs';

const num = value => value.toLocaleString('en-US');
const pct = value => value == null ? 'Undefined' : (value*100).toFixed(1) + '%';
const sec = value => value == null ? 'Undefined' : value.toLocaleString('en-US',{maximumFractionDigits:6}) + ' s';
const span = pair => pair ? pair.join(' – ') : '—';

function summary(m) {
  const t = m.latencySeconds;
  return '<h2>Held-out event review</h2><div class="metrics">' +
    metric('Event sensitivity',pct(m.sensitivity),m.matched + ' matched · ' + m.missed + ' missed') +
    metric('False alarms',m.falseAlarmsPerHour.toFixed(2) + '/h',m.falseAlarms + ' unmatched alarms') +
    metric('Median onset difference',sec(t.median),t.early + ' alarms began early') +
    metric('Monitoring coverage',pct(m.coverageFraction),sec(m.monitoredSeconds) + ' observed') +
    '</div>' + table(['Measure','Result'],[
      ['Recordings',num(m.recordings) + ' · ' + num(m.recordingsWithoutCoverage) + ' without coverage'],
      ['Held-out people monitored',m.peopleWithCoverage + ' of ' + m.heldOutPeople],
      ['Development participants declared',num(m.developmentPeople)],
      ['Missing recording time',sec(m.missingSeconds)],
      ['Alarm precision',pct(m.precision) + ' · ' + m.alarms + ' alarms'],
      ['Mean sensitivity across people with events',pct(m.meanParticipantSensitivity) + ' · ' + m.peopleWithEvents + ' people'],
      ['Onset difference range',t.min === null ? 'No matches' : sec(t.min) + ' to ' + sec(t.max)],
    ]) + (m.missingSeconds ? notice('Only monitored intervals contribute. Missing time may change the observed event rate.', 'warn') : '') +
    '<p>Reference events and alarms must overlap. Each can match once. ' +
    'A negative difference means an alarm began before the reference onset. ' +
    'The false alarm rate uses all monitored hours, including event time.</p>';
}

function timeline(row) {
  const bars = (runs, y, fill) => runs.map(([a,b]) =>
    '<rect x="' + (1000*a/row.seconds) + '" width="' + (1000*(b-a)/row.seconds) +
      '" y="' + y + '" height="14" fill="' + fill + '"><title>' + span([a,b]) + ' s</title></rect>').join('');
  // Skip very dense displays so the review never creates tens of thousands of SVG nodes.
  const dense = row.events.length + row.alarms.length + row.coverage.length > 1200;
  if (dense) return '<p>Use the interval table for this dense recording.</p>';
  return '<p class="small">Top to bottom · monitored time, reference events and alarms. Gray gaps in the top row have no coverage.</p>' +
    '<svg width="100%" height="78" viewBox="0 0 1000 78" preserveAspectRatio="none" role="img" aria-label="Recording timeline in seconds">' +
    '<rect width="1000" height="78" fill="#9ca3af" opacity=".18"/>' +
    bars(row.coverage,6,'#64748b') + bars(row.events.map(e => e.interval),32,'#008b82') +
    bars(row.alarms.map(a => a.interval),58,'#c66a24') + '</svg>';
}

function recordWindow(root, details) {
  const select = $('#ev-record',root), body = $('#ev-intervals',root);
  let page = 0;
  const size = 30;
  const options = details.map((r,i) => new Option('Recording ' + (i+1) + ' · ' + r.events.length + ' events · ' + r.alarms.length + ' alarms',String(i)));
  select.replaceChildren(...options);
  function show() {
    const r = details[Number(select.value)];
    const rows = r.events.map(e => [span(e.interval), e.alarm === null ? '—' : span(r.alarms[e.alarm].interval),
      e.alarm === null ? 'Missed' : 'Matched', sec(e.latency)]);
    for (const a of r.alarms) if (!a.matched) rows.push(['—',span(a.interval),'False alarm','—']);
    body.innerHTML = '<p>' + sec(r.monitoredSeconds) + ' monitored out of ' + sec(r.seconds) + '.</p>' + timeline(r) +
      (rows.length ? table(['Reference (s)','Alarm (s)','Outcome','Onset difference'],rows.slice(page*size,(page+1)*size)) :
        '<p>No reference events or alarms in this recording.</p>');
    const region = $('.table-wrap',body);
    if (region) { region.tabIndex=0; region.setAttribute('role','region'); region.setAttribute('aria-label','Event matches in seconds'); }
    $('#ev-prev',root).disabled = page === 0;
    $('#ev-next',root).disabled = (page+1)*size >= rows.length;
    $('#ev-range',root).textContent = rows.length ? (page*size+1)+'–'+Math.min((page+1)*size,rows.length)+' of '+rows.length : '';
  }
  select.onchange = () => { page=0; show(); };
  $('#ev-prev',root).onclick = () => { page--; show(); };
  $('#ev-next',root).onclick = () => { page++; show(); };
  show();
}

const percent2 = x => (100*x).toFixed(2)+'%';
const rate3 = x => x.toFixed(3)+'/h';
const signed = x => (x>0 ? '+' : '')+x+' s';

function signalIntervals(e) {
  const rows = [
    ['Event sensitivity','sensitivity',percent2,1],
    ['Mean participant sensitivity','meanParticipantSensitivity',percent2,1],
    ['False alarms per hour','falseAlarmsPerHour',rate3,2],
  ].map(([name,key,format,max])=>{
    const [low,high] = e.uncertainty[key], point = e[key];
    const x = value => 5+190*value/max;
    const graphic = '<svg viewBox="0 0 200 16" width="160" height="16" aria-hidden="true">' +
      '<path d="M5 8 H195" stroke="currentColor" opacity=".22"/>' +
      '<path d="M'+x(low)+' 8 H'+x(high)+'" stroke="currentColor" stroke-width="3"/>' +
      '<circle cx="'+x(point)+'" cy="8" r="5" fill="currentColor"/></svg>';
    return [name,format(point),format(low)+' to '+format(high),graphic];
  });
  return '<h3>Held-out estimates</h3>' +
    table(['Measure','Estimate','95% interval','Estimate and range'],rows,{numeric:[1,2]}) +
    '<p class="small muted">Dots show estimates. Bars show percentile intervals from 10,000 resamples of the 15 people, ' +
    'keeping both files together. Scales run from zero to 100% for sensitivity and zero to two alarms per hour for rates. ' +
    'Intervals reflect this selection and threshold. They do not capture uncertainty about missing labels or other populations.</p>';
}

function signalCoverage({coverage:c,development:d,evaluation:e,checks:k}) {
  const counts = [
    ['Whole recordings','files'],['Recorded seconds','seconds'],['Signal-quality seconds','qualitySeconds'],
    ['Warm-up seconds','warmupSeconds'],['Unready after warm-up (s)','unreadyAfterWarmup'],
    ['Ready seconds','readySeconds'],['Selected EEG channel samples','samples'],['Verified EDF bytes','bytes'],
  ].map(([label,key])=>[label,...[d.exposure,e.exposure,c].map(x=>num(x[key]))]);
  return '<details id="ev-signal-coverage"><summary>Account for all '+num(c.samples)+' selected EEG samples</summary>' +
    table(['Exposure','Development','Held out','Total'],[
      ['People',num(d.people),num(e.people),num(d.people+e.people)],...counts,
      ['Detector ready',...[d.exposure,e.exposure,c].map(x=>percent2(x.readyFraction))],
    ],{numeric:[1,2,3]}) +
    '<p>Every recorded second contributes to the monitoring denominator. Warm-up, unready time after warm-up ' +
    'and ready time sum to that duration. Quality overlaps those categories. Each second contributes eight selected ' +
    'channels at 256 Hz. Measurements from the same person are correlated.</p>' +
    '<p>All '+k.verifiedRecordings+' recordings matched their release hashes and text durations. The ' +
    k.verifiedBinaryAnnotations+' binary annotation files agreed with the summaries at all '+k.verifiedEventBoundaries+
    ' event boundaries. Two independent scorers agreed on counts and signed delays across '+
    k.independentEventChecks+' files, including every held-out recording.</p></details>';
}

function comparisonForm() {
  return '<details id="ev-signal-targets"><summary>Compare the observed results with your own limits</summary>' +
    '<p>Enter two research targets. This compares the full-precision estimates with your limits. ' +
    'The detector threshold stays fixed. This page has no waveforms to score at another threshold.</p>' +
    '<form id="ev-signal-form" autocomplete="off" novalidate><div class="grid2">' +
    '<label class="field">Minimum event sensitivity (%)<input id="ev-min-sensitivity" type="number" inputmode="decimal" min="0" max="100" step="any" required></label>' +
    '<label class="field">Maximum false alarms per hour<input id="ev-max-rate" type="number" inputmode="decimal" min="0" step="any" required></label>' +
    '</div><div class="actions"><button class="btn" type="submit" id="ev-compare">Compare limits</button>' +
    '<button class="btn" type="reset">Clear limits</button></div><p id="ev-comparison" role="status"></p></form>' +
    '<p class="small muted">These limits are arbitrary and cannot establish safety, suitability or clinical benefit.</p></details>';
}

function compareSignals(form, evidence) {
  const status = $('#ev-comparison',form);
  form.onreset = form.oninput = () => { status.textContent=''; };
  form.onsubmit = event => {
    event.preventDefault();
    const minimum = $('#ev-min-sensitivity',form), maximum = $('#ev-max-rate',form);
    try {
      const values = evidence.compare(minimum.valueAsNumber,maximum.valueAsNumber);
      const explain = (label,item) => label+(item.meets ? ' meets' : ' misses')+' your limit. '+
        (item.interval==='crosses' ? 'The interval crosses it.' :
          item.interval==='meets' ? 'The entire interval meets it.' : 'The entire interval misses it.');
      status.textContent = explain('Sensitivity',values.sensitivity)+' '+explain('False alarm rate',values.falseAlarmsPerHour);
    } catch (error) {
      status.textContent = error.message;
      (minimum.validity.valid ? maximum : minimum).focus();
    }
  };
}

async function publicSignalPanel(panel) {
  let evidence;
  try { evidence = await readCHBSignalEvidence(); }
  catch (err) {
    panel.textContent = err.message || 'Public signal aggregate unavailable.';
    return;
  }
  const {report:r} = evidence, {development:d,evaluation:e} = r;
  const bg = e.background, latency = e.latencySeconds, check = d.positiveOnly;
  panel.innerHTML = '<div class="eyebrow">Public EEG benchmark · CHB-MIT 1.0.0</div>' +
    '<h2>Weak detection on an enriched sample</h2>' +
    notice('<strong>'+e.missed+' of '+e.events+' events missed. '+e.falseAlarms+' of '+e.alarms+' alarms were false.</strong> ' +
      'Each participant contributed one file with annotated events and one without. This retrospective benchmark ' +
      'cannot establish routine alert burden or clinical safety. No clinical use.','warn') +
    '<p>These fixed results come from '+e.people+' held-out people and '+e.exposure.files+' whole recordings. ' +
    'They are independent of the local file above.</p>' +
    '<div class="metrics">' +
    metric('Event sensitivity',percent2(e.sensitivity),e.matched+' matches across '+e.events+' events') +
    metric('False alarms',rate3(e.falseAlarmsPerHour),num(e.exposure.seconds)+' recorded seconds') +
    metric('Alarm precision',percent2(e.precision),e.matched+' matches across '+e.alarms+' alarms') +
    metric('Median onset delay',signed(latency.median),signed(latency.min)+' to '+signed(latency.max)+' · '+latency.early+' early') +
    '</div>' + signalIntervals(e) +
    '<p>Onset delays describe only the '+e.matched+' matches. Background files alone had '+bg.falseAlarms+' alarms in '+
    num(bg.seconds)+' seconds ('+rate3(bg.falseAlarmsPerHour)+'). Some events may lack annotations.</p>' + comparisonForm() +
    signalCoverage(r) +
    '<details id="ev-signal-method"><summary>Frozen rule, development check and source</summary>' +
    '<p>Each channel’s one-second mean absolute sample difference was divided by its own usable history in the preceding minute. ' +
    'The third-largest ratio had to reach '+r.threshold+' for three consecutive seconds. The alarm began at the end of the third second ' +
    'and lasted five seconds. Touching and overlapping alarms merged.</p>' +
    '<p>Only '+d.calibrationFiles+' background recordings set the threshold. All files for each person stayed in one partition, ' +
    'including a returning participant. In the separate development positives the rule missed '+check.missed+' of '+check.events+
    ' events. All '+check.alarms+' alarms were false. Development outcomes do not enter the held-out estimates.</p>' +
    '<p>Guttag J. (2010). <a href="https://doi.org/10.13026/C2K01R" rel="noreferrer">CHB-MIT Scalp EEG Database</a>, PhysioNet. ' +
    '<a href="https://physionet.org/content/chbmit/view-license/1.0.0/" rel="noreferrer">Open Data Commons Attribution License 1.0</a>.</p>' +
    '<p>Protocol commit <code style="overflow-wrap:anywhere">'+r.protocolCommit+'</code></p>' +
    '<p>Verified aggregate SHA-256 <code style="overflow-wrap:anywhere">'+evidence.sha256+'</code></p>' +
    '<p>The app verifies the bundled aggregate and its arithmetic. Reproducing the signal analysis requires the public recordings.</p></details>' +
    '<div class="actions"><button class="btn" id="ev-signal-export">Export public signal aggregate</button></div>';
  for (const region of panel.querySelectorAll('.table-wrap')) {
    region.tabIndex = 0;
    region.setAttribute('role','region');
    region.setAttribute('aria-label',region.closest('details') ? 'Recording time and EEG samples' : 'Held-out estimates and intervals');
  }
  compareSignals($('#ev-signal-form',panel),evidence);
  $('#ev-signal-export',panel).onclick = () => download('CHB-SIGNAL-RESULTS.json',evidence.text);
}

export function renderEventReview(main) {
  main.innerHTML = pageHead('Research / Epilepsy','Review seizure events',
    'Compare a frozen list of alarms with independently marked event intervals on held-out people.',
    '<a class="btn" href="#research-labs/chb-enrichment">Check sampling bias</a><a class="btn" href="#research-labs/epilepsy">Epilepsy exercise</a>') +
    '<div class="stack" id="ev-review"><section class="card"><h2>Assess local event times</h2>' +
    '<p>Research only. This tool scores existing alarms. It cannot detect seizures or guide care. ' +
    'Use authorized, pseudonymized files. Data stay in this tab and are never added to your project.</p>' +
    '<label class="field">Event JSON · up to 4 MiB<input id="ev-file" type="file" accept=".json,application/json"></label>' +
    '<div class="actions"><button id="ev-export" class="btn primary" disabled>Export aggregate review</button>' +
    '<button id="ev-clear" class="btn">Clear local review</button></div><p id="ev-status" role="status"></p>' +
    '<details><summary>Input format and scoring rules</summary>' +
    '<p>Use one UTF-8 JSON object with exactly these fields.</p>' +
    table(['Field','Value'],[
      ['schema','<code>cerbro-event-input-v1</code>'],
      ['protocolSha256, sourceSha256','Lowercase SHA-256 digests of the frozen protocol and source manifest.'],
      ['development, heldOut','Nonempty arrays of distinct person codes. Include everyone used for training, tuning or threshold choice in development.'],
      ['recordings','Array of objects containing key, person, seconds, coverage, events and alarms.'],
    ]) +
    '<p>Use stable person codes across all recordings. Group repeated encounters under the same code. Each recording key must be unique. ' +
    'Use 1–64 letters, digits, underscores or dashes for codes and keys.</p>' +
    '<p>Use [start, end] pairs in seconds from the start of the file, with an inclusive start and exclusive end. ' +
    'Coverage lists intervals reviewed for both events and alarms. Include all event-free files. Empty event and alarm arrays are valid. ' +
    'Events and alarms must lie inside monitored time. Reference events cannot overlap each other.</p>' +
    '<p>For each event in chronological order, the overlapping unused alarm that ends earliest wins. ' +
    'Duplicate detections can therefore increase the false alarm count. Missing data, incomplete histories and prior exposure cannot be independently verified.</p></details></section>' +
    '<section id="ev-local" class="card" hidden><div id="ev-result"></div>' +
    '<h3>Inspect individual matches</h3><label class="field">Recording<select id="ev-record"></select></label>' +
    '<div id="ev-intervals"></div><div class="actions"><button class="btn" id="ev-prev">Previous</button>' +
    '<span id="ev-range" role="status"></span><button class="btn" id="ev-next">Next</button></div>' +
    '<p class="small muted">The export contains counts, metrics and digests only. Review small groups for disclosure risk before sharing.</p></section>' +
    '<section id="ev-signal" class="card" aria-label="CHB-MIT public signal benchmark">Checking the public signal aggregate…</section>' +
    '<section class="card"><div class="eyebrow">Public annotation audit · PhysioNet</div><h2>CHB-MIT Scalp EEG Database</h2>' +
    '<div class="metrics">' + metric('Summary annotations',num(source.events),source.filesWithEvents+' files with events') +
    metric('Timed files',num(source.timedRecordings),num(source.timedEvents)+' annotations with file duration') +
    metric('Summed file hours',(source.timedSeconds/3600).toFixed(2),source.timedPeople+' people · '+source.timedCases+' timed cases') +
    '</div><p>This separate inventory covers the full release of public summary text. File clock differences cannot establish usable monitoring time.</p>' +
    '<details><summary>Coverage, discrepancies and source</summary>' +
    '<p>The release lists ' + source.listedRecordings + ' files. Of these, ' + source.unsummarized + ' lack summary entries and ' + source.untimed +
    ' lack clocks. The positive file list disagrees with the summaries on ' + source.positiveListDisagreements +
    ' files. One summary has inconsistent event numbering. Check the original annotations before benchmarking.</p>' +
    '<p>The source describes a returning participant across two cases. Keep those recordings together in any split. ' +
    'This text inventory excludes waveforms and binary annotations. The separate benchmark above covers a selected subset.</p>' +
    '<p>Guttag J. <a href="https://physionet.org/content/chbmit/1.0.0/" rel="noreferrer">CHB-MIT Scalp EEG Database v1.0.0</a> (2010). ' +
    '<a href="https://doi.org/10.13026/C2K01R" rel="noreferrer">10.13026/C2K01R</a> · Open Data Commons Attribution License v1.0.</p>' +
    '<p>Release manifest SHA-256 <code style="overflow-wrap:anywhere">' + source.manifestSha256 + '</code></p>' +
    '<button class="btn" id="ev-source">Export public audit</button></details></section></div>';
  const root = $('#ev-review',main), el = id => $('#ev-'+id,root);
  void publicSignalPanel(el('signal'));
  let generation=0, report=null;
  function reset() {
    ++generation;
    report = null;
    el('local').hidden=true;
    el('export').disabled=true;
    for (const key of ['record','result','intervals','range','status']) el(key).replaceChildren();
    el('record').onchange = el('prev').onclick = el('next').onclick = null;
  }
  el('clear').onclick = () => { reset(); el('file').value=''; el('status').textContent='Local review cleared.'; };
  el('file').onchange = async () => {
    reset();
    const current = generation, file = el('file').files[0];
    if (!file) return;
    el('status').textContent='Checking subject groups, coverage and event times…';
    try {
      if (!file.size || file.size > MAX_EVENT_BYTES) throw Error('Choose a nonempty JSON file of at most 4 MiB.');
      const {report:next,details} = await reviewEvents(new Uint8Array(await file.arrayBuffer()));
      if (current !== generation) return;
      el('result').innerHTML = summary(next.metrics);
      recordWindow(root,details);
      report=next;
      el('local').hidden=false;
      el('export').disabled=false;
      el('status').textContent='Declared groups are disjoint. The source and protocol digests are supplied by the operator.';
    } catch (err) {
      if (current !== generation) return;
      reset();
      el('status').textContent=err.message || 'Invalid event file.';
    }
  };
  el('export').onclick = () => { if (report) download('event-review.json',JSON.stringify(report,null,2)); };
  el('source').onclick = () => download('chbmit-summary-audit.json',JSON.stringify(source,null,2));
}
