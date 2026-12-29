// Local landmark cohort review. File names, digests of masks and patient-level data do not leave this module.
import { readLesionMask, compareLesionMasks, MASK_MAX_BYTES } from './lesion-masks.mjs';
import { kaplanMeier, tInv } from './stats.mjs';

export const MAX_ONCOLOGY_BYTES = 1024 * 1024;
export const MAX_ONCOLOGY_PAIRS = 256;
export const ONCOLOGY_INPUT = 'cerebro-oncology-link-v1';
export const ONCOLOGY_REPORT = 'cerebro-oncology-review-v1';
const check = (ok, message) => { if (!ok) throw Error(message); };
const code = s => typeof s === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(s);
const digest = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const day = x => Number.isSafeInteger(x) && x >= 0 && x <= 100000;
function fields(row, keys) {
  check(row && typeof row === 'object' && !Array.isArray(row)
    && Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row,k)),
  'Check the required fields. Extra, absent or misnamed fields are unsupported.');
}

function manifest(text) {
  check(typeof text === 'string' && text.length <= MAX_ONCOLOGY_BYTES
    && new TextEncoder().encode(text).byteLength <= MAX_ONCOLOGY_BYTES,
  'Select a JSON manifest up to 1 MiB.');
  const raw = text.replace(/^\uFEFF/,'');
  check(!raw.includes('\\'), 'Use plain field names and codes without escapes.');
  // JSON.parse alone would silently keep the last duplicate key, including repeated event fields.
  const levels = [];
  for (const m of raw.matchAll(/"([^"]*)"\s*(:)?|[{}]/g)) {
    if (m[0] === '{') levels.push(new Set());
    else if (m[0] === '}') levels.pop();
    else if (m[2]) {
      check(levels.length && !levels.at(-1).has(m[1]), 'Repeated JSON field.');
      levels.at(-1).add(m[1]);
    }
  }
  let x;
  try { x = JSON.parse(raw); } catch { throw Error('Invalid JSON manifest.'); }
  fields(x,['schema','origin','landmarkDay','horizonDays','marker','protocolSha256','development','outcomes','molecular','scans']);
  check(x.schema === ONCOLOGY_INPUT && digest(x.protocolSha256), 'Use the specified version and a lowercase protocol SHA-256.');
  check(['diagnosis','resection','enrollment'].includes(x.origin)
    && ['IDH','MGMT','1p19q'].includes(x.marker), 'Choose one supported time origin and molecular marker.');
  check(day(x.landmarkDay) && x.landmarkDay <= 3650 && day(x.horizonDays)
    && x.horizonDays >= 30 && x.horizonDays <= 3650,
  'Use whole days, a landmark from 0 to 3,650 and follow-up from 30 to 3,650 days.');
  for (const name of ['development','outcomes','molecular','scans']) {
    check(Array.isArray(x[name]) && x[name].length <= 5000, 'Use at most 5,000 entries per list.');
  }
  check(x.scans.length > 0 && x.scans.length <= MAX_ONCOLOGY_PAIRS, 'Include between 1 and 256 mask pairs.');
  const trained = new Set(x.development);
  check(trained.size === x.development.length && x.development.every(code), 'Check the distinct development codes.');
  const roster = new Map(), markers = new Map(), scans = new Map(), images = new Set(), hashes = new Set();
  for (const row of x.outcomes) {
    fields(row,['person','entryDay','lastDay','event']);
    check(code(row.person) && !roster.has(row.person), 'Use a unique, lowercase participant code per outcome.');
    check(!trained.has(row.person), 'A development participant appears in the evaluation roster.');
    check(day(row.entryDay) && ((row.lastDay === null && row.event === null) ||
      (day(row.lastDay) && row.lastDay >= row.entryDay && (row.event === 0 || row.event === 1))),
    'Enter a valid entry day and one complete death or last-contact record, or two null outcome fields.');
    roster.set(row.person,row);
  }
  for (const row of x.molecular) {
    fields(row,['person','availableDay','status']);
    check(roster.has(row.person) && !markers.has(row.person), 'Unmatched or repeated molecular record.');
    check((row.status === 'unknown' && row.availableDay === null)
      || (['positive','negative'].includes(row.status) && day(row.availableDay)),
    'Date known marker results by availability. Use null for an unknown result.');
    markers.set(row.person,row);
  }
  for (const row of x.scans) {
    fields(row,['person','scan','scanDay','readyDay','referenceSha256','predictionSha256']);
    check(roster.has(row.person) && !scans.has(row.person) && code(row.scan) && !images.has(row.scan),
      'Match one distinct scan and one pair of masks to each included person.');
    const outcome = roster.get(row.person);
    check(day(row.scanDay) && day(row.readyDay) && row.readyDay >= row.scanDay
      && (outcome.event !== 1 || row.scanDay <= outcome.lastDay),
    'Check acquisition, mask availability and outcome chronology.');
    for (const hash of [row.referenceSha256,row.predictionSha256]) {
      check(digest(hash) && !hashes.has(hash),'Missing, invalid or repeated mask digest. Check file reuse.');
      hashes.add(hash);
    }
    images.add(row.scan);
    scans.set(row.person,row);
  }
  const excluded = {missingOutcome:0, lateEntry:0, deathByLandmark:0, censoredByLandmark:0,
    missingMarker:0, unknownMarker:0, lateMarker:0, missingScan:0, lateScan:0, lateMasks:0};
  const eligible = new Map();
  const L = x.landmarkDay;
  for (const [person, row] of roster) {
    const marker = markers.get(person), scan = scans.get(person);
    if (row.lastDay === null) excluded.missingOutcome++;
    else if (row.entryDay > L) excluded.lateEntry++;
    else if (row.lastDay <= L) excluded[row.event ? 'deathByLandmark' : 'censoredByLandmark']++;
    else if (!marker) excluded.missingMarker++;
    else if (marker.status === 'unknown') excluded.unknownMarker++;
    else if (marker.availableDay > L) excluded.lateMarker++;
    else if (!scan) excluded.missingScan++;
    else if (scan.scanDay > L) excluded.lateScan++;
    else if (scan.readyDay > L) excluded.lateMasks++;
    else eligible.set(person, {status:marker.status, time:row.lastDay-L, event:row.event});
  }
  check(eligible.size >= 10, 'Fewer than ten linked eligible participants. No results released.');
  return {x,eligible,excluded};
}

