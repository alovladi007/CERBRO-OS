// Aggregate operator records locally. No database, uploads, telemetry or price estimates.
import { createHash } from 'node:crypto';
import { constants, closeSync, fstatSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { checkSource, getMethods } from '../server/replay-methods.mjs';
import { checkEncoderFolds, recoverySummary, replaySummary } from '../web/lib/study-inventory.mjs';
import { evaluation } from '../web/lib/encoder-evaluation.mjs';
import { rebuild } from '../web/lib/encoder-rebuild-evidence.mjs';
import { runMethod, workerConfig } from './replay-worker.mjs';

const ROOT = realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const LIMIT = 2 * 1024 * 1024;
const METHODS = getMethods('chb-annotations,eeg-integrity,eeg-archive,neonatal-agreement');
const FAILURES = ['interrupted','timeout','memory','source','mismatch','worker'];
const SCHEMA = 'cerebro-pilot-measurement-v1';
const requireValid = ok => { if (!ok) throw Error('Invalid pilot evidence'); };
const count = (value,max = 1_000_000) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) && !/^0+$/.test(value);
const uuid = value => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const ratio = (n,d) => d ? n/d : null;
const sum = values => values.reduce((a,b) => a+b,0);
function fields(value,names) {
  const keys = names.split(' ');
  requireValid(value && typeof value === 'object' && !Array.isArray(value) &&
    keys.length === Object.keys(value).length && keys.every(k => Object.hasOwn(value,k)));
}
function time(value) {
  requireValid(typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value);
  return Date.parse(value);
}
function unique(set,id) {
  requireValid(uuid(id) && !set.has(id));
  set.add(id);
}
function duration(samples,expected) {
  samples.sort((a,b) => a-b);
  const n = samples.length, i = n >> 1;
  return { observations:n, expected, missing:expected === null ? null : expected-n,
    medianMillis:n ? (samples[i]+samples[(n-1)>>1])/2 : null, maxMillis:n ? samples.at(-1) : null };
}

function validateReceipt(job,start,end) {
  fields(job,'schema id revision projectHash method state created updated attempts result failure review');
  const {state,attempts,method,result,failure,review} = job;
  const created = time(job.created), updated = time(job.updated);
  const match = METHODS.find(m => m.kind === method?.kind);
  // The imagery label changed when archive-wide routing was introduced. Its pin did not.
  const legacy = match?.kind === 'eeg-integrity' &&
    isDeepStrictEqual({...match,label:'EEGMMIDB signal quality and routing'},method);
  requireValid(job.schema === 'cerebro-team-replay-v1' && count(job.revision,2147483647) &&
    job.revision > 0 && hex(job.projectHash) && match && (legacy || isDeepStrictEqual(match,method)) &&
    start <= created && created <= updated && updated < end && count(attempts,3) &&
    ['queued','running','verified','cancelled','failed'].includes(state));
  if (state === 'queued') requireValid(attempts < 3);
  if (!['queued','cancelled'].includes(state)) requireValid(attempts > 0);
  if (state === 'failed') {
    requireValid(FAILURES.includes(failure) && (failure !== 'interrupted' || attempts === 3));
  } else requireValid(failure === null);
  if (state === 'verified') {
    fields(result,'fingerprint peakKiB cpuMillis wallMillis python');
    requireValid(result.fingerprint === match.expected && typeof result.python === 'string' &&
      /^3\.\d{1,2}\.\d{1,2}$/.test(result.python) &&
      ['peakKiB','cpuMillis','wallMillis'].every(k => count(result[k],1_000_000_000)));
  } else requireValid(result === null);
  if (review !== null) {
    fields(review,'verdict at reviewerDeleted');
    const at = time(review.at);
    requireValid(state === 'verified' && ['accepted','investigate'].includes(review.verdict) &&
      typeof review.reviewerDeleted === 'boolean' && created <= at && at <= updated);
  }
}

function setups(report,start,end) {
  if (report === null) return null;
  fields(report,'planned records evidenceSha256');
  requireValid(hex(report.evidenceSha256) && count(report.planned,1000) &&
    Array.isArray(report.records) && report.records.length <= report.planned);
  const seen = new Set(), done = [];
  for (const record of report.records) {
    fields(record,'token startedAt readyAt');
    unique(seen,record.token);
    const began = time(record.startedAt);
    requireValid(began >= start && began < end);
    if (record.readyAt !== null) {
      const ready = time(record.readyAt);
      requireValid(began <= ready && ready < end);
      done.push(ready-began);
    }
  }
  return {...duration(done,report.planned), unfinished:seen.size-done.length, unrecorded:report.planned-seen.size};
}

