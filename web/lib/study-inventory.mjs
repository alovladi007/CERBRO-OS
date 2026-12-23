import { calibration } from './graz-b-evidence.mjs';
import { checkCalibration } from './graz-b.mjs';
import { study as movement } from './cross-task-evidence.mjs';
// Only published group counts and the reviewed aggregate audit belong in this module.
import { snapshot } from './input-checks.mjs';
import { report, reportSha256 } from './mouse-model.mjs';
import { holdout } from './mouse-holdout.mjs';
import { evidence as baseline } from './eegmmidb-evidence.mjs';
import { evidence as motor } from './motor-imagery-evidence.mjs';
import { evidence as graz } from './eeg-transfer-evidence.mjs';
import { evidence as cho } from './cho-evidence.mjs';
import { evidence as meditation } from './emn2.mjs';
import { evidence as sleepResults } from './sleep-evidence.mjs';
import { evidence as paired } from './connectome-evidence.mjs';

// Training-only aggregate from eeg_numpy_replay.py, December 20, 2026.
const encoderReplay = {
  "complete": false,
  "expected": 100,
  "maxAbsoluteError": 7.223670328571075e-09,
  "pairedByFold": [
    10,
    10,
    7,
    8,
    10
  ],
  "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
  "schema": "cerbro-numpy-replay-v1",
  "tolerance": 1e-06,
  "trainingSha256": "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf",
  "verified": {
    "post": 45,
    "pre": 46
  }
};
const cpuReplay = {
  "complete": false,
  "expected": 100,
  "maxAbsoluteError": 2.220446049250313e-16,
  "pairedByFold": [
    10,
    10,
    7,
    8,
    10
  ],
  "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
  "schema": "cerbro-validation-replay-v1",
  "tolerance": 1e-12,
  "trainingSha256": "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf",
  "verified": {
    "post": 45,
    "pre": 46
  }
};

const encoderFolds = {
  "complete": false,
  "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
  "rows": [
    {
      "batchesPerEpoch": 34,
      "fold": 1,
      "pairs": 10,
      "post": 10,
      "pre": 10,
      "trainingTrials": 2154,
      "validationLeft": 267,
      "validationRight": 271
    },
    {
      "batchesPerEpoch": 34,
      "fold": 2,
      "pairs": 10,
      "post": 10,
      "pre": 10,
      "trainingTrials": 2152,
      "validationLeft": 275,
      "validationRight": 265
    },
    {
      "batchesPerEpoch": 34,
      "fold": 3,
      "pairs": 7,
      "post": 7,
      "pre": 8,
      "trainingTrials": 2153,
      "validationLeft": 275,
      "validationRight": 264
    },
    {
      "batchesPerEpoch": 34,
      "fold": 4,
      "pairs": 8,
      "post": 8,
      "pre": 8,
      "trainingTrials": 2156,
      "validationLeft": 266,
      "validationRight": 270
    },
    {
      "batchesPerEpoch": 34,
      "fold": 5,
      "pairs": 10,
      "post": 10,
      "pre": 10,
      "trainingTrials": 2153,
      "validationLeft": 270,
      "validationRight": 269
    }
  ],
  "schema": "cerbro-encoder-folds-v1",
  "trainingSha256": "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf"
};
const mouse = [report.development, report.external, holdout];
const totals = key => mouse.reduce((n, study) => n + study[key], 0);
const { phys, bnci, cho: reduced, connect, sleep } = snapshot.studies;

