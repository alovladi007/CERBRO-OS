// Local three-visit comparison. Only the final summary leaves this module.
import { visitWindows } from './longitudinal-review.mjs';
import { quantile } from './stats.mjs';

export const FOLLOWUP_HEADER = 'person,partition,visit,day,imaging,cognition';
export const MAX_FOLLOWUP_BYTES = 2 * 1024 * 1024;
export const MAX_FOLLOWUP_PEOPLE = 2500;
export const FOLLOWUP_DRAWS = 2000;
const measures = ['imaging', 'cognition'];
const rules = ['persistence', 'personalSlope', 'groupSlope', 'sameMeasure', 'bothMeasures'];
const comparisons = [[4,3], [4,0], [3,0], [1,0], [2,0]];
const seeds = [2145391, 2145392];
const minTrain = 40, minObserved = 25, minCell = 10, penalty = 10;

export class FollowupError extends Error {}
function requireValid(ok, message) {
  if (!ok) throw new FollowupError(message);
}

export function followupDesign(options) {
  const horizon = options?.horizon;
  requireValid(Number.isSafeInteger(horizon) && horizon >= 30 && horizon <= 3650,
    'Choose a whole target day from 30 to 3,650.');
  const ranges = {};
  for (const key of measures) {
    const range = options[key];
    requireValid(Array.isArray(range) && range.length === 2 && range.every(v => Number.isFinite(v)
      && Math.abs(v) <= 1e9) && range[1] - range[0] >= 1e-6,
    'Give a lower and higher limit for each measure, at least 0.000001 apart and within ±1 billion.');
    ranges[key] = [range[0], range[1]];
  }
  return {horizon, windows: visitWindows(horizon), ranges, minTrain, minObserved, minCell, penalty,
    bootstrap: {draws: FOLLOWUP_DRAWS, generator: 'mulberry32-rejection', seeds: {imaging: seeds[0], cognition: seeds[1]},
      resampling: 'Separate development and observed evaluation people with replacement, refitting each draw. Type 7 percentile intervals.'}};
}

function number(text) {
  requireValid(text.length <= 32 && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text),
    'Use plain numbers or leave missing measurements empty.');
  const n = Number(text);
  requireValid(Number.isFinite(n) && (n === 0 ? !/[1-9]/.test(text.split(/[eE]/)[0]) : Math.abs(n) >= 1e-12),
    'Use finite values with nonzero magnitudes of at least 0.000000000001.');
  return n;
}

