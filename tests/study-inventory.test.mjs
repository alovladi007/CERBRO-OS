import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkInventory, checkLinkedStudies, compareAudit, inventory, replaySummary, recoverySummary, checkEncoderFolds } from '../web/lib/study-inventory.mjs';

test('count each study once and keep animal, person and observation units separate', () => {
  assert.ok(checkInventory());
  const report = inventory();
  assert.equal(report.studies.length,24);
  assert.equal(new Set(report.studies.map(s => s.title)).size,24);
  assert.deepEqual(report.mouseTotals,{ samples:82447308, windows:15844243, sweeps:2327 });
  for (const row of report.studies)
    assert.ok(Object.values(row.counts).every(x => Number.isSafeInteger(x) && x > 0));
  const physio = report.studies.filter(s=>s.title.startsWith('PhysioNet'));
  assert.equal(physio.reduce((a,b)=>a+b.counts.recordings,0),1526);
  assert.equal(physio.find(s=>s.route==='cross-task').counts.recordings,981);
  const human = report.studies.filter(s => s.check);
  assert.equal(human.length,5);
  assert.equal(human.find(s => s.check === 'bnci').counts.recordings,18);
  assert.equal(human.find(s => s.check === 'sleep').route,'sleep-validation');
  assert.equal(human.find(s => s.check === 'sleep').counts['feature values'],14720976);
  assert.equal(human.find(s => s.check === 'cho').counts['channel values'],527851520);
  assert.equal(report.audit.studies.cho.channelValues,report.audit.studies.cho.beforeScreening * 3584 * 14);
  const shell = readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for (const f of ['lib/study-inventory','lib/input-checks','app/js/views/study-inventory'])
    assert.ok(shell.includes('/'+f+'.mjs'));
});

test('raw EDF and lossless inputs match the same original bytes, fields and pins', () => {
  const local = structuredClone(inventory().audit);
  local.studies.phys.restored = 0;
  assert.ok(Object.values(compareAudit(local)).every(v => v === 'Match'));
  local.studies.phys.restored = 328;
  local.studies.cho.manifestSha256 = 'a'.repeat(64);
  local.studies.sleep.stages.W--;
  local.studies.bnci.unexpected = 'any';
  assert.deepEqual(compareAudit(local),{phys:'Different',cho:'Different',sleep:'Different',bnci:'Different',connect:'Match'});
  assert.ok(checkInventory());
});

test('omitted, partial and failed audits stay distinct and untrusted values never become output', () => {
  const local = structuredClone(inventory().audit);
  local.complete = false;
  delete local.studies.sleep;
  local.studies.phys = {status:'failed'};
  Object.assign(local.studies.connect,{status:'partial',archives:2,complete:false});
  assert.deepEqual(compareAudit(local),{phys:'Failed',cho:'Match',sleep:'Omitted',bnci:'Match',connect:'Partial'});
  local.complete = true;
  assert.throws(() => compareAudit(local));
  for (const studies of [[],null,{}, {bad:{}}, JSON.parse('{"__proto__":{}}')])
    assert.throws(() => compareAudit({...local,studies}));
  assert.throws(() => compareAudit({...local,schema:'wrong'}));
});

test('training replay counts pairs and rejects drift, impossible totals and unreviewed fields', () => {
  const r = inventory().encoderReplay;
  const view = replaySummary(r);
  assert.equal(view.total, r.verified.pre + r.verified.post);
  assert.equal(view.pairs, r.pairedByFold.reduce((x,y) => x+y,0));
  assert.equal(view.engine, 'NumPy');
  const cpu = replaySummary(inventory().cpuReplay);
  assert.equal(cpu.engine, 'PyTorch');
  assert.deepEqual({ ...cpu, engine:view.engine, error:view.error }, view);
  const full = { ...r, schema:'cerbro-validation-replay-v1', tolerance:1e-12, complete:true,
    maxAbsoluteError:1e-15, pairedByFold:[10,10,10,10,10], verified:{ pre:50, post:50 } };
  assert.equal(replaySummary(full).remaining,0);
  for (const invalid of [{ complete:false }, { protocol:'x' }, { trainingSha256:'x' },
    { tolerance:1 }, { maxAbsoluteError:1e-9 }, { maxAbsoluteError:null }, { schema:'__proto__' },
    { pairedByFold:[10,10,10,9,10] }, { pairedByFold:[11,9,10,10,10] },
    { verified:{ pre:51, post:49 } }, { verified:{ pre:50, post:'50' } }, { extra:[] }])
    assert.throws(() => replaySummary({ ...full, ...invalid }));
});