function matchFiles(scans, files) {
  check(files && files.length === scans.length*2, 'Select exactly two masks per listed scan.');
  const expected = new Set(scans.flatMap(s => [s.scan+'-reference',s.scan+'-prediction']));
  const matched = new Map();
  let total = 0;
  for (const file of files) {
    check(file instanceof Blob && typeof file.name === 'string' && /\.nii(?:\.gz)?$/.test(file.name)
      && file.size > 0 && file.size <= MASK_MAX_BYTES, 'Use .nii or .nii.gz files up to 64 MiB each.');
    const stem = file.name.replace(/\.nii(?:\.gz)?$/, '');
    check(expected.has(stem) && !matched.has(stem), 'Unexpected or duplicate file. Check scan codes and mask roles.');
    matched.set(stem,file);
    total += file.size;
  }
  check(total <= 2*1024**3, 'Selected files exceed 2 GiB.');
  return matched;
}

function describe(data, bounded = false) {
  const values = data.filter(v => v !== null);
  const n = values.length;
  const out = {n, mean:null, interval95:null};
  if (n < 5) return out;
  out.mean = values.reduce((a,b) => a + b,0) / n;
  if (n < 10 || values.every(x => x === values[0])) return out;
  const variance = values.reduce((s,x) => s+(x-out.mean)**2,0)/(n-1);
  if (variance > 0) {
    const margin = tInv(.975,n-1) * Math.sqrt(variance/n);
    out.interval95 = [out.mean-margin, out.mean+margin].map(x => bounded ? Math.min(1,Math.max(0,x)) : x);
  }
  return out;
}

