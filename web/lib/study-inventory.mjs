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
import { evidence as signal } from './eeg-reliability-evidence.mjs';
import { validateReliability } from './eeg-reliability.mjs';
import { CHB_ANNOTATIONS as chb } from './event-review.mjs';
import { PEDIATRIC_INDEX as ages } from './pediatric-review.mjs';
import { LONGITUDINAL_EVIDENCE as voice } from './longitudinal-review-evidence.mjs';
import { repeatReport } from './session-repeatability.mjs';
import { STATE_REPLAY as state, makeStateReview } from './state-replay.mjs';
import { reviewBudget } from './sleep-review-budget-evidence.mjs';
import { reconcileReviewBudget } from './sleep-review-budget.mjs';
import { transitions } from './sleep-transitions-evidence.mjs';
import { reconcileTransitions } from './sleep-transitions.mjs';
import { telemetry } from './sleep-telemetry-evidence.mjs';
import { reconcileResidual } from './masked-residual.mjs';
import { evidence as masked } from './masked-eeg-evidence.mjs';
import { evidence as archive } from './dreyer-inventory-evidence.mjs';
import { evidence as cues } from './dreyer-cues-evidence.mjs';
import { evidence as directions } from './dreyer-transfer-evidence.mjs';
import { evidence as maps } from './atlas-alignment-evidence.mjs';
import { inventory as brainvision } from './brainvision-inventory.mjs';
import { chbSignalSummary } from './chb-signal-evidence.mjs';
import { CONNECTOME_CONTRASTS as contrasts } from './connectome-contrasts-evidence.mjs';
import { verifyContrasts } from './connectome-contrasts.mjs';
import { neonatalAgreement as neonatal } from './neonatal-agreement-evidence.mjs';
import { reconcileNeonatalAgreement } from './neonatal-agreement.mjs';
import { reconcileAneurysm } from './aneurysm-review.mjs';
import { indexReportText, extensionReportText } from './aneurysm-review-evidence.mjs';
import { ivygapAgreement as ivy } from './ivygap-agreement-evidence.mjs';
import { reconcileIvygapAgreement } from './ivygap-agreement.mjs';
import { dallasReportText } from './dallas-forecast-evidence.mjs';
import { reconcileDallas } from './dallas-forecast.mjs';
import { camriValidationText } from './camri-validation-evidence.mjs';
import { reviewedCoverage, countInputs } from './signal-coverage.mjs';
import { corkContinuity as cork } from './cork-continuity-evidence.mjs';
import { reconcileCorkContinuity } from './cork-continuity.mjs';
import { LABS } from './research-labs.mjs';

const mraIndex=JSON.parse(indexReportText);
const mraGap=JSON.parse(extensionReportText);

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

const format = n => n.toLocaleString('en-US');
const percent = n => (100*n).toFixed(2)+'%';
const doiUrl = doi => 'https://doi.org/'+doi;
const eegSource = { version:'1.0.0', cohort:'EEGMMIDB', license:'ODC-By 1.0', credit:'Schalk · PhysioNet', doi:baseline.doi };
const sleepSource = { version:'1.0.0', license:sleepResults.license, credit:'Kemp · PhysioNet', doi:telemetry.doi };
const bnciSource = { license:'CC BY-ND 4.0', url:calibration.source };