test('epoch reports never turn partial fits into completed pairs', () => {
  const { protocol } = inventory().encoderReplay;
  const completed = { schema:'cerbro-fit-audit-v1', protocol, complete:false, expected:100,
    verified:{pre:41,post:40}, pairedByFold:[10,10,7,3,10] };
  const r = {schema:'cerbro-recovery-v1', completed, savedEpochs:35, partialFits:2,
    remainingEpochs:725, absentFits:17};
  const view = recoverySummary(r);
  assert.deepEqual([view.total, view.pairs, view.remaining, view.remainingEpochs], [81,40,19,725]);
  assert.throws(() => replaySummary(r));
  for (const invalid of [{ savedEpochs:1, remainingEpochs:759 }, { savedEpochs:81, remainingEpochs:679 },
    { remainingEpochs:724 }, { partialFits:3 }, { absentFits:16 }, { extra:1 },
    { completed:{...completed,complete:true} }, { completed:{...completed,protocol:'wrong'} },
    { completed:{...completed, schema:'cerbro-validation-replay-v1'} }, { savedEpochs:'35' }])
    assert.throws(() => recoverySummary({...r,...invalid}));
});

test('fold coverage must agree with both independent replays and account for all training trials', () => {
  const { encoderFolds:folds, encoderReplay:a, cpuReplay:b } = inventory();
  assert.ok(checkEncoderFolds(folds,a,b));
  for (const key of ['fold','pairs','pre','post','validationLeft','validationRight','batchesPerEpoch','trainingTrials']) {
    const bad = structuredClone(folds);
    bad.rows[0][key]--;
    assert.equal(checkEncoderFolds(bad,a,b),false);
  }
  assert.equal(checkEncoderFolds(folds,a,a),false);
  assert.equal(checkEncoderFolds({...folds,trainingSha256:'x'},a,b),false);
});

import { coverage, foldBounds } from '../web/lib/encoder-coverage.mjs';
import { rebuild } from '../web/lib/encoder-rebuild-evidence.mjs';

test('Separate replay inventories cannot be added or used to infer exact coverage',()=>{
  const original=inventory().encoderFolds;
  assert.ok(checkEncoderFolds(rebuild.folds,rebuild.numpy,rebuild.cpu));
  assert.deepEqual(coverage(original,rebuild.folds),{fits:[91,96],pairs:[45,48]});
  assert.deepEqual(coverage(rebuild.folds,original),coverage(original,rebuild.folds));
  const changed=structuredClone(rebuild.folds);
  changed.rows[0].trainingTrials--;
  assert.throws(()=>coverage(original,changed));
  const sw=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const file of ['encoder-coverage','encoder-rebuild-evidence'])assert.ok(sw.includes('/lib/'+file+'.mjs'));
});

test('Possible pair ranges respect one-sided windows and duplicate starts',()=>{
  const before={pre:7,post:0,pairs:0}, after={pre:0,post:8,pairs:0};
  assert.deepEqual(foldBounds(before,after),{fits:[15,15],pairs:[5,7]});
  assert.deepEqual(foldBounds(before,before),{fits:[7,10],pairs:[0,0]});
  const full={pre:10,post:10,pairs:10};
  assert.deepEqual(foldBounds(full,after),{fits:[20,20],pairs:[10,10]});
  for(const row of [{...before,pairs:1},{...after,post:11},{...full,pairs:9},{...before,pre:1.2}])
    assert.throws(()=>foldBounds(row,before));
});

