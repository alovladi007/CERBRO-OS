// One contribution per person. The input and intermediate arrays stay inside this call.
import { tInv } from './stats.mjs';

export const MAX_LONGITUDINAL_BYTES = 3 * 1024 * 1024;
export const MAX_VISITS = 60000;
export const LONGITUDINAL_VERSION = 'cerebro-longitudinal-v1';
const MIN_COUNT = 5;
const check = (ok, message) => { if (!ok) throw Error(message); };
const numeric = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const average = values => values.length >= MIN_COUNT ? mean(values) : null;
const has = (person, visit, field) => person.visits[visit]?.values[field] != null;

export function visitWindows(horizon) {
  check(Number.isSafeInteger(horizon) && horizon >= 30 && horizon <= 3650,
    'Use a whole target day from 30 to 3,650.');
  return [[0, horizon / 6], [horizon / 3, 2 * horizon / 3], [5 * horizon / 6, 7 * horizon / 6]];
}

function parse(text, windows) {
  check(typeof text === 'string' && text.length <= MAX_LONGITUDINAL_BYTES
    && new TextEncoder().encode(text).byteLength <= MAX_LONGITUDINAL_BYTES,
    'Use a UTF-8 CSV up to 3 MiB.');
  check(!/["\x00]/.test(text), 'Use plain comma-separated columns without quotes.');
  let breaks = 0;
  for (const _ of text.matchAll(/\r\n|\n|\r/g)) {
    check(++breaks <= MAX_VISITS + 1, 'Include up to 60,000 visits.');
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  if (lines.at(-1) === '') lines.pop();
  check(lines.length > 1 && lines.length <= MAX_VISITS + 1, 'Include 1 to 60,000 visits.');
  const head = lines.shift();
  const paired = head === 'person,partition,visit,day,imaging,cognition';
  check(paired || head === 'person,partition,visit,day,value', 'Use the exact visit header from the format guide.');
  const fields = paired ? ['imaging', 'cognition'] : ['value'];
  const people = new Map();
  for (const line of lines) {
    check(line.length <= 256, 'Limit each visit row to 256 characters.');
    const [code, split, index, time, ...cells] = line.split(',');
    check(cells.length === fields.length && /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(code),
      'Check the number of columns and the participant codes.');
    check(split === 'development' || split === 'evaluation', 'Use development or evaluation for every partition.');
    check(/^[012]$/.test(index) && numeric.test(time), 'Use a visit index of 0, 1 or 2 and an elapsed day.');
    const visit = Number(index), day = Number(time);
    check(day >= windows[visit][0] && day < windows[visit][1],
      'A visit falls outside its time window. Check the target day and visit schedule.');
    const key = code.toLowerCase();
    if (!people.has(key)) people.set(key, {code, split, last: -1, visits: [null, null, null]});
    const person = people.get(key);
    check(person.code === code, 'Participant codes differ only in letter case.');
    check(person.split === split, 'A person occurs in both partitions. Keep every visit together.');
    check(visit > person.last, 'Keep one row per visit, in chronological order for each person.');
    const values = cells.map(cell => {
      if (cell === '') return null;
      check(numeric.test(cell) && Math.abs(Number(cell)) <= 1e9, 'Use finite measurements or empty cells.');
      return Number(cell);
    });
    person.visits[visit] = {day, values};
    person.last = visit;
  }
  const development = [], evaluation = [];
  for (const person of people.values()) (person.split === 'development' ? development : evaluation).push(person);
  check(development.length >= MIN_COUNT && evaluation.length >= MIN_COUNT,
    'Supply at least five distinct people in each partition.');
  return {development, evaluation, fields, rows: lines.length};
}

function describe(values) {
  const n = values.length, estimate = average(values);
  const result = {n, mean: estimate, interval95: null};
  if (n < 10 || values.every(v => v === values[0])) return result;
  const variance = values.reduce((s, x) => s + (x - estimate) ** 2, 0) / (n - 1);
  if (variance === 0) return result;
  const margin = tInv(.975, n - 1) * Math.sqrt(variance / n);
  result.interval95 = [estimate - margin, estimate + margin];
  return result;
}

function history(people, field) {
  const windows = [0, 1, 2].map(visit => {
    const absent = people.filter(p => !p.visits[visit]).length;
    const measured = people.filter(p => has(p, visit, field)).length;
    return {measured, absent, blank: people.length - measured - absent};
  });
  const baseline = people.filter(p => has(p, 0, field));
  const paired = baseline.filter(p => has(p, 2, field));
  const lost = baseline.filter(p => !has(p, 2, field));
  const absentFinal = lost.filter(p => !p.visits[2]).length;
  const changes = paired.map(({visits: v}) => v[2].values[field] - v[0].values[field]);
  const elapsed = paired.map(({visits: v}) => v[2].day - v[0].day);
  const comparable = lost.length >= MIN_COUNT && paired.length >= MIN_COUNT;
  return {
    windows, baseline: baseline.length, noBaseline: people.length - baseline.length,
    absentFinal, blankFinal: lost.length - absentFinal,
    returnedAfterGap: paired.filter(p => !has(p, 1, field)).length,
    pairedDays: average(elapsed), change: describe(changes),
    changePer30Days: describe(changes.map((delta, i) => 30 * delta / elapsed[i])),
    baselineByRetention: comparable ? {
      paired: mean(paired.map(p => p.visits[0].values[field])),
      lost: mean(lost.map(p => p.visits[0].values[field])),
    } : null,
  };
}

function forecast(development, evaluation, field, horizon) {
  const early = p => has(p, 0, field) && has(p, 1, field);
  const slope = ({visits: v}) => (v[1].values[field] - v[0].values[field]) / (v[1].day - v[0].day);
  const train = development.filter(early);
  const rate = average(train.map(slope));
  const eligible = evaluation.filter(early);
  const test = eligible.filter(p => has(p, 2, field));
  const persistent = [], personal = [], pooled = [];
  for (const person of test) {
    const middle = person.visits[1];
    const value = middle.values[field];
    // The prediction time is fixed in advance. The final attendance date never enters a predictor.
    const remaining = horizon - middle.day;
    const byPerson = value + slope(person) * remaining;
    const byGroup = rate === null ? null : value + rate * remaining;
    const target = person.visits[2].values[field];
    persistent.push(Math.abs(value - target));
    personal.push(Math.abs(byPerson - target));
    if (byGroup !== null) pooled.push(Math.abs(byGroup - target));
  }
  const difference = errors => describe(errors.map((loss, i) => loss - persistent[i]));
  return {
    trainingPeople: train.length, eligible: eligible.length, evaluated: test.length,
    missingFinal: eligible.length - test.length, meanDailyTrainingSlope: rate,
    persistenceMae: average(persistent), personalMae: average(personal), pooledMae: average(pooled),
    personalMinusPersistence: difference(personal),
    pooledMinusPersistence: rate === null ? null : difference(pooled),
  };
}

export function reviewLongitudinal(text, horizon = 180) {
  const windows = visitWindows(horizon);
  const {development, evaluation, fields, rows} = parse(text, windows);
  const outcomes = {};
  for (const [i, name] of fields.entries()) {
    outcomes[name] = {
      development: history(development, i), evaluation: history(evaluation, i),
      forecast: forecast(development, evaluation, i, horizon),
    };
  }
  const overlap = people => ({
    sameVisit: [0, 1, 2].map(v => people.filter(p => has(p, v, 0) && has(p, v, 1)).length),
    bothEndpoints: people.filter(p => [0, 2].every(v => has(p, v, 0) && has(p, v, 1))).length,
  });
  return {
    schema: LONGITUDINAL_VERSION, horizon, windows, rows, developmentPeople: development.length,
    evaluationPeople: evaluation.length, outcomes,
    aligned: fields.length === 2 ? {development: overlap(development), evaluation: overlap(evaluation)} : null,
    method: 'Each person contributes once per estimate. Paired changes use observed endpoints. Forecasts use only the first two visits and target the scheduled final day.',
    uncertainty: '95% Student intervals across independent people, conditional on the fitted development slope. No interval for fewer than ten or zero variance. No means below five.',
    limitations: 'Complete cases may be selected. Missing visits, identity aliases, prior exposure and external validity cannot be verified. Aggregate counts can be sensitive. Research only.',
  };
}
