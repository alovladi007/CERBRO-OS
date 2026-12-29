// Sleep plans and Overview share the same release check. Keep the evidence imports
// off the default Overview route until a project has an actual saved sleep review.
import { makeReview, REVIEW_VERSION } from './sleep-review.mjs';
import { sha256 } from './science.mjs';

const fail = 'The saved sleep review failed its fingerprint or release checks. Reopen the installed study and queue a fresh result.';
const check = ok => { if (!ok) throw Error(fail); };
const hash = data => sha256(JSON.stringify(data));
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const digest = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const idOk = v => typeof v === 'string' && /^[a-zA-Z0-9_.-]{1,128}$/.test(v);
const text = v => typeof v === 'string' && v.length <= 100;
const exact = (v, fields) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v,k));

// Copy only bounded fields relevant to this assessment. Never take an input
// from a different tool, a missing raw input, or an arbitrary record as a recipe.
function capture(run) {
  const { id, at, tool, methodVersion, provenanceSchema, fingerprintEncoding, input, result,
    inputSha256, resultSha256, fullResultSha256 } = run || {};
  check(idOk(id) && text(at) && at.length === 24 && Number.isFinite(Date.parse(at)) &&
    new Date(at).toISOString() === at && tool === 'sleep-review' && methodVersion === REVIEW_VERSION &&
    provenanceSchema === 'cerebro-provenance-v2' && fingerprintEncoding === 'JSON.stringify UTF-8 SHA-256' &&
    [inputSha256, resultSha256, fullResultSha256].every(digest));
  check(exact(input, ['recipe','sha256']) && digest(input.sha256) &&
    exact(input.recipe, ['cohort','scope','model','stage']) && Number.isInteger(input.recipe.stage) &&
    [input.recipe.cohort,input.recipe.scope,input.recipe.model].every(text));
  check(exact(result, ['state','dataset','study','windows','accuracy','macroF1']) &&
    ['pending','investigate','checked'].includes(result.state) && text(result.dataset) && text(result.study) &&
    [result.windows,result.accuracy,result.macroF1].every(Number.isFinite));
  return { id, at, input:structuredClone(input), result:{ ...result }, inputSha256, resultSha256, fullResultSha256 };
}

async function compare(record, sourceId, cache) {
  const { input, result, inputSha256, resultSha256, fullResultSha256 } = record;
  const { state } = result;
  // At most 80 valid recipes, each with three possible local decisions.
  const key = JSON.stringify(input.recipe);
  let expected = cache.get(key);
  if (!expected) {
    const review = await makeReview(input.recipe);
    const { recipe, source, result:metrics } = review;
    const saved = { recipe, sha256:review.sha256 };
    const summary = { dataset:source.dataset, study:source.study, windows:metrics.epochs,
      accuracy:metrics.accuracy, macroF1:metrics.macroF1 };
    expected = { saved, summary, input:await hash(saved), full:await hash(review), results:new Map() };
    if (equal(saved,input)) cache.set(key,expected);
  }
  const summary = { state, ...expected.summary };
  check(equal(input,expected.saved) && equal(result,summary) &&
    inputSha256 === expected.input && fullResultSha256 === expected.full);
  if (!expected.results.has(state)) expected.results.set(state,await hash(summary));
  check(resultSha256 === expected.results.get(state));
  if (sourceId !== undefined && sourceId !== expected.saved.recipe.cohort)
    throw Error('The saved sleep review uses a different cohort. Select the study that supplied the rated nights.');
  return { digest:expected.saved.sha256, study:summary.study, state, at:record.at };
}

export async function verifySleepRun(run, sourceId) {
  const copy = capture(run);
  const verified = await compare(copy, sourceId, new Map());
  check(equal(copy,capture(run)));
  return verified;
}

function snapshot(runs) {
  const ids = new Set(), repeated = new Set(), list = [];
  for (const run of runs) {
    if (!idOk(run?.id)) continue;
    if (ids.has(run.id)) repeated.add(run.id);
    ids.add(run.id);
  }
  for (const run of runs) {
    if (run?.tool !== 'sleep-review') continue;
    const claimed = run.input?.sha256;
    let copy = null;
    if (!repeated.has(run.id)) {
      try { copy = capture(run); } catch { /* Show an unverified count without displaying saved content. */ }
    }
    list.push({ claimed:digest(claimed) ? claimed : null, copy });
  }
  return list;
}

// Runs are stored newest first. The existing sleep review route also resolves the
// first occurrence of the requested digest. Never link through a damaged first
// match, or count a previous decision as current when ordering is contradictory.
export async function inspectSleepQueue(project) {
  const stamp = project.updatedAt, records = snapshot(project.runs);
  const cache = new Map(), latest = new Map(), held = new Set();
  let unverified = 0;
  for (const { claimed, copy } of records) {
    let decision;
    if (copy) {
      try { decision = await compare(copy, undefined, cache); } catch { /* Unverified this release. */ }
    }
    if (!decision) {
      unverified++;
      if (claimed && !latest.has(claimed)) held.add(claimed);
      continue;
    }
    const current = latest.get(decision.digest);
    if (!current) latest.set(decision.digest, decision);
    else if (decision.at > current.at) held.add(decision.digest);
  }
  if (stamp !== project.updatedAt || !equal(records, snapshot(project.runs)))
    throw Error('This project changed while checking its sleep reviews.');
  const open = [];
  let checked = 0;
  for (const { digest, study, state } of latest.values()) {
    if (held.has(digest)) open.push({ study, state:'held' });
    else if (state === 'checked') checked++;
    else open.push({ digest, study, state });
  }
  return { open, checked, unverified };
}
