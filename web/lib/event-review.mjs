// Offline research review of disjoint reference intervals and recorded alarms.
// No seizure detection, clinical use, storage or network I/O in this module.
export const INPUT_SCHEMA = 'cerbro-event-input-v1';
export const REVIEW_SCHEMA = 'cerbro-event-review-v1';
export const MAX_EVENT_BYTES = 4 * 1024 * 1024;
const MAX_INTERVALS = 50000;
const MAX_RECORDINGS = 5000;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;
const SHA = /^[0-9a-f]{64}$/;
const check = (value, message) => { if (!value) throw Error(message); };
const ratio = (n,d) => d ? n/d : null;
const median = sorted => sorted.length ?
  (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)]) / 2 : null;

function fields(obj, expected) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === expected.length && expected.every(k => Object.hasOwn(obj, k)),
  'Check the input fields. Do not include names, dates, notes or waveform samples.');
}

function requireKey(k) {
  check(typeof k === 'string' && KEY.test(k), 'Use short pseudonyms containing only letters, numbers, underscores or dashes.');
  return k;
}
function personKey(value) {
  const id = requireKey(value).toLowerCase();
  check(!/^chb[0-9]{2}$/.test(id), 'Use a consistent person code across CHB-MIT cases. A case code is insufficient.');
  return id;
}
function subjectSet(list) {
  check(Array.isArray(list) && list.length > 0 && list.length <= MAX_RECORDINGS,
    'Specify both the development and held-out participants.');
  const ids = new Set(list.map(personKey));
  check(ids.size === list.length, 'Duplicate participant in a study partition.');
  return ids;
}

// Seconds converted to microseconds make coverage accounting exact at interval boundaries.
const US = 1e6;
function tick(value) {
  const rounded = Math.round(value * US);
  check(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 604800 &&
    Math.abs(rounded / US - value) < 1e-10, 'Times must be finite seconds with at most six decimal places.');
  return rounded;
}
const seconds = value => value/US;
function intervals(list, duration, kind, budget) {
  check(Array.isArray(list) && (budget.left -= list.length) >= 0,
    'Use interval arrays with at most 50,000 intervals in total.');
  const result = list.map((item,i) => {
    check(Array.isArray(item) && item.length === 2, 'Each interval needs two times in seconds.');
    const start = tick(item[0]), end = tick(item[1]);
    check(start < end && end <= duration, 'An interval is empty, reversed or outside its recording.');
    return {start, end, index:i};
  }).sort((a,b) => a.start - b.start || a.end - b.end || a.index - b.index);
  if (kind === 'alarms') return result;
  const merged = [];
  for (const entry of result) {
    const last = merged.at(-1);
    check(!last || entry.start >= last.end, 'Reference events and coverage must each be non-overlapping.');
    if (kind === 'coverage' && last && entry.start === last.end) last.end = entry.end;
    else merged.push(entry);
  }
  return merged;
}
function enforceCoverage(items, coverage) {
  let j = 0;
  for (const {start,end} of items) {
    while (j < coverage.length && coverage[j].end <= start) j++;
    check(coverage[j] && coverage[j].start <= start && end <= coverage[j].end,
      'An event or alarm falls outside monitored time or crosses a recording gap.');
  }
}

// Earliest finishing alarm first. An exchange of the chosen alarm with any
// later-finishing match preserves a match to any later disjoint reference.
const before = (a,b) => a.end < b.end || (a.end === b.end &&
  (a.start < b.start || (a.start === b.start && a.index < b.index)));
function push(heap, item) {
  let i = heap.length;
  heap.push(item);
  while (i) {
    const p = (i-1)>>1;
    if (!before(item,heap[p])) break;
    heap[i] = heap[p];
    i = p;
  }
  heap[i] = item;
}
function pop(heap) {
  const result = heap[0], last = heap.pop();
  if (heap.length) {
    let k = 0;
    while (2*k+1 < heap.length) {
      const left = 2*k+1, right = left+1;
      const child = right < heap.length && before(heap[right],heap[left]) ? right : left;
      if (!before(heap[child],last)) break;
      heap[k] = heap[child];
      k = child;
    }
    heap[k] = last;
  }
  return result;
}
function match(events, alarms) {
  const available = [];
  let next = 0;
  for (const event of events) {
    while (next < alarms.length && alarms[next].start < event.end) {
      push(available,{...alarms[next], index:next});
      next++;
    }
    while (available.length && available[0].end <= event.start) pop(available);
    if (available.length) {
      const alarm = pop(available);
      event.alarm = alarm.index;
      event.latency = seconds(alarm.start - event.start);
      alarms[alarm.index].matched = true;
    }
  }
}

function analyzeRecording(record, budget) {
  fields(record,['key','person','seconds','coverage','events','alarms']);
  const duration = tick(record.seconds);
  check(duration > 0, 'A recording must have a positive duration of at most seven days.');
  const coverage = intervals(record.coverage,duration,'coverage',budget);
  const events = intervals(record.events,duration,'events',budget);
  const alarms = intervals(record.alarms,duration,'alarms',budget);
  enforceCoverage(events,coverage);
  enforceCoverage(alarms,coverage);
  match(events,alarms);
  const observed = coverage.reduce((n,r) => n + r.end-r.start,0);
  const pair = e => [seconds(e.start),seconds(e.end)];
  return {duration, observed, details:{
    seconds:seconds(duration), monitoredSeconds:seconds(observed), coverage:coverage.map(pair),
    events:events.map(e => ({interval:pair(e), alarm:e.alarm ?? null, latency:e.latency ?? null})),
    alarms:alarms.map(a => ({interval:pair(a), matched:a.matched === true})),
  }};
}

