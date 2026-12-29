import { compareRouting } from './eeg-routing.mjs';
import { compareRepeat } from './routing-repeat.mjs';
import { parseCSV } from './csv.mjs';

export const MAX_BYTES = 4 * 1024 * 1024;
const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/;
const check = (ok, text) => { if (!ok) throw Error(text); };

// One table keeps the source and candidate on an explicitly shared clock.
// Labels are shown locally. Portable results reference column indices only.
export function parseRouting(text) {
  check(typeof text === 'string' && text.length <= MAX_BYTES &&
    new TextEncoder().encode(text).length <= MAX_BYTES, 'Choose a CSV file up to 4 MiB.');
  const {headers, rows} = parseCSV(text);
  check(headers[0] === 'sample' && headers.length >= 3 && headers.length <= 33 && headers.length % 2 === 1,
    'Start with sample, then 1 to 16 reference channels followed by their device channels.');
  const n = (headers.length - 1) / 2;
  const labels = headers.slice(1, 1 + n).map((v, i) => {
    check(/^ref_[A-Za-z0-9.-]{1,24}$/.test(v) && headers[1 + n + i] === 'dev_' + v.slice(4),
      'Use reference names such as ref_C3, followed by device names such as dev_C3 in the same order.');
    return v.slice(4);
  });
  check(rows.length >= 128 && rows.length <= 8192, 'Use 128 to 8,192 consecutive samples.');
  const data = Array.from({length: n * 2}, () => new Float64Array(rows.length));
  for (let t = 0; t < rows.length; t++) {
    const row = rows[t];
    check(row[0] === String(t), 'Number samples consecutively from 0. Gaps and duplicate indices are unsupported.');
    for (let c = 0; c < data.length; c++) {
      const token = row[1 + c], value = Number(token);
      check(numeric.test(token) && Number.isFinite(value) && Math.abs(value) <= 1e9,
        'Use finite numeric microvolt values without missing observations.');
      data[c][t] = value;
    }
  }
  return {labels, reference: data.slice(0, n), candidate: data.slice(n)};
}

// Retain the original error window and require a complete match for both errors.
function experimental(reference, candidate) {
  const n = reference[0].length;
  check(n % 4 === 0, 'The relative rule needs a sample count divisible by four.');
  const {mapping} = compareRepeat(reference, candidate);
  if (mapping.includes(null)) return {mapping, rawRmse: null, correctedRmse: null};
  let raw = 0, corrected = 0;
  for (const [index, {channel, delay}] of mapping.entries()) {
    for (let t = 8; t < n - 8; t++) {
      raw += (candidate[index][t] - reference[index][t]) ** 2;
      corrected += (candidate[index][t + delay] - reference[channel][t]) ** 2;
    }
  }
  const count = reference.length * (n - 16);
  return {mapping, rawRmse: Math.sqrt(raw / count), correctedRmse: Math.sqrt(corrected / count)};
}

export function analyzeRouting(text, hz, rule = 'absolute') {
  check(rule === 'absolute' || rule === 'relative', 'Choose an available routing rule.');
  check(Number.isSafeInteger(hz) && hz >= 16 && hz <= 50000, 'Use a whole sampling rate from 16 to 50,000 Hz.');
  const {labels, reference, candidate} = parseRouting(text);
  const result = rule === 'relative' ? experimental(reference, candidate) : compareRouting(reference, candidate);
  const mapping = result.mapping.map((p, i) => ({
    device: i + 1, reference: p === null ? null : p.channel + 1,
    delaySamples: p?.delay ?? null, delayMs: p === null ? null : p.delay * 1000 / hz,
  }));
  const unresolved = mapping.filter(p => p.reference === null).length;
  return {labels, report: {
    schema: 'cerebro-paired-routing-v1', samplesPerChannel: reference[0].length, hz, units: 'µV',
    window: {firstSample: 8, stopExclusive: reference[0].length - 8},
    unresolved, mapping, rawRmseUv: result.rawRmse, correctedRmseUv: result.correctedRmse,
    method: rule === 'relative' ?
      'Experimental relative rule. First differences, lags −8 to +8 samples, correlation at least 0.80, residual reduction at least 20%, agreement in at least three of four quarters. One-to-one assignment required.' :
      'First differences, lags −8 to +8 samples, correlation at least 0.80, lead at least 0.05. One-to-one assignment required.',
    limits: 'Engineering review of a synchronized pair. Channel numbers start at one. Positive delay means the device lags the reference. No hardware certification.',
  }};
}