export function inventory() {
  const studies = mouse.map((r, i) => ({
    title: ['DANDI 001544', 'DANDI 000292', 'DANDI 001261'][i],
    kind: 'mouse', route: 'mouse-forecast', doi: i === 2 ? r.doi : '10.48324/dandi.' + r.accession + '/' + r.version,
    counts: { files: r.files, samples: r.samples, sweeps: r.sweeps, windows: r.windows,
      [i === 1 ? 'recording dates' : 'mouse IDs']: i === 2 ? r.subjects : r.groups },
    note: ['Original development study. Sweeps from one mouse stay together.',
      'Recording dates serve as a proxy for animal identity. The five dates may represent fewer independent animals.',
      'Held-out IDs with shared investigators. Fifteen duplicate sweeps were excluded.'][i]
  }));
  studies.push(
    { title:'EMN-2', kind:'human', route:'human-eeg', doi:'10.5683/SP3/EM7LQJ',
      counts:{ recordings:meditation.files, 'screened pairs':meditation.flow.screened, 'included pairs':meditation.flow.included },
      note:'The primary analysis pairs recordings before and after meditation within a participant.' },
    { title:'PhysioNet baseline', kind:'human', route:'physionet', doi:baseline.doi,
      counts:{ recordings:baseline.files, windows:baseline.windows, 'training people':baseline.train, 'test people':baseline.test },
      note:'Resting recordings come from the same source population as the imagery task. Do not sum the people.' },
    { title:'PhysioNet imagery', kind:'human', route:'motor-imagery', doi:motor.doi, check:'phys',
      counts:{ recordings:motor.files, cues:motor.audit.cues, 'training trials':motor.trainTrials, 'test trials':motor.testTrials,
        'training people':motor.train, 'test people':motor.test },
      note:'The transfer models reuse the training group. These recordings appear here once.' },
    { title:'PhysioNet additional motor tasks', kind:'human', route:'cross-task', doi:motor.doi,
      counts:{ recordings:movement.totals.files-movement.baseline.files-motor.files,
        'channel samples':movement.totals.samples-movement.baseline.samples-movement.tasks.unilateral.audits.imagery.samples },
      note:'Only the additional movement and bilateral imagery runs are counted here. The study also reuses unilateral imagery. Baselines contribute to the release inventory only.' },
    { title:'Graz 2b', kind:'human', route:'graz-b',
      counts:{ files:calibration.files, sessions:calibration.sessions, participants:calibration.participants,
        'EEG channel samples':calibration.totals.samples, 'retained trials':calibration.totals.retained },
      note:'Five sessions per participant. Only sessions 4 and 5 are used for testing. This study uses BNCI 004-2014.' },
    { title:'Graz 2a', kind:'human', route:'eeg-transfer', check:'bnci',
      counts:{ recordings:bnci.recordings, participants:graz.external.participants, 'retained trials':graz.external.trials },
      note:'Both recording days belong to the same people. The transfer report also counts the PhysioNet source files.' },
    { title:'Cho 2017', kind:'human', route:'eeg-transfer', check:'cho', doi:cho.doi,
      counts:{ 'reduced files':cho.files, 'channel values':reduced.channelValues, 'candidate trials':cho.audit.original,
        'retained trials':cho.external.trials, participants:cho.external.participants },
      note:'Fourteen retained channels per time point. The audit covers numeric reductions from the original files.' },
    { title:'Sleep Cassette', kind:'human', route:'sleep-validation', check:'sleep', doi:'10.13026/C2X676',
      counts:{ nights:sleep.nights, participants:sleep.participants, 'candidate epochs':sleep.screening.total,
        'retained epochs':sleep.retained, 'feature values':sleep.retained * 36 },
      note:'Each 30-second epoch contributes 12 features per channel across three channels. Nights stay grouped by person.' },
    { title:'Paired EEG and fMRI', kind:'human', route:'connectome', check:'connect', doi:paired.doi,
      counts:{ archives:paired.files, centers:Object.keys(paired.sites).length,
        'full sessions':paired.studies['desikan-full'].sessions, participants:paired.participants },
      note:'The two atlases and the shorter recordings reuse participants. Each outer test fold holds out a center.' }
  );
  return { schema:'cerbro-study-inventory-v1', studies, audit:snapshot, encoderReplay, cpuReplay, encoderFolds,
    mouseTotals:{ samples:totals('samples'), windows:totals('windows'), sweeps:totals('sweeps') },
    limitations:'Overlapping windows, channel values and epochs are repeated measurements. Cohorts and analyses can overlap.' };
}