function parse(text, design) {
  requireValid(typeof text === 'string' && text.length <= MAX_FOLLOWUP_BYTES &&
    new TextEncoder().encode(text).length <= MAX_FOLLOWUP_BYTES, 'Use a UTF-8 CSV up to 2 MiB.');
  let breaks = 0;
  for (const _ of text.matchAll(/\r\n|\r|\n/g)) {
    requireValid(++breaks <= 3 * MAX_FOLLOWUP_PEOPLE + 1, 'Supply up to 7,500 visits.');
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  if (lines.at(-1) === '') lines.pop();
  requireValid(lines.shift() === FOLLOWUP_HEADER && lines.length > 0,
    'Use the exact six-column header and at least one visit.');
  const people = new Map();
  for (const line of lines) {
    requireValid(line.length <= 256 && !/["\x00]/.test(line), 'Use plain rows up to 256 characters without quotes.');
    const row = line.split(',');
    const [code, split, visit, time] = row;
    requireValid(row.length === 6 && /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(code),
      'Check participant codes and the six columns on each row.');
    requireValid(['development','evaluation'].includes(split) && /^[012]$/.test(visit),
      'Use development or evaluation with visit 0, 1 or 2.');
    const key = code.toLowerCase(), index = Number(visit), day = number(time);
    const [lo, hi] = design.windows[index];
    requireValid(day >= lo && day < hi, 'A visit is outside its scheduled day window.');
    if (!people.has(key)) people.set(key, {code, split, last: -1, visits: [null,null,null]});
    requireValid(people.size <= MAX_FOLLOWUP_PEOPLE, 'Supply up to 2,500 people.');
    const person = people.get(key);
    requireValid(person.code === code && person.split === split,
      'Keep one code, spelling and partition for every visit of a person.');
    requireValid(person.last < index, 'Keep one row per visit in chronological order within each person.');
    const values = measures.map((name, k) => {
      if (row[4+k] === '') return null;
      const value = number(row[4+k]), range = design.ranges[name];
      requireValid(value >= range[0] && value <= range[1], 'A measurement is outside its declared range.');
      return value;
    });
    person.last = index;
    person.visits[index] = {day, values};
  }
  const sorted = [...people.keys()].sort().map(key => people.get(key));
  const groups = ['development','evaluation'].map(split => sorted.filter(p => p.split === split));
  requireValid(groups.every(g => g.length >= 5), 'Supply at least five distinct people in each partition.');
  return {rows: lines.length, groups};
}

function eligibility(people) {
  let noBaseline = 0, noInterim = 0;
  const kept = [];
  for (const person of people) {
    const [baseline, interim] = person.visits;
    if (!baseline || baseline.values.includes(null)) noBaseline++;
    else if (!interim || interim.values.includes(null)) noInterim++;
    else kept.push(person);
  }
  return {flow: {assigned: people.length, noBaseline, noInterim, eligible: kept.length}, kept};
}

// The numerical fit and application receive no final day, target or attendance field.
function history(people, k, horizon) {
  return people.map(({visits: [a,b]}) => ({
    initial: a.values[k], other: a.values[1-k], current: b.values[k], paired: b.values[1-k],
    rate: (b.values[k] - a.values[k]) / (b.day - a.day), remaining: horizon - b.day,
  }));
}

// Center relative to a sampled row. This keeps constant predictors exactly constant in resamples.
function fit(train, indices) {
  const n = train.length, anchor = train[indices[0]];
  let mx = 0, mz = 0, mr = 0;
  for (let i = 0; i < n; i++) {
    const t = train[indices[i]];
    mx += t.initial - anchor.initial;
    mz += t.other - anchor.other;
    mr += t.rate - anchor.rate;
  }
  mx /= n; mz /= n; mr /= n;
  let xx = 0, zz = 0, xz = 0, xr = 0, zr = 0;
  for (let i = 0; i < n; i++) {
    const t = train[indices[i]];
    const x = (t.initial - anchor.initial) - mx, z = (t.other - anchor.other) - mz, r = (t.rate - anchor.rate) - mr;
    xx += x*x; zz += z*z; xz += x*z; xr += x*r; zr += z*r;
  }
  const sx = Math.sqrt(xx/n) || 1, sz = Math.sqrt(zz/n) || 1;
  const a = xx/(sx*sx) + penalty, b = xz/(sx*sz), c = zz/(sz*sz) + penalty;
  const u = xr/sx, v = zr/sz, det = a*c - b*b;
  requireValid(det > 0 && Number.isFinite(det), 'The development fit could not be computed reliably.');
  return {anchor, mx, mz, meanRate: anchor.rate + mr, sx, sz, single: u/a,
    x: (c*u - b*v)/det, z: (a*v - b*u)/det};
}

function predict(t, model, range, out) {
  const x = ((t.current - model.anchor.initial) - model.mx) / model.sx;
  const z = ((t.paired - model.anchor.other) - model.mz) / model.sz;
  const current = t.current, d = t.remaining, rate = model.meanRate;
  out[0] = current;
  out[1] = current + d*t.rate;
  out[2] = current + d*rate;
  out[3] = current + d*(rate + x*model.single);
  out[4] = current + d*(rate + x*model.x + z*model.z);
  for (let j = 0; j < 5; j++) {
    requireValid(Number.isFinite(out[j]), 'A forecast exceeded numerical limits.');
    out[j] = Math.max(range[0], Math.min(range[1], out[j]));
  }
  return out;
}

function issue(dev, test, k, design) {
  const train = history(dev, k, design.horizon), evaluation = history(test, k, design.horizon);
  const range = design.ranges[measures[k]];
  const model = fit(train, Uint32Array.from(train, (_, i) => i));
  const predicted = evaluation.map(t => predict(t, model, range, new Float64Array(5)));
  return {train, evaluation, range, predicted};
}

function sampler(seed) {
  let state = seed;
  return n => {
    const limit = 4294967296 - 4294967296 % n;
    let next;
    do {
      state = (state + 0x6D2B79F5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), state | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      next = (t ^ (t >>> 14)) >>> 0;
    } while (next >= limit);
    return next % n;
  };
}

function addLoss(scores, predicted, y, loss) {
  for (let j = 0; j < 5; j++) {
    loss[j] = Math.abs(predicted[j] - y);
    scores[j] += loss[j];
  }
  for (let j = 0; j < 5; j++) {
    const pair = comparisons[j];
    scores[5+j] += loss[pair[0]] - loss[pair[1]];
  }
}

function intervals({train, evaluation, range}, observed, targets, seed, progress) {
  const sample = sampler(seed), indices = new Uint32Array(train.length);
  const draws = Array.from({length: 10}, () => new Float64Array(FOLLOWUP_DRAWS));
  const scores = new Float64Array(10), predicted = new Float64Array(5), loss = new Float64Array(5);
  for (let b = 0; b < FOLLOWUP_DRAWS; b++) {
    for (let i = 0; i < indices.length; i++) indices[i] = sample(indices.length);
    const model = fit(train, indices);
    scores.fill(0);
    for (let i = 0; i < observed.length; i++) {
      const index = observed[sample(observed.length)];
      predict(evaluation[index], model, range, predicted);
      addLoss(scores, predicted, targets[index], loss);
    }
    for (let j = 0; j < 10; j++) draws[j][b] = scores[j]/observed.length;
    if ((b+1) % 100 === 0) progress(b+1);
  }
  return draws.map(series => {
    series.sort();
    return [quantile(series, .025), quantile(series, .975)];
  });
}

function summarize(data, people, k, progress) {
  const targets = people.map(p => p.visits[2]?.values[k] ?? null);
  const observed = [], missing = [];
  targets.forEach((v,i) => (v === null ? missing : observed).push(i));
  const absent = missing.filter(i => !people[i].visits[2]).length;
  const report = {eligible: people.length, issued: data ? people.length : 0,
    observed: observed.length, missing: missing.length, absentVisit: absent, blankMeasurement: missing.length - absent};
  if (!data) return {...report, status: 'insufficient-development'};
  if (observed.length < minObserved) return {...report, status: 'insufficient-observations'};

  const {predicted, range: [lo,hi]} = data, n = observed.length, total = people.length;
  const scores = new Float64Array(10), signed = new Float64Array(5), loss = new Float64Array(5);
  for (const i of observed) {
    addLoss(scores, predicted[i], targets[i], loss);
    for (let j = 0; j < 5; j++) signed[j] += predicted[i][j] - targets[i];
  }
  const ci = intervals(data, observed, targets, seeds[k], progress);
  // For a small missing group, do not release any function of their actual forecasts.
  const widened = missing.length > 0 && missing.length < minCell;
  const worst = distance => widened ? (hi-lo)*missing.length :
    missing.reduce((sum, i) => sum + distance(predicted[i]), 0);
  const models = Object.fromEntries(rules.map((name,j) => {
    const width = worst(p => Math.max(p[j] - lo, hi - p[j]));
    return [name, {mae: scores[j]/n, signedError: signed[j]/n, ci95: ci[j],
      fullGroupBounds: [scores[j]/total, (scores[j]+width)/total]}];
  }));
  const contrasts = comparisons.map(([a,b], j) => {
    const width = worst(p => Math.abs(p[a] - p[b])), sum = scores[5+j];
    return {left: rules[a], right: rules[b], delta: sum/n, ci95: ci[5+j],
      fullGroupBounds: [(sum-width)/total, (sum+width)/total]};
  });
  return {...report, status: 'scored', bounds: widened ? 'conservative-range' :
    missing.length ? 'forecast-distances' : 'complete', rules: models, contrasts};
}

export function reviewPairedFollowup(text, options, progress = () => {}) {
  const design = followupDesign(options);
  const {groups, rows} = parse(text, design);
  const [dev, test] = groups.map(eligibility);
  // Issue both endpoints for everyone eligible before looking up either endpoint's outcomes.
  const forecasts = measures.map((_,k) => dev.kept.length >= minTrain ? issue(dev.kept, test.kept, k, design) : null);
  const outcomes = {};
  for (const [k, name] of measures.entries()) {
    outcomes[name] = summarize(forecasts[k], test.kept, k, n => progress(k*FOLLOWUP_DRAWS+n, 2*FOLLOWUP_DRAWS));
    if (outcomes[name].status !== 'scored') progress((k+1)*FOLLOWUP_DRAWS, 2*FOLLOWUP_DRAWS);
  }
  const bothObserved = test.kept.filter(p => p.visits[2] && !p.visits[2].values.includes(null)).length;
  return {
    schema: 'cerebro-paired-followup-v1', design, rows, development: dev.flow, evaluation: test.flow,
    bothObserved, outcomes,
    method: 'Both early measures required. Daily rates from development visits 0 and 1, applied at evaluation visit 1 through the scheduled target day. Predictions clipped to declared ranges. No age adjustment.',
    interpretation: 'Paired absolute error differences use the same observed people for both rules. Negative favors the left rule. Full-group bounds include all eligible evaluation people. Fewer than ten missing use the whole range per missing outcome.',
    limits: 'Exploratory local comparison only. Intervals condition on observed outcomes. Unverified identity, relatedness, choice of ranges, selection, timing and prior exposure can affect results. Counts can disclose small groups. No clinical use.'
  };
}