export function analyzeEvents(input) {
  fields(input,['schema','sourceSha256','protocolSha256','development','heldOut','recordings']);
  check(input.schema === INPUT_SCHEMA, 'Unexpected event file version.');
  check([input.sourceSha256,input.protocolSha256].every(x => typeof x === 'string' && SHA.test(x)),
    'Include the lowercase SHA-256 digests for the source manifest and frozen protocol.');
  const development = subjectSet(input.development), heldOut = subjectSet(input.heldOut);
  for (const key of heldOut) check(!development.has(key), 'Development and held-out participants overlap.');
  check(Array.isArray(input.recordings) && input.recordings.length && input.recordings.length <= MAX_RECORDINGS,
    'Include between 1 and 5,000 evaluation recordings.');
  const seen = new Set(), people = new Map(), details = [], latencies = [];
  let duration = 0, observed = 0, alarms = 0, events = 0, unavailable = 0;
  const budget = {left:MAX_INTERVALS};
  for (const item of input.recordings) {
    const person = personKey(item?.person);
    check(heldOut.has(person), 'Every evaluated recording must belong to a declared held-out participant.');
    const id = requireKey(item.key);
    check(!seen.has(id), 'A recording is listed more than once.');
    seen.add(id);
    const row = analyzeRecording(item,budget);
    details.push(row.details);
    const counts = people.get(person) || {events:0,matched:0,observed:0};
    duration += row.duration;
    observed += row.observed;
    counts.observed += row.observed;
    if (!row.observed) unavailable++;
    events += row.details.events.length;
    counts.events += row.details.events.length;
    alarms += row.details.alarms.length;
    for (const event of row.details.events) if (event.alarm !== null) {
      latencies.push(event.latency);
      counts.matched++;
    }
    people.set(person,counts);
  }
  check(people.size === heldOut.size, 'At least one declared held-out participant has no recording.');
  check(observed > 0, 'No monitored time was supplied for evaluation.');
  latencies.sort((a,b) => a-b);
  const matched = latencies.length, falseAlarms = alarms-matched;
  const scored = Array.from(people.values()).filter(p => p.events);
  const metrics = {
    developmentPeople:development.size, heldOutPeople:heldOut.size,
    peopleWithCoverage:Array.from(people.values()).filter(p => p.observed).length,
    peopleWithEvents:scored.length, recordings:details.length, recordingsWithoutCoverage:unavailable,
    recordingSeconds:seconds(duration), monitoredSeconds:seconds(observed), missingSeconds:seconds(duration-observed),
    coverageFraction:observed/duration, events, alarms, matched, missed:events-matched, falseAlarms,
    sensitivity:ratio(matched,events), meanParticipantSensitivity:ratio(scored.reduce((n,p) => n+p.matched/p.events,0),scored.length),
    precision:ratio(matched,alarms), falseAlarmsPerHour:falseAlarms*3600/seconds(observed),
    latencySeconds:{median:median(latencies), min:latencies.at(0) ?? null, max:latencies.at(-1) ?? null,
      early:latencies.filter(x => x<0).length},
  };
  return {metrics, details};
}

export async function reviewEvents(bytes) {
  check(bytes instanceof Uint8Array && bytes.length && bytes.length <= MAX_EVENT_BYTES,
    'Select a nonempty event JSON file of at most 4 MiB.');
  let input;
  try { input = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
  catch { throw Error('Select a UTF-8 JSON event file.'); }
  const {metrics,details} = analyzeEvents(input);
  check(globalThis.crypto?.subtle, 'Open the app on localhost or HTTPS for local file checks.');
  const hash = await globalThis.crypto.subtle.digest('SHA-256',bytes);
  const inputSha256 = Array.from(new Uint8Array(hash),v => v.toString(16).padStart(2,'0')).join('');
  const report = {
    schema:REVIEW_SCHEMA, scope:'offline-event-assessment', inputSha256,
    sourceSha256:input.sourceSha256, protocolSha256:input.protocolSha256,
    provenance:'Source, protocol and subject keys supplied by the operator. Only the input bytes were hashed here.',
    method:'Disjoint half-open reference intervals. One alarm per event by earliest end among positive overlaps. Signed alarm onset minus event onset in seconds. All monitored hours in the denominator.',
    limitations:'No signal or clinical validation. Identities, completeness of coverage and prior data exposure are unverified.',
    metrics,
  };
  return {report,details};
}

// Guttag J., PhysioNet CHB-MIT 1.0.0, doi:10.13026/C2K01R, ODC-By 1.0. Generated with scripts/chb_annotations.py.
export const CHB_ANNOTATIONS = Object.freeze({
  "schema": "cerbro-chb-annotations-v1",
  "release": "chbmit/1.0.0",
  "manifestSha256": "f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b",
  "attribution": "Guttag J. CHB-MIT Scalp EEG Database v1.0.0. PhysioNet, 2010.",
  "doi": "10.13026/C2K01R",
  "license": "Open Data Commons Attribution License v1.0",
  "limitation": "File clock spans are not validated monitoring time. No waveform or detector evaluation.",
  "bytes": 193336,
  "scope": "text-summaries-only",
  "summaries": 24,
  "listedRecordings": 686,
  "summarizedRecordings": 676,
  "unsummarized": 10,
  "untimed": 12,
  "timedCases": 23,
  "timedPeople": 22,
  "filesWithEvents": 141,
  "positiveListDisagreements": 2,
  "numberFlags": 1,
  "events": 198,
  "eventSeconds": 11611,
  "timedRecordings": 664,
  "timedEvents": 182,
  "timedSeconds": 3461900,
  "timedEventSeconds": 11100
});