function summarize(rows, horizon) {
  const times = rows.map(r => r.time), events = rows.map(r => r.event);
  const fit = kaplanMeier(times,events);
  const checkpoints = [Math.floor(horizon/3), Math.floor(2*horizon/3), horizon].map(t => {
    const risk = times.filter(v => v >= t).length;
    if (risk < 5) return {day:t,atRisk:null,survival:null,interval95:null};
    const step = fit.steps.findLast(s => s.t <= t);
    return {day:t,atRisk:risk,survival:step.s,
      interval95: rows.length >= 10 && step.s > 0 && step.s < 1 ? [step.lo,step.hi] : null};
  });
  const masks = rows.map(r => r.metrics);
  const segmentation = {
    emptyReference: masks.filter(m => !m.referenceVoxels).length,
    emptyPrediction: masks.filter(m => !m.predictedVoxels).length,
    bothEmpty: masks.filter(m => !m.referenceVoxels && !m.predictedVoxels).length,
    volumeBiasMl: describe(masks.map(m => m.predictedMl - m.referenceMl)),
    absoluteVolumeErrorMl: describe(masks.map(m => Math.abs(m.predictedMl - m.referenceMl))),
  };
  for (const metric of ['dice','iou','sensitivity','precision']) {
    segmentation[metric] = describe(masks.map(m => m[metric]), true);
  }
  const deaths = rows.filter(r => r.event && r.time <= horizon).length;
  const censored = rows.filter(r => !r.event && r.time <= horizon).length;
  return {people:rows.length, deaths, censored, observedBeyond:rows.length-deaths-censored,
    checkpoints, segmentation};
}

function compareStrata(positive, negative, horizon) {
  if (Math.min(positive.length, negative.length) < 5) return null;
  const strata = {positive:summarize(positive,horizon), negative:summarize(negative,horizon)};
  const groups = Object.values(strata);
  // An overall total and one group can recover the other group's sparse mean by subtraction.
  for (const key of ['dice','iou','sensitivity','precision','volumeBiasMl','absoluteVolumeErrorMl']) {
    const pair = groups.map(g => g.segmentation[key]);
    if (pair.some(x => x.n < 5)) {
      for (const x of pair) x.mean = x.interval95 = null;
    }
  }
  for (const i of strata.positive.checkpoints.keys()) {
    const pair = groups.map(g => g.checkpoints[i]);
    if (pair.some(x => x.atRisk === null)) {
      for (const x of pair) x.atRisk = x.survival = x.interval95 = null;
    }
  }
  return strata;
}

export async function reviewOncology(text, files, {signal, onProgress} = {}) {
  signal?.throwIfAborted();
  const {x, eligible, excluded} = manifest(text);
  const masks = matchFiles(x.scans,files);
  let done = 0;
  for (const s of x.scans) {
    signal?.throwIfAborted();
    const reference = await readLesionMask(masks.get(s.scan+'-reference'), {sha256:s.referenceSha256,signal});
    const prediction = await readLesionMask(masks.get(s.scan+'-prediction'), {sha256:s.predictionSha256,signal});
    signal?.throwIfAborted();
    const metrics = compareLesionMasks(reference,prediction);
    if (eligible.has(s.person)) eligible.get(s.person).metrics = metrics;
    done++;
    onProgress?.(done,x.scans.length);
  }
  signal?.throwIfAborted();
  const people = [...eligible.values()];
  const positive = people.filter(row => row.status === 'positive');
  const negative = people.filter(row => row.status === 'negative');
  return {
    schema:ONCOLOGY_REPORT, marker:x.marker, origin:x.origin, landmarkDay:x.landmarkDay,
    horizonDays:x.horizonDays, protocolSha256:x.protocolSha256, developmentPeople:x.development.length,
    rosterPeople:x.outcomes.length, checkedPairs:done, excluded, overall:summarize(people,x.horizonDays),
    strata:compareStrata(positive,negative,x.horizonDays),
    method:'Overall survival from the end of the landmark day. Death is the event. Right censoring uses last contact. Kaplan–Meier risk sets include same-day censoring. Per-person segmentation metrics use equal weights.',
    uncertainty:'Pointwise log-log Greenwood intervals for interior survival estimates. Student intervals for nonconstant segmentation means, bounded to the metric range. Intervals require at least ten people.',
    limitations:'Conditional on observed follow-up and on marker and mask availability. Patient identity, prior training, reference independence and censoring assumptions require external review. Sparse segmentation means and survival checkpoints are withheld for both marker groups. Aggregate counts may be sensitive. Research use only.',
  };
}