export function inventory() {
  const waveform=chbSignalSummary(),inputCounts=countInputs();
  const camri = JSON.parse(camriValidationText);
  const dallas = JSON.parse(dallasReportText);
  const studies = mouse.map((r, i) => ({
    title: ['DANDI 001544', 'DANDI 000292', 'DANDI 001261'][i],
    id:'dandi-'+['001544','000292','001261'][i], license:'CC0 1.0', credit:'DANDI',
    kind: 'mouse', route: 'mouse-forecast', doi: i === 2 ? r.doi : '10.48324/dandi.' + r.accession + '/' + r.version,
    counts: { files: r.files, samples: r.samples, sweeps: r.sweeps, windows: r.windows,
      [i === 1 ? 'recording dates' : 'mouse IDs']: i === 2 ? r.subjects : r.groups },
    note: ['Original development study. Sweeps from one mouse stay together.',
      'Recording dates serve as a proxy for animal identity. The five dates may represent fewer independent animals.',
      'Held-out IDs with shared investigators. Fifteen duplicate sweeps were excluded.'][i]
  }));
  studies.push(
    { id:'emn2', license:meditation.license, credit:'Frewen et al. · Borealis V2', title:'EMN-2', kind:'human', route:'human-eeg', doi:'10.5683/SP3/EM7LQJ',
      counts:{ recordings:meditation.files, 'screened pairs':meditation.flow.screened, 'included pairs':meditation.flow.included },
      note:'The primary analysis pairs recordings before and after meditation within a participant.' },
    { ...eegSource, id:'baseline', title:'PhysioNet baseline', kind:'human', route:'physionet',
      counts:{ recordings:baseline.files, windows:baseline.windows, 'training people':baseline.train, 'test people':baseline.test },
      note:'The amended screen retained 55 of the same 109 people who supplied the motor recordings. Preprocessing was exploratory.' },
    { ...eegSource, id:'imagery', title:'PhysioNet imagery', kind:'human', route:'motor-imagery', check:'phys',
      counts:{ recordings:motor.files, cues:motor.audit.cues, 'training trials':motor.trainTrials, 'test trials':motor.testTrials,
        'training people':motor.train, 'test people':motor.test },
      note:'The transfer models reuse the training group. These recordings appear here once.' },
    { ...eegSource, id:'movement', title:'PhysioNet additional motor tasks', kind:'human', route:'cross-task',
      counts:{ recordings:movement.totals.files-movement.baseline.files-motor.files,
        'channel samples':movement.totals.samples-movement.baseline.samples-movement.tasks.unilateral.audits.imagery.samples },
      note:'Only the additional movement and bilateral imagery runs are counted here. The study also reuses unilateral imagery. Baselines contribute to the release inventory only.' },
    { ...bnciSource, id:'graz-b', credit:'Leeb et al. · BNCI 004-2014', title:'Graz 2b', kind:'human', route:'graz-b',
      counts:{ files:calibration.files, sessions:calibration.sessions, participants:calibration.participants,
        'EEG channel samples':calibration.totals.samples, 'retained trials':calibration.totals.retained },
      note:'Five sessions per participant. Only sessions 4 and 5 are used for testing. This study uses BNCI 004-2014.' },
    { ...bnciSource, id:'graz-a', credit:'Brunner et al. · BNCI 001-2014', title:'Graz 2a', kind:'human', route:'eeg-transfer', check:'bnci',
      counts:{ recordings:bnci.recordings, participants:graz.external.participants, 'retained trials':graz.external.trials },
      note:'Both recording days belong to the same people. The transfer report also counts the PhysioNet source files.' },
    { id:'cho', license:'CC0 (GigaDB default)', terms:'https://gigadb.org/term', credit:'Cho et al. · GigaDB', title:'Cho 2017', kind:'human', route:'eeg-transfer', check:'cho', doi:cho.doi,
      counts:{ 'reduced files':cho.files, 'channel values':reduced.channelValues, 'candidate trials':cho.audit.original,
        'retained trials':cho.external.trials, participants:cho.external.participants },
      note:'Fourteen retained channels per time point. The audit covers numeric reductions from the original files.' },
    { ...sleepSource, id:'cassette', title:'Sleep Cassette', kind:'human', route:'sleep-validation', check:'sleep',
      counts:{ nights:sleep.nights, participants:sleep.participants, 'candidate epochs':sleep.screening.total,
        'retained epochs':sleep.retained, 'feature values':sleep.retained * 36 },
      note:'Each 30-second epoch contributes 12 features per channel across three channels. Nights stay grouped by person.' },
    { id:'paired', license:paired.license, credit:'Wirsich et al. · Zenodo v1', title:'Paired EEG and fMRI', kind:'human', route:'connectome', check:'connect', doi:paired.doi,
      counts:{ archives:paired.files, centers:Object.keys(paired.sites).length,
        'full sessions':paired.studies['desikan-full'].sessions, participants:paired.participants },
      note:'The two atlases and the shorter recordings reuse participants. Each outer test fold holds out a center.' },
    { ...sleepSource, id:'telemetry', title:'Sleep Telemetry', kind:'human', route:'sleep-validation',
      counts:{ nights:telemetry.nights, participants:telemetry.people, 'candidate epochs':telemetry.audit.epochs,
        'retained epochs':telemetry.scopes.full.paired.windows },
      note:'External test for models trained on Sleep Cassette. Each person supplies two nights. Any adjacent-stage analysis uses the same nights.' },
    { id:'dreyer', title:'Dreyer cue schedules', kind:'human', route:'foundation-validation', metadata:true,
      doi:cues.doi, credit:'Dreyer et al. · NEMAR', license:cues.license,
      archiveUrl:doiUrl(archive.doi),
      counts:{ 'candidate IDs':cues.identifiers, 'retained runs':cues.scopes.all.runs, 'retained cues':cues.scopes.all.events },
      note:'Run and cue position alone gave '+percent(cues.scopes.all.rules.position.balanced)+
        ' balanced accuracy. The NEMAR conversion and original Zenodo directory overlap. This comparison used no EEG features.' },
    // The source identity is frozen in existing study plans. The larger union
    // is reported separately in inputCounts, never substituted for this benchmark.
    { id:'chb', version:'1.0.0', title:'CHB-MIT scalp EEG', kind:'human', route:'event-review',
      doi:chb.doi, credit:'Guttag · PhysioNet', license:'ODC-By 1.0',
      counts:{ 'listed recordings':chb.listedRecordings, 'with summaries':chb.summarizedRecordings,
        'with clocks':chb.timedRecordings, 'annotated intervals':chb.events,
        'waveform files checked':waveform.files, 'selected channel samples':waveform.samples },
      note:format(chb.unsummarized)+' files lack summaries and '+format(chb.untimed)+
        ' summaries lack clocks. Only the enriched 44-file subset was analyzed as waveforms. The other counts describe annotations.' },
    { id:'voice', title:'Longitudinal voice features', kind:'human', route:'longitudinal-review',
      doi:voice.source.doi.replace('https://doi.org/',''), credit:voice.source.credit, license:voice.source.license,
      counts:{ 'source rows':voice.coverage.sourceRows, 'retained rows':voice.coverage.retainedRows,
        'person-days':voice.coverage.personDays, 'visit summaries':voice.coverage.visits,
        'development people':voice.report.developmentPeople, 'test people':voice.report.evaluationPeople },
      note:'Parkinsons Telemonitoring included '+(voice.report.developmentPeople+voice.report.evaluationPeople)+
        ' people. Mean absolute error for the HNR voice feature was '+
        voice.report.outcomes.value.forecast.persistenceMae.toFixed(3)+' using the last value and '+
        voice.report.outcomes.value.forecast.pooledMae.toFixed(3)+
        ' using a group slope. The difference interval included zero. This study did not measure disease progression.' },
    { id:'water-phantom', title:'Water phantom MRI', kind:'phantom', route:'epi-phantom', version:'1.0.1',
      license:'PDDL 1.0', credit:'Hsu et al. · OpenNeuro ds000172', terms:'https://opendatacommons.org/licenses/pddl/1-0/',
      url:'https://openneuro.org/datasets/ds000172/versions/1.0.1',
      counts:{'scanner acquisitions':1, volumes:150,'slices per volume':24, sectors:8},
      note:'This scan measures a physical water phantom. Reversing slice order gave a lower DVARS but perturbed sector correlations more. The direction field is missing and physical motion is unknown.' },
    { id:'brainvision', title:'BrainVision metadata', kind:'human', route:'brainvision', metadata:true,
      doi:'10.18112/openneuro.'+brainvision.accession+'.v'+brainvision.version,
      credit:'Wang et al. · OpenNeuro', license:'CC0 1.0',
      counts:{participants:brainvision.people, 'sessions per person':brainvision.sessions.length,
        'tasks per session':brainvision.tasks.length,'recording sets':brainvision.recordings,
        'channel count flags':brainvision.countMismatch},
      note:'Only descriptions, channel tables and file pointers were inspected. Task order can reveal labels. No EEG performance estimate.' },
    { id:'neonatal', title:'Neonatal EEG observer labels', kind:'human', route:'neonatal-agreement', metadata:true,
      doi:neonatal.doi, credit:'Stevenson, Tapani, Lauronen and Vanhatalo · Zenodo', version:neonatal.version,
      license:neonatal.license, terms:'https://creativecommons.org/licenses/by/4.0/',
      counts:{recordings:neonatal.coverage.recordings, observers:neonatal.coverage.observers,
        'labeled seconds':neonatal.coverage.seconds, ratings:neonatal.coverage.ratings},
      note:'Three independent observers marked the same seconds. The derived pair comparisons overlap. No reference standard was assigned and no EEG signals were analyzed.' },
    { id:'aneurysm', title:'Lausanne aneurysm masks', kind:'human', route:'aneurysm-review',
      doi:'10.18112/openneuro.ds003949.v1.0.1', credit:'Di Noto et al. · OpenNeuro ds003949', version:mraIndex.release,
      license:'CC0 1.0', terms:'https://creativecommons.org/publicdomain/zero/1.0/',
      counts:{'identifiers with masks':mraIndex.inventory.maskIdentifiers, 'annotated sessions':mraIndex.inventory.maskSessions,
        masks:mraIndex.inventory.masks, 'mask bytes':mraIndex.inventory.maskBytes,
        'identifiers with repeat metric files':mraIndex.inventory.repeatIdentifiers},
      note:'The initial header check withheld all masks. After a separate review of extension framing, 150 masks across 118 complete identifiers supported simulated shifts. The original masks were reused. Repeat registration summaries do not measure lesion boundaries.' },
    { id:'ivygap', title:'IvyGAP paired tumor measurements', kind:'human', route:'ivygap-agreement',
      doi:ivy.doi, credit:'Pati et al. · TCIA IvyGAP-Radiomics', version:ivy.version,
      license:ivy.license, terms:'https://creativecommons.org/licenses/by/3.0/',
      counts:{'people in collection':ivy.coverage.people,'paired segmentations':ivy.coverage.paired,
        'people in comparison table':ivy.coverage.table,'evaluated enhancing tumors':ivy.regions.ET.counts.validated},
      note:'Reanalysis of published segmentation metrics. Two workflow outputs were compared for each person. No raw MRI was processed. All 29 whole-tumor rows failed a consistency check and those results remain withheld.' },
    { id:'dallas', title:'Dallas Lifespan Brain Study', kind:'human', route:'dallas-forecast',
      doi:dallas.source.original.doi, archiveUrl:doiUrl(dallas.source.correction.doi),
      credit:'Park et al. · OpenNeuro ds004856', version:'1.3.0 with 1.2.0 recall',
      license:'CC0 1.0', terms:'https://creativecommons.org/publicdomain/zero/1.0/',
      counts:{'people on roster':dallas.allocation.roster,'eligible development':dallas.allocation.development.eligible,
        'eligible evaluation':dallas.allocation.evaluation.eligible,'later recall':dallas.outcomes.C.observed,
        'later MRI':dallas.outcomes.H.observed},
      note:'One site with overlapping follow-up groups. The original episodic memory workbook repeated working memory. The amended analysis used the earlier recall workbook and retained the failed check. Missing visits limit the forecasts.' },
    { id:'camri', title:'CAMRI Mouse Brain MRI', kind:'mouse', route:'camri-validation',
      doi:'10.18112/openneuro.ds002868.v1.0.1', version:camri.source.tag,
      credit:'Hsu et al. · OpenNeuro ds002868', license:'CC0 1.0',
      terms:'https://creativecommons.org/publicdomain/zero/1.0/',
      counts:{'subject codes':camri.coverage.subjectCodes,'session labels':camri.coverage.sessionLabels,
        'MRI files':camri.coverage.images,'files checked':camri.coverage.files,'source bytes':camri.coverage.bytes},
      note:'File checks only. Both runs found 644 warnings with a newer BIDS schema. The damaged header control failed as expected. Processing remains on hold. These images are excluded from voltage totals.' },
    { id:'cork', title:'Cork neonatal EEG continuity', kind:'human', route:'cork-continuity',
      doi:cork.doi, version:cork.version, credit:'O’Toole et al. · Zenodo', license:cork.license,
      terms:'https://creativecommons.org/licenses/by/4.0/',
      counts:{'infants':cork.coverage.all.people,'EEG hours':cork.coverage.all.hours,
        'input measurements':cork.coverage.inputMeasurements,'usable minutes':cork.coverage.all.minutes,
        'primary contributors':cork.primary.support.either,'in both groups':cork.primary.support.both},
      note:'Hourly consensus grades from a single center. Repeated hours stay with their infant. Quiet seconds are ranked within each usable minute. No second-by-second suppression labels are available.' }
  );
  for (const row of studies) {
    row.cohort ??= row.title;
    row.url ??= doiUrl(row.doi);
  }
  return { schema:'cerbro-study-inventory-v1', studies, analyses:followups(), workflows:workflows(),
    waveformCoverage:reviewedCoverage(), inputCounts, audit:snapshot, encoderReplay, cpuReplay, encoderFolds,
    mouseTotals:{ samples:totals('samples'), windows:totals('windows'), sweeps:totals('sweeps') },
    limitations:'Overlapping windows, channel values and epochs are repeated measurements. Cohorts and analyses overlap. Follow-up scopes reuse source rows. No cross-study total of unique people is available.' };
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
  try { countInputs(); checkCalibration(calibration); reconcileNeonatalAgreement(); reconcileAneurysm(mraIndex,mraGap); reconcileIvygapAgreement(); reconcileDallas(JSON.parse(dallasReportText)); reconcileCorkContinuity(); } catch { return false; }
  return checkLinkedStudies() && movement.totals.files===1526 && movement.baseline.files===baseline.files &&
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

// These denominators describe analyses of earlier source rows, never additional observations.
// Derive each result from the published aggregate. No model, parser or worker runs on import.
function followups() {
  const learned=reconcileResidual();
  const event=chbSignalSummary();
  verifyContrasts();
  const pairs=contrasts.coverage.totals, contrast=contrasts.results.desikan.adjusted.pooled;
  reconcileReviewBudget(reviewBudget);
  const {totals:joint}=reconcileTransitions();
  const {r04,r12} = signal.replay;
  const {repeated,results} = repeatReport();
  const primary = state.results.desikan;
  const gain = mode => primary[mode].forward.vs.history.gain;
  const {AtoB,BtoA} = directions.directions;
  const sumAges = field => ages.bands.reduce((n,b)=>n+b[field],0);
  const {models,paired:comparison} = telemetry.scopes.full;
  const net = (a,b) => a.confusion.reduce((n,row,i)=>n+row[i]-b.confusion[i][i],0);
  const trials = [graz.sourceTest,graz.external,cho.external];
  const differences = trials.map(t=>format(net(t.models.spatial,t.models.post)));
  const full = signal.scope === 'all';
  return [
    { id:'routing', title:'EEG reliability and routing', route:'signal-audit',
      sources:full ? ['baseline','imagery','movement'] : ['imagery'],
      scope:full ? 'All EEGMMIDB runs' : 'Unilateral imagery runs',
      counts:{people:signal.totals.participants, files:signal.crossCheck.files, 'EEG samples':signal.crossCheck.samples},
      finding:'Two readers agreed on every calibrated sample. The detector found '+r04.swapsDetected+' of '+r04.recordings+
        ' injected swaps on run 04 and '+r12.swapsDetected+' of '+r12.recordings+' on run 12.',
      limit:'Both runs reuse the same people. Faults are simulated with a synchronized reference. This replay cannot establish hardware reliability.' },
    { id:'donor-calibration', title:'Do donor signals help after one calibration run?', route:'imagery-calibration',
      sources:['imagery'], scope:'Development participants and later runs',
      counts:{donors:20,targets:40,'later cues':600,'people improved':21,'people worse':11,'ties':8},
      finding:'Averaging scores raised mean balanced accuracy by 4.78 percentage points against one personal run. The blend scored 0.40 points below the donor model alone.',
      limit:'These later recordings come from the same study. The comparison with donors alone was inconclusive. No direct gaze measurement was available.' },
    { id:'native-routing', title:'Does the new rule recover more swaps?', route:'routing-native',
      sources:['imagery','movement'], scope:'Different runs from the same 109 people',
      counts:{people:109, recordings:327, 'constructed windows':1526, 'decisions checked':30520},
      finding:'The relative rule recovered 106 swaps compared with 56 for the absolute rule in imagery and 55 in movement. Higher noise reduced complete recoveries.',
      limit:'An initial clock mismatch stopped the first study. The amendment used a separate movement control. These are software perturbations.' },
    { id:'sampling-bias', title:'How selection changes event frequency', route:'chb-enrichment', sources:['chb'],
      scope:'Summary clocks from the held-out people',
      counts:{people:15, 'selected files':30,'eligible files':473,'eligible events':128},
      finding:'The selected 30 files contained 1.789 times the events per hour of the eligible recordings.',
      limit:'This describes the sampling scheme. Counts from written summaries cannot estimate detector performance.' },
    { id:'event-detector', title:'CHB-MIT signal benchmark', route:'event-review', sources:['chb'], scope:'Enriched waveform subset',
      counts:{files:event.files,'held-out people':event.people,'held-out events':event.events},
      finding:'Matched '+event.matched+' of '+event.events+' events. Missed '+event.missed+'. Of '+event.alarms+' alarms, '+event.falseAlarms+' were false.',
      limit:'Retrospective engineering baseline with selected event and background files. No clinical use or forecasting.' },
    { id:'center-contrasts', title:'Between-person differences at unseen centers', route:'connectome-contrasts', sources:['paired'],
      scope:'Four held-out centers, one at a time',
      counts:{people:pairs.people,sessions:pairs.sessions,'dependent pairs':pairs.personPairs},
      finding:'The Desikan model changed error by '+(-100*contrast.gain).toFixed(6)+'% relative to predicting no difference. Its interval included zero.',
      limit:'The same people contribute to multiple pairs. Neither the four centers nor the two atlases represent independent replications.' },
    { id:'age', title:'Pediatric age coverage', route:'pediatric-review', sources:['chb'], scope:'Metadata subset',
      counts:{'people under 18 at entry':sumAges('people'),'listed files':sumAges('listed'),'files with clocks':sumAges('withClocks')},
      finding:ages.bands.map(b=>b.people+' people aged '+b.band).join(' · ')+'. A returning person counts once.',
      limit:'Ages come from the public roster. Adults and unknown ages are excluded. File clocks give no evidence of usable signal or family relationships.' },
    { id:'repeatability', title:'Within-person repeatability', route:'connectome', sources:['paired'], scope:'One center · two atlases',
      counts:{people:repeated.people, sessions:repeated.sessions, 'within-person pairs':repeated.withinPairs},
      finding:'On Desikan, mean squared error was '+percent(results[0].fmri.contrast)+' lower for fMRI and '+
        percent(results[0].eegImaginaryCoherency.contrast)+' lower for EEG within a person than between people.',
      limit:'Both atlases describe the same sessions. Only one center supplied repeat scans. These comparisons do not test prediction across modalities.' },
    { id:'forecast', title:'Withheld-session forecasts', route:'state-replay', sources:['paired'], scope:'Same repeat-session subset',
      counts:{people:state.people, 'calibration scans':state.calibrationSessions, 'withheld scans':state.withheldSessions},
      finding:'Adding peer information to personal history reduced Desikan fMRI mean squared error by '+percent(gain('fmri'))+
        '. The EEG estimate was '+percent(gain('eeg'))+' with an interval spanning zero.',
      limit:'One session per person was withheld. Release order is unverified as chronology. This retrospective test cannot establish prospective accuracy.' },
    { id:'maps', title:'Group map alignment', route:'atlas-alignment', sources:['paired'], scope:'Shared group maps',
      counts:{people:paired.participants, 'Desikan edges':paired.studies['desikan-full'].edges,
        'Destrieux edges':paired.studies['destrieux-full'].edges},
      finding:'Adjusted alpha EEG and fMRI correlations were '+maps.studies.desikan.observed.adjusted.toFixed(4)+
        ' on Desikan and '+maps.studies.destrieux.observed.adjusted.toFixed(4)+' on Destrieux.',
      limit:'Edges share regions. Correlation between group averages cannot establish individual prediction.' },
    { id:'masked', title:'Missing electrode reconstruction', route:'foundation-validation', sources:['imagery'], scope:'Training cohort only',
      counts:{people:masked.people, trials:masked.trials, folds:masked.folds},
      finding:'Using other sensors reduced post-cue mean squared error by '+percent(masked.windows.post.sensors.reduction)+
        ' against the training mean for the hidden sensor statistic.',
      limit:'This predicts log standard deviation in half-second windows. It gives no cue classification or pretrained model accuracy.' },
    { id:'masked-residual', title:'Neural correction of missing electrodes', route:'masked-residual', sources:['imagery'], scope:'Same 60 development participants',
      counts:{people:learned.people,trials:learned.trials,'verified fits':learned.fits},
      finding:'Bipolar error fell '+percent(learned.results.post.bipolar.reduction)+' after the cue. The interval includes zero. Error rose on the original montage.',
      limit:'These fits reuse the training cohort. This tests log amplitude recovery. It cannot establish performance on a new device.' },
    { id:'cue-mix', title:'Hand-cue sensitivity', route:'cue-sensitivity', sources:['imagery','graz-a','cho'], scope:'Existing test trials',
      counts:{'EEGMMIDB trials':trials[0].trials,'Graz trials':trials[1].trials,'Cho trials':trials[2].trials},
      finding:'The spatial model made '+differences[0]+', '+differences[1]+' and '+differences[2]+
        ' more correct decisions than the local model in EEGMMIDB, Graz and Cho respectively.',
      limit:'These are pooled changes on matched trials. Changing the share of right-hand cues can change the comparison.' },
    { id:'schedule-transfer', title:'Transfer of cue schedules', route:'foundation-validation', sources:['dreyer'], scope:'Two directions · cues only',
      counts:{'A to B cues':AtoB.events,'B to A cues':BtoA.events},
      finding:'Position alone achieved '+percent(AtoB.rules.position.balanced)+' balanced accuracy from A to B and '+
        percent(BtoA.rules.position.balanced)+' from B to A.',
      limit:'The same candidate IDs switch between training and testing. The rules predict instructions without reading EEG.' },
    { id:'stages', title:'Sleep-stage sensitivity', route:'sleep-sensitivity', sources:['cassette'], scope:'Existing held-out ratings',
      counts:{people:sleep.participants, nights:sleep.nights, epochs:sleep.retained},
      finding:'Adding the eye channel yielded '+format(net(sleepResults.full.models.combined,sleepResults.full.models.eeg))+
        ' more correct ratings on the same epochs.',
      limit:'The score depends on stage proportions. Reweighting these existing predictions cannot validate performance under new recording conditions.' },
    { id:'sleep-transfer', title:'Sleep Telemetry transfer', route:'sleep-review', sources:['cassette','telemetry'], scope:'Telemetry test nights only',
      counts:{people:comparison.people, nights:telemetry.nights, epochs:comparison.windows},
      finding:'Models trained on Sleep Cassette scored '+percent(models.eeg.macroF1)+' macro F1 with EEG and '+
        percent(models.combined.macroF1)+' with EEG plus the eye channel.',
      limit:'Two nights per person. Technician ratings supply the reference. Any adjacent-stage comparison reuses these test nights.' },
    { id:'review-budget', title:'Selecting sleep epochs for review', route:'sleep-review-budget',
      sources:['cassette','telemetry'], scope:'Fixed review allocation within each rated night',
      counts:{people:reviewBudget.people,nights:reviewBudget.nights, 'eligible epochs':reviewBudget.epochs,
        'selected epochs':reviewBudget.total.margin.selected, 'reference disagreements':reviewBudget.total.errors},
      finding:'The small-margin rule covered '+percent(reviewBudget.means.margin.coverage)+
        ' of disagreements per person, compared with '+percent(reviewBudget.means.uniform.coverage)+' expected for a uniform sample.',
      limit:'The ranking applies to retained epochs. No reviewer time, decision quality or new cohort was measured.' },
    { id:'matched-stages', title:'Errors within the same stage and night', route:'sleep-stage-mix',
      sources:['cassette','telemetry'], scope:'Combined model on the same Telemetry recordings',
      counts:{people:22,nights:44, 'stage changes':4364, 'matched changes':4361, 'also matched on quarter':4242},
      finding:'The excess error at rated changes fell from 21.65 to 13.15 percentage points after matching stage and night.',
      limit:'The matched analysis omits three changes without a comparator. This describes the same nights and cannot identify why errors occurred.' },
    { id:'transitions', title:'Stage changes and model disagreement', route:'sleep-transitions', sources:['cassette','telemetry'], scope:'Previously scored Telemetry nights',
      counts:{people:transitions.people, 'stage changes':joint.change.epochs,'stable epochs':joint.stable.epochs,'unpaired epochs':joint.unpaired.epochs},
      finding:'Adding EOG changed mean participant accuracy by '+(100*transitions.effects.change.value).toFixed(2)+
        ' percentage points at changes and +'+(100*transitions.effects.stable.value).toFixed(2)+' points in stable periods.',
      limit:'Technician labels define the groups. The calculation cannot anticipate a transition. Both nights stay together in each bootstrap draw.' }
  ];
}

function workflows() {
  const local = [
    ['continuity-review','Signal continuity','Compare low-amplitude windows with independent annotations across sites.'],
    ['vascular-review','Neurovascular outcomes','Check aligned lesion masks, scanner groups and time-separated prediction errors.'],
    ['oncology-review','Neuro-oncology outcomes','Review local segmentation, molecular data, follow-up and censoring.'],
    ['event-review','Event matching','Score supplied alarms against independent intervals, including monitored time without events.'],
    ['pediatric-review','Family-grouped coverage','Review planned and usable recording time with family links missing from the public index.'],
    ['longitudinal-review','Aligned visits','Compare local imaging and cognitive measures at common visits. The public voice study has neither measure.'],
    ['signal-audit','Local channel routing','Check your own synchronized recordings against a reference.'],
    ['connectome','Regional connectivity','Load authorized regional time series. The published results use processed connectomes.'],
    ['sleep','Local sleep recording','Compare a local EDF night with technician labels. The separate exercise on this page uses simulated data.']
  ];
  return [
    { status:'blocked', route:'foundation-validation', title:'Universal Brain Model comparison',
      note:'Checkpoint-specific training exposure remains unresolved. No outside checkpoint ran in this comparison. The public page contains a protocol review.' },
    ...local.map(([route,title,note])=>({status:'local',route,title,note})),
    ...LABS.map(lab=>({status:'synthetic',route:lab.id,title:lab.experiment,note:lab.description}))
  ];
}

// Check linked cohorts against their independent reports before allowing either export.
export function checkLinkedStudies({ reliability=signal, annotations=chb, pediatric=ages,
  longitudinal=voice, forecasts=state, externalSleep=telemetry, schedules=directions }={}) {
  try {
    const evidence = validateReliability(reliability);
    const imagery = movement.tasks.unilateral.audits.imagery;
    const coverage = evidence.scope==='all' ? movement.totals : imagery;
    const repeated = repeatReport();
    for (const {atlas,sha256} of repeated.results) {
      if (forecasts.sourceSha256[atlas]!==sha256) return false;
      for (const mode of ['fmri','eeg']) makeStateReview({atlas,mode},forecasts);
    }
    const {report:r,coverage:v} = longitudinal;
    const forecast = r.outcomes.value.forecast;
    const {audit:a,scopes} = externalSleep;
    const {AtoB,BtoA} = schedules.directions;
    const eegInterval = forecasts.results.desikan.eeg.forward.vs.history.conditional95;
    const sum = list => list.reduce((total,n)=>total+n,0);
    return evidence.source.indexSha256===motor.indexSha256 &&
      ['files','bytes','samples'].every(k=>evidence.totals[k]===coverage[k] &&
        evidence.groups.unilateralImagery[k]===imagery[k]) &&
      evidence.totals.participants===motor.train+motor.test+motor.audit.excluded &&
      masked.people===motor.train && masked.trials===motor.trainTrials && masked.training===encoderReplay.trainingSha256 &&
      repeated.repeated.sessions===forecasts.sessions && repeated.repeated.people===forecasts.people &&
      forecasts.calibrationSessions+forecasts.withheldSessions===forecasts.sessions &&
      eegInterval[0]<=0 && eegInterval[1]>=0 &&
      repeated.repeated.center===forecasts.site && forecasts.doi===paired.doi && maps.doi===paired.doi &&
      annotations.scope==='text-summaries-only' && pediatric.scope==='published-metadata-only' &&
      annotations.doi===pediatric.doi && annotations.manifestSha256===pediatric.manifestSha256 &&
      annotations.listedRecordings===annotations.summarizedRecordings+annotations.unsummarized &&
      annotations.summarizedRecordings===annotations.timedRecordings+annotations.untimed &&
      annotations.events>=annotations.timedEvents && annotations.timedCases===annotations.timedPeople+1 &&
      [annotations.events,annotations.timedEvents,annotations.untimed,annotations.unsummarized,
        annotations.listedRecordings,annotations.timedRecordings,annotations.timedPeople]
        .every(n=>Number.isSafeInteger(n) && n>=0) &&
      pediatric.bands.length===3 && pediatric.bands.every(b=>
        [b.people,b.listed,b.withClocks].every(Number.isSafeInteger) && b.people>=5 && b.listed>=b.people &&
        b.withClocks>=0 && b.withClocks<=b.listed) &&
      sum(pediatric.bands.map(b=>b.people))<=annotations.timedPeople &&
      sum(pediatric.bands.map(b=>b.withClocks))<=annotations.timedRecordings &&
      v.sourceRows===v.negativeTimeRows+v.outsideWindowRows+v.retainedRows &&
      v.retainedRows>=v.personDays && v.personDays>=v.visits && v.visits===r.rows &&
      r.rows===(r.developmentPeople+r.evaluationPeople)*r.windows.length &&
      forecast.trainingPeople===r.developmentPeople && forecast.evaluated===r.evaluationPeople && r.aligned===null &&
      [forecast.personalMinusPersistence,forecast.pooledMinusPersistence].every(d=>
        d.n===forecast.evaluated && d.interval95[0]<=0 && d.interval95[1]>=0) &&
      externalSleep.index===sleepResults.indexSha256 && externalSleep.sourceFeatures===sleepResults.featuresSha256 &&
      externalSleep.people===scopes.full.paired.people && externalSleep.nights===2*externalSleep.people &&
      a.epochs-a.movement-a.unknown-a.amplitude===scopes.full.paired.windows &&
      Object.values(scopes.full.models).every(m=>sum(m.confusion.flat())===scopes.full.paired.windows) &&
      brainvision.scope==='metadata-only' && brainvision.recordings===brainvision.people*brainvision.sessions.length*brainvision.tasks.length &&
      sum(Object.values(brainvision.declaredChannels))===brainvision.recordings &&
      archive.benchmarkCandidates.identifiers===cues.identifiers && cues.eventsSha256===schedules.eventsSha256 &&
      cues.doi===schedules.doi && cues.scopes.all.runs===AtoB.runs+BtoA.runs &&
      cues.scopes.all.events===AtoB.events+BtoA.events && AtoB.trainingIdentifiers===BtoA.testIdentifiers &&
      BtoA.trainingIdentifiers===AtoB.testIdentifiers && cues.identifiers===AtoB.testIdentifiers+BtoA.testIdentifiers;
  } catch { return false; }
}