// Exact structural equality, independent of JSON key order. Never copy imported values into the DOM.
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function equal(a, b) {
  if (a === b) return true;
  return object(a) && object(b) && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

export function compareAudit(local) {
  const expected = snapshot.studies;
  if (!object(local) || local.schema !== snapshot.schema || typeof local.complete !== 'boolean' ||
      !object(local.studies) || Object.keys(local).length !== 3 || !Object.keys(local.studies).length ||
      Object.keys(local.studies).some(k => !Object.hasOwn(expected, k) || !object(local.studies[k]))) {
    throw new Error('Unrecognized audit format');
  }
  const entries = Object.values(local.studies);
  if (local.complete !== entries.every(r => r.status === 'verified')) throw new Error('Inconsistent audit status');
  const results = {};
  for (const [k, ref] of Object.entries(expected)) {
    const r = local.studies[k];
    if (!r) results[k] = 'Omitted';
    else if (r.status === 'failed') results[k] = 'Failed';
    else if (k === 'connect' && r.status === 'partial' && r.complete === false &&
        Number.isInteger(r.archives) && r.archives >= 0 && r.archives < ref.expected &&
        r.expected === ref.expected && r.manifestSha256 === ref.manifestSha256) results[k] = 'Partial';
    else if (k === 'phys' && Number.isInteger(r.restored) && r.restored >= 0 && r.restored <= ref.recordings &&
        equal(ref, { ...r, restored:ref.restored })) results[k] = 'Match';
    else results[k] = equal(ref, r) ? 'Match' : 'Different';
  }
  return results;
}

export function checkInventory() {
  const sum = x => Object.values(x).reduce((n, v) => n+v, 0);
  const screen = sleep.screening;
  try { checkCalibration(calibration); } catch { return false; }
  return movement.totals.files===1526 && movement.baseline.files===baseline.files &&
    movement.tasks.unilateral.audits.imagery.bytes===motor.audit.bytes && movement.indexSha256===motor.indexSha256 &&
    movement.tasks.unilateral.original.trials===motor.testTrials && checkEncoderFolds(encoderFolds, encoderReplay, cpuReplay) && snapshot.complete && Object.values(snapshot.studies).every(v => v.status === 'verified') &&
    holdout.modelSha256 === reportSha256 && phys.recordings === motor.files &&
    phys.indexSha256 === motor.indexSha256 && phys.verifiedBytes === motor.audit.bytes &&
    motor.files + bnci.recordings === graz.files && graz.sourceTraining.people === motor.train &&
    graz.sourceTraining.trials === motor.trainTrials && graz.sourceTest.trials === motor.testTrials &&
    graz.sourceTest.participants === motor.test && graz.audit.hand - graz.audit.marked === graz.external.trials &&
    reduced.reducedFiles === cho.files && reduced.beforeScreening === cho.audit.original &&
    cho.audit.original-cho.audit.voltage-cho.audit.muscle+cho.audit.both-cho.audit.amplitude-cho.audit.excludedTrials === cho.external.trials &&
    connect.archives === paired.files && connect.expected === paired.files && sum(paired.sites) === paired.participants &&
    sleepResults.featuresSha256 === sleep.featuresSha256 && sleepResults.indexSha256 === sleep.indexSha256 &&
    sleepResults.full.epochs === sleep.retained && sleepResults.nights === sleep.nights &&
    sleepResults.participants === sleep.participants && equal(sleep.screening,sleepResults.audit) &&
    sleepResults.stages.every((k,i) => sleep.stages[k] === sleepResults.full.models.eeg.support[i]) &&
    sum(sleep.stages) === sleep.retained && screen.total-screen.movement-screen.unknown-screen.amplitude === sleep.retained;
}

// A user-supplied training report is descriptive only. Scoring repeats the checks locally in Python.
function fitSummary(r) {
  const fail = () => { throw new Error('Invalid fit counts'); };
  const count = x => Number.isInteger(x) && x >= 0 && x <= 50;
  if (!object(r) || r.protocol !== '58a79213e8192b7b19ccac95bfa0114fdd422f4c' ||
      r.expected !== 100 || !object(r.verified) || Object.keys(r.verified).length !== 2 ||
      !Array.isArray(r.pairedByFold) || r.pairedByFold.length !== 5 ||
      !r.pairedByFold.every(x => count(x) && x <= 10)) fail();
  const { pre, post } = r.verified;
  if (!count(pre) || !count(post)) fail();
  const total = pre + post, pairs = r.pairedByFold.reduce((a,b) => a+b, 0);
  if (pairs > Math.min(pre,post) || total - pairs > 50 || r.complete !== (total === 100)) fail();
  return { total, pre, post, pairs, remaining:100-total, folds:[...r.pairedByFold] };
}

export function replaySummary(r) {
  const fits = fitSummary(r);
  const limits = { 'cerbro-numpy-replay-v1':1e-6, 'cerbro-validation-replay-v1':1e-12 };
  if (Object.keys(r).length !== 9 || typeof r.schema !== 'string' ||
      !Object.hasOwn(limits, r.schema) || r.tolerance !== limits[r.schema] ||
      r.trainingSha256 !== '0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf' ||
      (fits.total === 0 ? r.maxAbsoluteError !== null :
        !Number.isFinite(r.maxAbsoluteError) || r.maxAbsoluteError < 0 || r.maxAbsoluteError > r.tolerance))
    throw new Error('Invalid training replay');
  return { ...fits, engine:r.schema === 'cerbro-numpy-replay-v1' ? 'NumPy' : 'PyTorch',
    error:fits.total ? r.maxAbsoluteError.toExponential(2) : 'No fits' };
}

export function recoverySummary(r) {
  if (!object(r) || r.schema !== 'cerbro-recovery-v1' || Object.keys(r).length !== 6 ||
      !object(r.completed) || r.completed.schema !== 'cerbro-fit-audit-v1' ||
      Object.keys(r.completed).length !== 6) throw new Error('Invalid recovery report');
  const fits = fitSummary(r.completed);
  const { partialFits, absentFits, savedEpochs, remainingEpochs } = r;
  if (![partialFits, absentFits, savedEpochs, remainingEpochs].every(n => Number.isSafeInteger(n) && n >= 0) ||
      partialFits + absentFits !== fits.remaining || savedEpochs < partialFits ||
      savedEpochs > 40*partialFits || remainingEpochs !== 40*fits.remaining - savedEpochs)
    throw new Error('Inconsistent epoch counts');
  return { ...fits, partialFits, absentFits, savedEpochs, remainingEpochs };
}

// The paired and single-window counts must describe the very same two replays.
export function checkEncoderFolds(report, numpy, cpu) {
  try {
    const { rows } = report;
    const a = replaySummary(numpy), b = replaySummary(cpu);
    const sum = key => rows.reduce((n,r) => n+r[key], 0);
    return report.schema === 'cerbro-encoder-folds-v1' && report.trainingSha256 === numpy.trainingSha256 &&
      report.protocol === numpy.protocol && report.complete === numpy.complete &&
      a.engine === 'NumPy' && b.engine === 'PyTorch' && rows.length === 5 &&
      rows.every((r,i) => Object.values(r).every(Number.isSafeInteger) &&
        r.fold === i+1 && r.pairs === a.folds[i] && r.pairs === b.folds[i] &&
        r.pre >= r.pairs && r.post >= r.pairs && r.pre+r.post-r.pairs <= 10 &&
        r.validationLeft > 0 && r.validationRight > 0 &&
        r.trainingTrials+r.validationLeft+r.validationRight === motor.trainTrials &&
        r.batchesPerEpoch === 34 && Math.ceil(r.trainingTrials/64) === r.batchesPerEpoch) &&
      sum('pre') === a.pre && a.pre === b.pre && sum('post') === a.post && a.post === b.post &&
      sum('validationLeft') === 1353 && sum('validationRight') === 1339;
  } catch {
    return false;
  }
}