function resumes(report,jobs) {
  const expected = sum(jobs.map(j => Math.max(0,j.attempts-1)));
  const waiting = jobs.filter(job => job.state === 'queued' && job.attempts > 0).length;
  if (report === null) return {...duration([],expected), waiting, evidenceSupplied:false};
  fields(report,'records evidenceSha256');
  requireValid(hex(report.evidenceSha256) && Array.isArray(report.records) && report.records.length <= expected);
  const observed = new Map(), samples = [];
  for (const record of report.records) {
    fields(record,'job attempt interruptedAt resumedAt');
    const key = record.job + '/' + record.attempt;
    requireValid(uuid(record.job) && count(record.attempt,3) && record.attempt >= 2 && !observed.has(key));
    observed.set(key,record);
  }
  for (const job of jobs) {
    let last = time(job.created);
    for (let n=2; n<=job.attempts; n++) {
      const record = observed.get(job.id + '/' + n);
      if (!record) continue;
      const stop = time(record.interruptedAt), restart = time(record.resumedAt);
      requireValid(last <= stop && stop <= restart && restart <= time(job.updated));
      samples.push(restart-stop);
      last = restart;
    }
  }
  requireValid(samples.length === observed.size);
  return {...duration(samples,expected), waiting, evidenceSupplied:true};
}

function coverage(data,window) {
  requireValid(data.start === window.start && data.end === window.end && hex(data.evidenceSha256) &&
    ['complete','partial'].includes(data.coverage));
}

function accessSummary(data,window) {
  if (data === null) return null;
  fields(data,'start end coverage evidenceSha256 exceptions');
  coverage(data,window);
  requireValid(count(data.exceptions));
  return {coverage:data.coverage, recorded:data.exceptions, exceptions:data.coverage === 'complete' ? data.exceptions : null};
}

// Integer millionths avoid rounding the expense itself. Retain both operands of the ratio.
function costs(data,window,complete,closed,verified) {
  if (data === null) return null;
  fields(data,'start end coverage evidenceSha256 basis scope currency actualMicros');
  coverage(data,window);
  requireValid(['invoice','settled-ledger'].includes(data.basis) && ['compute','all-in'].includes(data.scope) &&
    ['USD','EUR','GBP','CAD','AUD','CHF','JPY'].includes(data.currency) &&
    typeof data.actualMicros === 'string' && /^(0|[1-9]\d{0,17})$/.test(data.actualMicros));
  const reason = data.coverage !== 'complete' ? 'incomplete-expenses' :
    !complete ? 'unreconciled-jobs' : !closed ? 'open-jobs' : !verified ? 'no-verified-jobs' : null;
  const n = BigInt(verified);
  return {basis:data.basis,scope:data.scope,currency:data.currency,coverage:data.coverage,
    recordedMicros:data.actualMicros,verifiedJobs:verified,reason,
    perVerifiedMicros:reason ? null : String((BigInt(data.actualMicros)+n/2n)/n)};
}

function invocation(jobs) {
  const results = jobs.filter(j => j.state === 'verified').map(j => j.result);
  return {wall:duration(results.map(r => r.wallMillis),results.length),
    cpu:duration(results.map(r => r.cpuMillis),results.length),
    peakKiB:results.length ? Math.max(...results.map(r => r.peakKiB)) : null};
}

