// Recompute a fixed, published aggregate from integer counts. Never trust a file's own digest.
import { sha256 } from './science.mjs';
import { evidence as cassette } from './sleep-evidence.mjs';
import { telemetry } from './sleep-telemetry-evidence.mjs';

export const REVIEW_VERSION = 'cerebro-sleep-review-v1';
export const MAX_REVIEW_BYTES = 32768;
export const STAGES = ['Wake', 'Stage 1', 'Stage 2', 'Stages 3 + 4', 'REM'];
export const COHORTS = { telemetry: 'Sleep Telemetry', cassette: 'Sleep Cassette' };
export const SCOPES = { full: 'Full recordings', sleepContext: 'Sleep with 30-minute margins' };
export const MODELS = { eeg: 'EEG alone', combined: 'EEG and EOG', eog: 'EOG alone', progress: 'Recording progress' };
const sum = xs => xs.reduce((a, b) => a + b, 0);
const check = (ok, message) => { if (!ok) throw Error(message); };
const close = (a, b) => Number.isFinite(b) && Math.abs(a - b) < 1e-12;
const canonical = x => Array.isArray(x) ? x.map(canonical)
  : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])])) : x;
const encode = x => JSON.stringify(canonical(x));

export function replayMatrix(matrix) {
  check(Array.isArray(matrix) && matrix.length === 5 && matrix.every(row =>
    Array.isArray(row) && row.length === 5 && row.every(v => Number.isSafeInteger(v) && v >= 0 && v <= 500000)),
    'Expected a five-stage confusion matrix of integer counts.');
  const support = matrix.map(sum), epochs = sum(support);
  check(support.every(n => n > 0) && epochs <= 500000, 'Check reference stage counts.');
  const stages = STAGES.map((name, i) => {
    const predicted = sum(matrix.map(row => row[i])), matched = matrix[i][i];
    const precision = predicted ? matched / predicted : null;
    return { name, reference: support[i], predicted, matched, missed: support[i] - matched,
      precision, recall: matched / support[i], f1: 2 * matched / (support[i] + predicted) };
  });
  const matched = sum(stages.map(s => s.matched)), accuracy = matched / epochs;
  const chance = sum(stages.map(s => s.reference * s.predicted)) / (epochs * epochs);
  return { epochs, matched, errors: epochs - matched, accuracy, balanced: sum(stages.map(s => s.recall)) / 5,
    macroF1: sum(stages.map(s => s.f1)) / 5, kappa: (accuracy - chance) / (1 - chance), stages };
}

export function sleepReview(recipe) {
  const { cohort, scope, model, stage } = recipe ?? {};
  check([cohort, scope, model].every(x => typeof x === 'string') && Object.hasOwn(COHORTS, cohort) &&
    Object.hasOwn(SCOPES, scope) && Object.hasOwn(MODELS, model) && Number.isInteger(stage) && stage >= 0 &&
    stage < 5, 'Choose a published study, window, model and reference stage.');
  const external = cohort === 'telemetry';
  const src = external ? telemetry : cassette;
  const group = external ? src.scopes[scope] : src[scope];
  const expected = group.models[model];
  const matrix = expected.confusion.map(row => [...row]);
  const result = replayMatrix(matrix);
  const original = src.audit.epochs ?? src.audit.total;
  const { movement, unknown, amplitude } = src.audit;
  const retained = original - movement - unknown - amplitude;
  check(result.epochs === (external ? group.paired.windows : group.epochs) &&
    (scope === 'full' ? result.epochs === retained : result.epochs <= retained) &&
    ['accuracy', 'balanced', 'macroF1', 'kappa'].every(k => close(result[k], expected[k])) &&
    result.stages.every((s, i) => close(s.recall, expected.recall[i])), 'The published metrics and counts disagree.');
  const source = {
    dataset: 'Sleep-EDF Expanded 1.0.0', study: COHORTS[cohort], doi: src.doi, attribution: src.attribution,
    license: src.license, protocol: external ? src.plan : src.protocol,
    indexSha256: external ? src.index : src.indexSha256, trainingFeaturesSha256: external ? src.sourceFeatures : src.featuresSha256,
    people: external ? src.people : src.participants, nights: src.nights,
    design: external ? 'Linear models trained on Sleep Cassette, evaluated on hospital recordings.'
      : 'Random forests evaluated in five participant-held-out folds.',
    exclusions: { original, unknown, movement, amplitude, outsideContext: retained - result.epochs,
      trailingSeconds: external ? src.trailingSeconds : 0 },
  };
  return { schema: REVIEW_VERSION, recipe: { cohort, scope, model, stage }, source, matrix, result,
    limits: 'Pooled epoch counts only. No refit, participant resampling or raw recording verification. Research use only.',
    replay: 'Open Neuroscience laboratories, choose Review sleep results and select this JSON file. Rows are reference stages.' };
}

export async function makeReview(recipe) {
  const data = sleepReview(recipe);
  return { ...data, sha256: await sha256(encode(data)) };
}

export async function checkReview(text) {
  check(typeof text === 'string' && text.length <= MAX_REVIEW_BYTES &&
    new TextEncoder().encode(text).length <= MAX_REVIEW_BYTES, 'Choose a review file up to 32 KiB.');
  let data;
  try { data = JSON.parse(text); } catch { throw Error('Choose a JSON sleep review file.'); }
  check(data?.schema === REVIEW_VERSION, 'Unsupported review version.');
  const expected = await makeReview(data.recipe);
  check(data.sha256 === expected.sha256 && encode(data) === encode(expected),
    'Review mismatch. The file differs from this release. Check its source, counts and version.');
  return expected;
}
