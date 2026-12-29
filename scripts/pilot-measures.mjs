// Aggregate operator records locally. No database, uploads, telemetry or price estimates.
import { FAILURES, SCHEMA, requireValid, count, hex, fields, decode, jobSummary } from '../web/lib/team-metrics.mjs';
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
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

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
  if (Array.isArray(value) || ['cerebro-team-replay-v1','cerebro-pilot-window-v1'].includes(value?.schema))
    return jobSummary(value,{methods:METHODS,equal:isDeepStrictEqual,checkSource,digest:sha});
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