function teamSummary(window) {
  const {submitted,receipts:jobs} = window;
  const start = window.start === null ? -Infinity : time(window.start);
  const end = window.end === null ? Infinity : time(window.end);
  requireValid(start < end && Array.isArray(jobs) && jobs.length <= 1000 &&
    (submitted === null || (count(submitted) && submitted >= jobs.length)));
  const complete = submitted === jobs.length, seen = new Set(), sources = new Set();
  const states = {queued:0,running:0,verified:0,failed:0,cancelled:0};
  const failures = Object.fromEntries(FAILURES.map(reason => [reason,0]));
  const reviews = {accepted:0,investigate:0,unreviewed:0};
  for (const job of jobs) {
    validateReceipt(job,start,end);
    unique(seen,job.id);
    sources.add(job.method.kind);
    states[job.state]++;
    if (job.failure) failures[job.failure]++;
    if (job.state === 'verified') reviews[job.review?.verdict ?? 'unreviewed']++;
  }
  // The independent submission log must cover exactly the same jobs before costs or
  // completion rates can be attributed. Equal counts alone cannot detect substitutions.
  if (complete) requireValid(sha(JSON.stringify([...seen].sort())) === window.submissionsSha256);
  for (const kind of sources) checkSource(kind);
  const {verified,failed,cancelled} = states;
  const comparisons = verified + failures.mismatch;
  const terminal = verified + failed + cancelled;
  const byMethod = {};
  for (const kind of [...sources].sort()) {
    const rows = jobs.filter(j => j.method.kind === kind);
    byMethod[kind] = {observed:rows.length,verified:rows.filter(j => j.state === 'verified').length,
      failed:rows.filter(j => j.state === 'failed').length,
      mismatches:rows.filter(j => j.failure === 'mismatch').length,successfulInvocation:invocation(rows)};
  }
  return {schema:SCHEMA,unit:'team-job',submitted,observed:jobs.length,reconciled:complete,
    missingReceipts:submitted === null ? null : submitted-jobs.length,
    observedStates:states, observedFailureReasons:failures, observedReviews:reviews,
    verifiedCompletion:complete ? ratio(verified,submitted) : null,
    terminalFraction:complete ? ratio(terminal,submitted) : null,
    failedJobs:complete ? failed : null,
    comparison:{observed:comparisons,discrepancies:comparisons ? failures.mismatch : null,
      discrepancyFraction:ratio(failures.mismatch,comparisons)},
    successfulInvocation:invocation(jobs),byMethod,
    setup:setups(window.setups,start,end),
    resume:resumes(window.resumes,jobs),
    access:accessSummary(window.access,window), cost:costs(window.cost,window,complete,terminal === jobs.length,verified)};
}

function fitReport(data) {
  let total, pairs, partialFits = null, absentFits = null, remainingEpochs = null, replay = null;
  if (data.schema === 'cerbro-run-status-v1') {
    fields(data,'schema ledgerSha256 completeFits completePairs partialFits missingFits remainingEpochs');
    ({completeFits:total,completePairs:pairs,partialFits,missingFits:absentFits,remainingEpochs} = data);
    requireValid(hex(data.ledgerSha256) && count(total,100) && count(pairs,50) &&
      2*pairs <= total && total-pairs <= 50 && count(partialFits,100) &&
      count(absentFits,100) && partialFits+absentFits+total === 100 &&
      count(remainingEpochs,4000) && remainingEpochs >= absentFits*40 &&
      remainingEpochs <= (100-total)*40-partialFits);
  } else if (data.schema === 'cerbro-recovery-v1') {
    ({total,pairs,partialFits,absentFits,remainingEpochs} = recoverySummary(data));
  } else {
    const parsed = replaySummary(data);
    ({total,pairs} = parsed);
    replay = {engine:parsed.engine,compared:total,discrepancies:total ? 0 : null,
      tolerance:data.tolerance,maxAbsoluteError:data.maxAbsoluteError};
  }
  return {schema:SCHEMA,unit:'encoder-fit',expected:100,complete:total,completion:total/100,
    pairedStarts:pairs,partialFits,absentFits,remainingEpochs,replay,
    failedJobs:null,setup:null,resume:null,access:null,cost:null};
}

export function pilotSummary(value) {
  if (Array.isArray(value) || value?.schema === 'cerebro-team-replay-v1') {
    const receipts = Array.isArray(value) ? value : [value];
    requireValid(receipts.length > 0);
    return teamSummary({submitted:null,receipts,start:null,end:null,setups:null,resumes:null,access:null,cost:null});
  }
  if (value?.schema === 'cerebro-pilot-window-v1') {
    fields(value,'schema start end submitted submissionsSha256 receipts setups resumes access cost');
    requireValid(value.start !== null && value.end !== null &&
      (value.submitted === null ? value.submissionsSha256 === null : hex(value.submissionsSha256)));
    return teamSummary(value);
  }
  return fitReport(value);
}