import { evidence as signal } from '../web/lib/eeg-reliability-evidence.mjs';
import { CHB_ANNOTATIONS as chb } from '../web/lib/event-review.mjs';
import { PEDIATRIC_INDEX as ages } from '../web/lib/pediatric-review.mjs';
import { STATE_REPLAY as state } from '../web/lib/state-replay.mjs';
import { LONGITUDINAL_EVIDENCE as voice } from '../web/lib/longitudinal-review-evidence.mjs';
import { telemetry } from '../web/lib/sleep-telemetry-evidence.mjs';
import { evidence as directions } from '../web/lib/dreyer-transfer-evidence.mjs';
import { LABS } from '../web/lib/research-labs.mjs';

test('every source credits an actual release and every study points to a real lazy route',()=>{
  const {studies,analyses,workflows} = inventory();
  const directory = readFileSync(new URL('../web/app/js/views/research-labs.mjs',import.meta.url),'utf8');
  const routes = new Set([...directory.matchAll(/'([a-z-]+)': async \(\) =>/g)].map(m=>m[1]));
  const ids = new Set(studies.map(s=>s.id));
  assert.equal(ids.size,studies.length);
  assert.deepEqual(studies.filter(s=>s.metadata).map(s=>s.id),['dreyer','brainvision','neonatal']);
  assert.equal(studies.filter(s=>s.kind==='human').length,19);
  for (const row of studies) {
    assert.ok(routes.has(row.route),row.route);
    assert.ok(row.credit && row.license && row.note);
    if (row.doi) {
      assert.equal(row.url,'https://doi.org/'+row.doi);
      assert.match(row.doi,/^10\.\d+\/\S+$/);
    } else if (row.id==='water-phantom') assert.equal(row.url,'https://openneuro.org/datasets/ds000172/versions/1.0.1');
    else assert.equal(row.url,'https://bnci-horizon-2020.eu/database/data-sets');
  }
  assert.equal(analyses.length,19);
  assert.equal(new Set(analyses.map(a=>a.id)).size,analyses.length);
  for (const a of analyses) {
    assert.ok(routes.has(a.route),a.route);
    assert.ok(a.sources.length>0 && a.sources.every(id=>ids.has(id)));
    assert.equal(new Set(a.sources).size,a.sources.length);
    assert.ok(a.scope && a.finding && a.limit);
    assert.ok(Object.values(a.counts).every(n=>Number.isSafeInteger(n) && n>0));
  }
  assert.deepEqual(
    ['blocked','local','synthetic'].map(status=>workflows.filter(w=>w.status===status).length),
    [1,9,12]);
  assert.deepEqual(workflows.filter(w=>w.status==='synthetic').map(w=>w.route),LABS.map(l=>l.id));
  for (const w of workflows) {
    assert.ok(!('counts' in w) && !('finding' in w) && !('check' in w));
    assert.ok(routes.has(w.route) || LABS.some(l=>l.id===w.route),w.route);
  }
  assert.doesNotMatch(JSON.stringify({studies,analyses,workflows}),/S\d{3}R\d{2}|\.edf|chb\d{2}|\/(?:tmp|home|workspace)\//);
});

test('one set of source counts per recording scope, with reused measurements outside those totals',()=>{
  const report = inventory();
  const studies = Object.fromEntries(report.studies.map(s=>[s.id,s.counts]));
  const analyses = Object.fromEntries(report.analyses.map(a=>[a.id,a]));
  assert.equal(studies.baseline.recordings+studies.imagery.recordings+studies.movement.recordings,1526);
  assert.equal(analyses.routing.counts.people,109);
  assert.equal(analyses.routing.counts.files,signal.totals.files);
  assert.equal(analyses.routing.counts['EEG samples'],signal.crossCheck.samples);
  assert.deepEqual(analyses.routing.sources,signal.scope==='all' ? ['baseline','imagery','movement'] : ['imagery']);
  assert.equal(analyses.masked.counts.people,studies.imagery['training people']);
  assert.equal(analyses.masked.counts.trials,studies.imagery['training trials']);
  assert.equal(studies.chb['annotated intervals'],198);
  assert.equal(studies.chb['with clocks'],664);
  assert.equal(studies.chb['listed recordings'],686);
  assert.equal(studies.chb['waveform files checked'],44);
  assert.equal(studies.chb['selected channel samples'],491288576);
  assert.equal(report.inputCounts.chb.includedFiles,227);
  assert.equal(report.inputCounts.chb.includedValues,2295592960);
  assert.deepEqual(analyses['event-detector'].sources,['chb']);
  assert.equal(analyses['event-detector'].counts['held-out events'],17);
  assert.equal(analyses['center-contrasts'].counts['dependent pairs'],691);
  assert.deepEqual(analyses['center-contrasts'].sources,['paired']);
  assert.deepEqual(analyses.age.sources,['chb']);
  assert.deepEqual(analyses.age.counts,{'people under 18 at entry':19,'listed files':556,'files with clocks':556});
  assert.equal(studies.paired.participants,72);
  assert.equal(studies.paired['full sessions'],121);
  assert.deepEqual(analyses.repeatability.sources,['paired']);
  assert.deepEqual(analyses.forecast.sources,['paired']);
  assert.equal(analyses.repeatability.counts.people,analyses.forecast.counts.people);
  assert.equal(analyses.repeatability.counts.sessions,75);
  assert.equal(analyses.forecast.counts['withheld scans'],26);
  assert.equal(analyses.forecast.counts['calibration scans'],49);
  assert.match(analyses.repeatability.finding,/33\.52%.*60\.67%/);
  assert.match(analyses.forecast.finding,/16\.16%.*-1\.25%/);
  assert.match(analyses.forecast.limit,/chronology/);
  assert.deepEqual(studies.voice,{'source rows':5875,'retained rows':3827,'person-days':646,'visit summaries':126,
    'development people':21,'test people':21});
  assert.equal(studies.dreyer['retained cues'],19312);
  assert.equal(studies.brainvision['recording sets'],900);
  assert.equal(studies.telemetry.participants,22);
  assert.equal(studies.telemetry.nights,44);
  assert.equal(studies.telemetry['retained epochs'],39835);
  assert.equal(analyses['sleep-transfer'].counts.epochs,studies.telemetry['retained epochs']);
  assert.deepEqual(analyses['sleep-transfer'].sources,['cassette','telemetry']);
  assert.match(analyses['sleep-transfer'].limit,/adjacent-stage/);
  assert.match(analyses['cue-mix'].finding,/33, 124 and 381/);
  assert.match(analyses.stages.finding,/7,259/);
  assert.equal(Object.keys(report.audit.studies).length,5);
  assert.equal(report.studies.filter(s=>s.check).length,5);
});

test('reject incompatible source and analysis scopes before display or export',()=>{
  assert.ok(checkLinkedStudies());
  for (const [key,source,change] of [
    ['reliability',signal,r=>r.crossCheck.files--],
    ['reliability',signal,r=>r.replay.r12.controls++],
    ['annotations',chb,r=>r.untimed++],
    ['annotations',chb,r=>r.untimed=-1],
    ['pediatric',ages,r=>r.manifestSha256='0'.repeat(64)],
    ['pediatric',ages,r=>r.bands[2].withClocks++],
    ['pediatric',ages,r=>r.bands[0].people=1],
    ['longitudinal',voice,r=>r.coverage.retainedRows++],
    ['longitudinal',voice,r=>r.report.outcomes.value.forecast.evaluated++],
    ['forecasts',state,r=>r.calibrationSessions++],
    ['forecasts',state,r=>r.sourceSha256.destrieux='0'.repeat(64)],
    ['forecasts',state,r=>r.results.desikan.eeg.forward.vs.history.gain++],
    ['externalSleep',telemetry,r=>r.sourceFeatures='f'.repeat(64)],
    ['externalSleep',telemetry,r=>r.scopes.full.models.eeg.confusion[0][0]++],
    ['schedules',directions,r=>r.directions.AtoB.testIdentifiers++],
    ['schedules',directions,r=>r.eventsSha256='f'.repeat(64)]
  ]) {
    const bad = structuredClone(source);
    change(bad);
    assert.equal(checkLinkedStudies({[key]:bad}),false,key);
  }
  assert.ok(checkInventory());
});

test('scanner evidence and repeated comparisons reconcile with the four digest-verified study reports', async () => {
  const {analyses,studies} = inventory();
  const [{verifiedEpi},{verifiedStageMix},{readCHBEnrichment},{readNative}] = await Promise.all([
    import('../web/lib/epi-phantom.mjs'),import('../web/lib/sleep-stage-mix.mjs'),
    import('../web/lib/chb-enrichment.mjs'),import('../web/lib/routing-native.mjs')
  ]);
  const [{report:water},mix,{report:chb},{report:r}] = await Promise.all([
    verifiedEpi(),verifiedStageMix(),readCHBEnrichment(),readNative()
  ]);
  const lookup = id => analyses.find(a=>a.id===id);
  const scanner = studies.find(s=>s.id==='water-phantom');
  assert.equal(scanner.kind,'phantom');
  assert.equal(scanner.version,water.release);
  assert.equal(scanner.license,water.license);
  assert.deepEqual(scanner.counts,{'scanner acquisitions':1,volumes:water.geometry.shape[3],
    'slices per volume':water.geometry.shape[2],sectors:water.mask.sectorVoxels.length});
  const swap=lookup('native-routing');
  assert.deepEqual(swap.counts,{people:r.people,recordings:r.recordings,'constructed windows':r.frames,
    'decisions checked':r.decisionsChecked});
  for(const run of ['08','03']) for(const method of ['absolute','relative'])
    assert.ok(swap.finding.includes(String(r.results[run].fault[method].swap)));
  const sampling=lookup('sampling-bias');
  assert.deepEqual(sampling.counts,{people:chb.people,'selected files':chb.designs.observed.files,
    'eligible files':chb.designs.eligible.files,'eligible events':chb.designs.eligible.events});
  assert.ok(sampling.finding.includes(chb.contrast.rateRatio.estimate.toFixed(3)));
  const matched=lookup('matched-stages');
  assert.deepEqual(matched.counts,{people:mix.people,nights:mix.nights,'stage changes':mix.stage.total.changes,
    'matched changes':mix.stage.total.supported,'also matched on quarter':mix.stageQuarter.total.supported});
  for(const estimate of [mix.crude.crudeExcess,mix.stage.estimates.adjustedExcess])
    assert.ok(matched.finding.includes((100*estimate.value).toFixed(2)));
});

test('the donor calibration entry reuses only the imagery development cohort', async () => {
  const {verifiedImageryCalibration}=await import('../web/lib/imagery-calibration.mjs');
  const r=await verifiedImageryCalibration();
  const entry=inventory().analyses.find(row=>row.id==='donor-calibration');
  assert.deepEqual(entry.sources,['imagery']);
  const outcome=r.contrasts.post['blend-personal'];
  assert.deepEqual(entry.counts,{donors:r.donors,targets:r.targets,'later cues':r.testTrials,
    'people improved':outcome.improved,'people worse':outcome.declined,'ties':outcome.tied});
  assert.ok(entry.finding.includes((100*outcome.value).toFixed(2)));
});

test('neonatal labels count the same observer seconds once per rating', async () => {
  const {verifiedNeonatalAgreement}=await import('../web/lib/neonatal-agreement.mjs');
  const report=await verifiedNeonatalAgreement();
  const row=inventory().studies.find(s=>s.id==='neonatal');
  assert.equal(row.doi,report.doi);
  assert.equal(row.version,report.version);
  assert.equal(row.license,report.license);
  assert.deepEqual(row.counts,{recordings:79,observers:3,'labeled seconds':402825,ratings:1208475});
  assert.equal(row.counts.ratings,report.coverage.seconds*report.coverage.observers);
});

test('two reviews use the same Lausanne masks, with repeat metrics kept distinct', async () => {
  const {verifiedAneurysm,aneurysmLinks}=await import('../web/lib/aneurysm-review.mjs');
  const {original,included}=await verifiedAneurysm();
  const entries=inventory().studies.filter(s=>s.url===aneurysmLinks.dataset);
  assert.equal(entries.length,1);
  const [row]=entries;
  assert.equal(row.id,'aneurysm');
  assert.equal(row.version,original.release);
  assert.equal(row.counts.masks,198);
  assert.equal(row.counts['identifiers with masks'],156);
  assert.equal(row.counts['identifiers with repeat metric files'],10);
  assert.equal(included.masks,150);
  assert.equal(included.identifiers,118);
});

test('IvyGAP counts the source collection once and separates paired coverage from validated regions',async()=>{
  const {verifiedIvygapAgreement}=await import('../web/lib/ivygap-agreement.mjs');
  const r=await verifiedIvygapAgreement();
  const rows=inventory().studies.filter(item=>item.doi===r.doi);
  assert.equal(rows.length,1);
  assert.equal(rows[0].version,r.version);
  assert.equal(rows[0].counts['people in collection'],37);
  assert.equal(rows[0].counts['paired segmentations'],31);
  assert.equal(rows[0].counts['people in comparison table'],29);
  assert.equal(rows[0].counts['evaluated enhancing tumors'],28);
  assert.equal(r.regions.WT.status,'withheld');
  assert.match(rows[0].note,/withheld/);
});

test('Dallas keeps both release identifiers and the two follow-up denominators in one study',()=>{
  const rows=inventory().studies.filter(item=>item.doi?.includes('ds004856'));
  assert.equal(rows.length,1);
  assert.equal(rows[0].doi,'10.18112/openneuro.ds004856.v1.3.0');
  assert.equal(rows[0].archiveUrl,'https://doi.org/10.18112/openneuro.ds004856.v1.2.0');
  assert.deepEqual(rows[0].counts,{'people on roster':464,'eligible development':154,
    'eligible evaluation':108,'later recall':74,'later MRI':69});
  assert.match(rows[0].note,/failed check/);
});

test('CAMRI validation is a separate mouse source and cannot add voltage measurements',async()=>{
  const {verifiedCamriValidation}=await import('../web/lib/camri-validation.mjs');
  await verifiedCamriValidation();
  const {studies,mouseTotals}=inventory();
  const row=studies.find(x=>x.id==='camri');
  assert.equal(row.kind,'mouse');
  assert.match(row.note,/on hold/);
  assert.equal(row.counts['MRI files'],32);
  assert.equal(row.counts['subject codes'],16);
  for (const [k,n] of Object.entries(mouseTotals))
    assert.equal(n,studies.filter(x=>x.kind==='mouse').reduce((sum,s)=>sum+(s.counts[k]??0),0));
});

test('Cork waveforms and the separate neonatal observer study keep distinct denominators',()=>{
  const {studies}=inventory();
  const c=studies.find(x=>x.id==='cork');
  assert.equal(c.doi,'10.5281/zenodo.7477575');
  assert.notEqual(c.doi,studies.find(x=>x.id==='neonatal').doi);
  assert.deepEqual(c.counts,{'infants':53,'EEG hours':169,'input measurements':1091174400,
    'usable minutes':10075,'primary contributors':52,'in both groups':16});
});
