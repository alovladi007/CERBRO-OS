import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {verifiedAneurysm} from '../web/lib/aneurysm-review.mjs';
import {boundaryReportText} from '../web/lib/aneurysm-boundary-evidence.mjs';
import {boundaryDigest,boundaryLinks,reconcileBoundary,verifiedBoundary} from '../web/lib/aneurysm-boundary.mjs';
import {boundaryPanels,mountAneurysmBoundary} from '../web/app/js/views/aneurysm-boundary.mjs';

const file=name=>readFileSync(new URL('../'+name,import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const prior=await verifiedAneurysm();
const report=JSON.parse(boundaryReportText);

test('boundary release matches the exact receipt, original mask operators, implementation lock and three previous studies',async()=>{
  const evidence=await verifiedBoundary(prior);
  const bytes=file('docs/ANEURYSM-BOUNDARY-RESULTS.json');
  assert.equal(sha(bytes),'e5fca2f48671a7e54b69f8f868303572e7d7999ab9bc47b8244d3d2c593b6544');
  assert.equal(sha(bytes),boundaryDigest);
  assert.equal(bytes.toString('utf8'),evidence.text);
  assert.deepEqual(evidence.report,report);
  assert.equal(report.planSha256,sha(file('docs/ANEURYSM-BOUNDARY-PLAN.md')));
  for(const [name,key] of [['INDEX','originalReportSha256'],['EXTENSIONS','followupReportSha256'],['READER','readerReportSha256']])
    assert.equal(report[key],sha(file('docs/ANEURYSM-'+name+'-RESULTS.json')));
  const reader=JSON.parse(file('docs/ANEURYSM-READER-RESULTS.json'));
  assert.equal(reader.inputsSha256,report.inputsSha256);
  assert.equal(reader.checks.matchingOrderedForegrounds,report.headers.candidates);
  assert.equal(reader.checks.matchingFullGrids,report.checks.identities);
  assert.equal(reader.status,'passed');
  const entries=Object.keys(report.codeSha256).sort().map(k=>[k,sha(file(k))]);
  assert.equal(entries.length,6);
  assert.deepEqual(Object.fromEntries(entries),report.codeSha256);
  assert.equal(sha(JSON.stringify(entries)),report.codeLock);
  assert.ok(boundaryLinks.plan.endsWith(report.plan+'/docs/ANEURYSM-BOUNDARY-PLAN.md'));
  assert.ok(boundaryLinks.reference.includes('4cae7499f4fe96672e57c3ce457503bd865859d4/'));
  assert.ok(boundaryLinks.results.endsWith('2a8bbd8bbe13a0992c5c2182500ff4a4b2f72b8b/docs/ANEURYSM-BOUNDARY-RESULTS.md'));
  assert.doesNotMatch(evidence.text,/sub-\d|ses-\d|\.nii|\.pkl|participantId|personId|coordinates/);
  for(const name of ['web/lib/aneurysm-boundary.mjs','web/app/js/views/aneurysm-boundary.mjs'])
    assert.doesNotMatch(file(name).toString(),/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|logRun|parseLesionMask|FileReader/);
});

test('release reconciles earlier step lengths, release identifiers and exact voxel overlap',async()=>{
  const evidence=await verifiedBoundary(prior);
  assert.deepEqual(evidence.included,prior.included);
  assert.equal(evidence.report.checks.independentComparisons,906);
  assert.equal(evidence.included.directions,900);
  for(const key of ['primary','replication']){
    const {group:g}=evidence.select(key),m=g.means,old=prior.select(key).group;
    for(const field of ['identifiers','visits','masks','directions'])assert.equal(g[field],old[field]);
    assert.equal(m.voxelDice,old.means.dice);
    assert.ok(Math.abs((old.means.iStepMm+old.means.jStepMm+old.means.kStepMm)/3-m.stepMm)<2e-16);
    assert.equal(m.stepMm,m.hd95Mm);
    assert.ok(m.missedFraction>.05&&m.excessFraction>.05&&m.hd95Mm<report.toleranceMm);
  }
  assert.equal(prior.original.maskAudit.status,'withheld');
  assert.equal(prior.original.maskAudit.eligibleMasks,0);
  assert.equal(prior.original.repeatRegistration.pairs,10);
  assert.equal(prior.included.identifiers,118);
});

test('altered bytes, stale prior evidence, invalid selections and attempted mutation cannot change the next download',async()=>{
  for(const changed of [boundaryReportText.trim(),JSON.stringify(report),null,report,
    boundaryReportText.replace('0.907700','0.807700'),prior.followupText])
    await assert.rejects(verifiedBoundary(prior,changed),/Inconsistent/);
  await assert.rejects(verifiedBoundary({...prior,originalText:prior.originalText.trim()}),/Inconsistent/);
  const old=structuredClone(prior.followup);
  old.groups.replication.means.clipped=.02;
  await assert.rejects(verifiedBoundary({...prior,followup:old}),/Inconsistent/);
  const data=await verifiedBoundary(prior);
  for(const key of ['__proto__','constructor','',null,0,{}])assert.throws(()=>data.select(key),/Inconsistent/);
  assert.throws(()=>{data.select().group.meanHd95IntervalMm.reverse();},TypeError);
  assert.throws(()=>{data.report.groups.replication.means.surfaceDice=0;},TypeError);
  assert.throws(()=>{data.included.directions=906;},TypeError);
  assert.deepEqual(JSON.parse(data.text),report);
});

test('semantic checks independently guard against pooled shifts, incorrect controls, changed geometry and inverted intervals',()=>{
  for(const edit of [
    r=>r.scope='measured movement',r=>r.methodAssignment='known',r=>r.license='other',r=>r.plan='changed',
    r=>r.inputsSha256='0'.repeat(64),r=>r.exactPriorReplay=false,r=>r.versions.node='v1',
    r=>r.codeSha256['web/lib/lesion-masks.mjs']='changed',r=>r.toleranceMm=.7,r=>r.verifiedListings++,
    r=>r.headers.excludedNoUnits--,r=>r.headers.candidates--,r=>r.headers.framedBlocks=0,
    r=>r.checks.swaps=900,r=>r.checks.clippedShifts=0,r=>r.checks.unclippedStepChecks++,
    r=>r.checks.independentComparisons=900,r=>r.checks.exactShiftedForegrounds=900,r=>r.checks.affineRejections--,
    r=>r.checks.maxDiceDiscrepancy=1e-6,r=>r.checks.maxDistanceDiscrepancyMm=NaN,
    r=>r.groups.primary.masks++,r=>r.groups.replication.identifiers+=10,r=>r.groups.primary.visits++,
    r=>r.groups.primary.directions=906,r=>r.groups.primary.means.stepMm+=.001,
    r=>r.groups.replication.means.voxelDice=.9,r=>r.groups.primary.means.hd95Mm=-1,
    r=>r.groups.primary.means.missedFraction=Infinity,r=>r.groups.replication.means.excessFraction=-1,
    r=>r.groups.replication.means.surfaceDice=.9,r=>r.groups.primary.meanHd95IntervalMm.reverse(),
    r=>r.groups.replication.meanHd95IntervalMm[0]=.49,r=>r.groups.replication.seed=394911
  ]){
    const changed=structuredClone(report);
    edit(changed);
    assert.throws(()=>reconcileBoundary(changed,prior),/Inconsistent/,String(edit));
  }
});

test('both panels show physical units, uncertainty, definition-specific scores and separate directional percentages',async()=>{
  const data=await verifiedBoundary(prior);
  for(const [key,count,interval,missed,excess] of [
    ['primary','77 of 104 identifiers · 85 visits · 100 masks · 600 shifts','0.463034 to 0.498384 mm','9.23059%','9.22931%'],
    ['replication','41 of 52 identifiers · 44 visits · 50 masks · 300 shifts','0.449809 to 0.506542 mm','11.29282%','11.29282%']
  ]){
    const x=data.select(key),{body,status}=boundaryPanels(x);
    assert.ok(body.includes(count));
    for(const text of [body,status]){
      assert.ok(text.includes(interval));
      assert.ok(text.includes(x.group.means.hd95Mm.toFixed(6)));
      assert.ok(text.includes(x.group.means.surfaceDice.toFixed(6)));
      assert.doesNotMatch(text,/undefined|NaN|Infinity/);
    }
    for(const number of [missed,excess,x.group.means.voxelDice.toFixed(6)])assert.ok(body.includes(number));
    assert.match(body,/95% interval/);
    assert.match(body,/0.40 to 0.55 mm/);
  }
});

function placeholder(){
  const nodes={
    '#an-boundary-loading':{},'#an-boundary-cohort':{},'#an-boundary-status':{},
    '#an-boundary-results':{replaceChildren(){this.innerHTML='';}},'#an-boundary-json':{},
    '.table-wrap':{setAttribute(key,value){this[key]=value;}}
  };
  return {nodes,innerHTML:'initial',querySelector:key=>nodes[key],contains:node=>node===nodes['#an-boundary-loading']};
}

test('shared group selection updates the boundary panel, a failed attachment leaves the prior comparison available',async()=>{
  const panel=placeholder(),controls=panel.nodes;
  let selected;
  const render=await mountAneurysmBoundary(panel,prior,key=>{selected=key;render(key);});
  render('primary');
  assert.equal(controls['#an-boundary-cohort'].value,'primary');
  assert.match(controls['#an-boundary-status'].textContent,/0\.480902 mm/);
  controls['#an-boundary-cohort'].value='replication';
  controls['#an-boundary-cohort'].onchange();
  assert.equal(selected,'replication');
  assert.match(controls['#an-boundary-results'].innerHTML,/0\.477356/);
  assert.ok(panel.innerHTML.includes(boundaryDigest));
  assert.match(panel.innerHTML,/906 shifted foregrounds/);
  assert.match(panel.innerHTML,/453 deliberate geometry mismatches/);
  assert.equal(controls['.table-wrap'].tabIndex,0);
  render(null);
  assert.equal(controls['#an-boundary-json'].disabled,true);
  render('primary');
  assert.equal(controls['#an-boundary-json'].disabled,false);
  const refused=placeholder();
  await mountAneurysmBoundary(refused,{...prior,followupText:'invalid'},()=>{});
  assert.match(refused.innerHTML,/could not be verified/);
  assert.doesNotMatch(refused.innerHTML,/an-boundary-json|0\.480902/);
  assert.equal(prior.select('primary').group.means.dice,report.groups.primary.means.voxelDice);
  const gone=placeholder();
  gone.contains=()=>false;
  await mountAneurysmBoundary(gone,prior,()=>{});
  assert.equal(gone.innerHTML,'initial');
});