export function published() {
  const hash = name => sha(readFileSync(new URL(name,import.meta.url)));
  requireValid(hash('../web/lib/encoder-evaluation.mjs') === 'db7415bd0d601ddc28c0efde318efb3761ef04bf74134d7b0fff394e3a44da27' &&
    hash('../web/lib/encoder-rebuild-evidence.mjs') === '718b1ae92543463de10243e44ba788a109d0104f1b6b9325a48d27997a7f988f' &&
    hash('eeg_validation_replay.py') === evaluation.sha256['eeg_validation_replay.py'] &&
    evaluation.fits === 100 && evaluation.innerReplay.complete &&
    checkEncoderFolds(rebuild.folds,rebuild.numpy,rebuild.cpu));
  return {schema:SCHEMA,source:'published-aggregates-only',
    separateTrainingRebuild:{cpu:fitReport(rebuild.cpu),numpy:fitReport(rebuild.numpy)},
    completedEvaluation:fitReport(evaluation.innerReplay)};
}

async function chbReplay(directory) {
  const config = workerConfig({REPLAY_METHODS:'chb-annotations',REPLAY_CHB_DIR:directory,
    REPLAY_PYTHON:process.env.REPLAY_PYTHON || '/usr/bin/python3'});
  const method = config.methods[0];
  const result = await runMethod(config,method);
  const matched = !result.failure && result.fingerprint === method.expected;
  requireValid(matched || FAILURES.includes(result.failure));
  return {schema:SCHEMA,unit:'local-annotation-worker-invocation',invocations:1,
    verified:Number(matched),failed:Number(!matched),failure:result.failure ?? null,
    discrepancies:matched ? 0 : result.failure === 'mismatch' ? 1 : null,
    wallMillis:result.wallMillis ?? null,cpuMillis:result.cpuMillis ?? null,peakKiB:result.peakKiB ?? null,
    setup:null,resume:null,access:null,cost:null};
}

// Reject duplicate keys, including escaped aliases, before interpreting a receipt.
function decode(bytes) {
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes), stack = [];
  let items = 0;
  for (let i=0; i<text.length; i++) {
    const c = text[i];
    if (c === '{' || c === '[' || c === ',') requireValid(++items < 100000);
    if (c === '{' || c === '[') {
      requireValid(stack.length < 14);
      stack.push(new Set());
    } else if (c === '}' || c === ']') stack.pop();
    else if (c === '"') {
      const start = i;
      while (++i < text.length && text[i] !== '"') if (text[i] === '\\') i++;
      requireValid(i < text.length);
      const finish = i+1;
      while (/\s/.test(text[i+1])) i++;
      if (text[i+1] === ':') {
        const key = JSON.parse(text.slice(start,finish));
        const keys = stack.at(-1);
        requireValid(keys.size < 32 && !keys.has(key));
        keys.add(key);
      }
    }
  }
  return JSON.parse(text);
}

export function readPrivate(file) {
  const path = resolve(file);
  requireValid(realpathSync(path) === path && !path.startsWith(ROOT+sep));
  const parent = statSync(dirname(path));
  requireValid(parent.isDirectory() && parent.uid === process.getuid() && !(parent.mode & 0o077));
  const fd = openSync(path,constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    requireValid(stat.isFile() && stat.uid === process.getuid() && !(stat.mode & 0o077) &&
      stat.nlink === 1 && stat.size > 0 && stat.size <= LIMIT);
    const body = Buffer.alloc(stat.size+1);
    requireValid(readSync(fd,body) === stat.size && stat.ctimeMs === fstatSync(fd).ctimeMs);
    return pilotSummary(decode(body.subarray(0,stat.size)));
  } finally { closeSync(fd); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [mode,input,...extra] = process.argv.slice(2);
  try {
    let result;
    if (mode === '--reference' && !input) result = published();
    else if (mode === '--file' && input && !extra.length) result = readPrivate(input);
    else if (mode === '--chb-local' && input && !extra.length) result = await chbReplay(input);
    else throw Error();
    console.log(JSON.stringify(result,null,2));
    if (mode === '--chb-local' && !result.verified) process.exitCode = 1;
  } catch {
    console.error('Pilot measurement unavailable. Check input schema, release pins, privacy and permissions.');
    process.exitCode = 2;
  }
}
