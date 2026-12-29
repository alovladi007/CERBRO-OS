import { $, pageHead, metric, table, download, notice } from '../ui.mjs';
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

export function renderEventReview(main) {
  main.innerHTML = pageHead('Research / Epilepsy','Review seizure events',
    'Compare a frozen list of alarms with independently marked event intervals on held-out people.',
    '<a class="btn" href="#research-labs/epilepsy">Epilepsy exercise</a>') +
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
    '<section class="card"><div class="eyebrow">Public annotation audit · PhysioNet</div><h2>CHB-MIT Scalp EEG Database</h2>' +
    '<div class="metrics">' + metric('Summary annotations',num(source.events),source.filesWithEvents+' files with events') +
    metric('Timed files',num(source.timedRecordings),num(source.timedEvents)+' annotations with file duration') +
    metric('Summed file hours',(source.timedSeconds/3600).toFixed(2),source.timedPeople+' people · '+source.timedCases+' timed cases') +
    '</div><p>These numbers come from public summary text, independently of any local review. File clock differences cannot establish usable monitoring time.</p>' +
    '<details><summary>Coverage, discrepancies and source</summary>' +
    '<p>The release lists ' + source.listedRecordings + ' files. Of these, ' + source.unsummarized + ' lack summary entries and ' + source.untimed +
    ' lack clocks. The positive file list disagrees with the summaries on ' + source.positiveListDisagreements +
    ' files. One summary has inconsistent event numbering. Check the original annotations before benchmarking.</p>' +
    '<p>The source describes a returning participant across two cases. Keep those recordings together in any split. ' +
    'No signals or binary annotations were analyzed and no model was scored.</p>' +
    '<p>Guttag J. <a href="https://physionet.org/content/chbmit/1.0.0/" rel="noreferrer">CHB-MIT Scalp EEG Database v1.0.0</a> (2010). ' +
    '<a href="https://doi.org/10.13026/C2K01R" rel="noreferrer">10.13026/C2K01R</a> · Open Data Commons Attribution License v1.0.</p>' +
    '<p>Release manifest SHA-256 <code style="overflow-wrap:anywhere">' + source.manifestSha256 + '</code></p>' +
    '<button class="btn" id="ev-source">Export public audit</button></details></section></div>';
  const root = $('#ev-review',main), el = id => $('#ev-'+id,root);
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
