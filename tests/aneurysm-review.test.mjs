import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { indexReportText, extensionReportText } from '../web/lib/aneurysm-review-evidence.mjs';
import { aneurysmDigests, aneurysmLinks, cohorts, stages, reconcileAneurysm, verifiedAneurysm } from '../web/lib/aneurysm-review.mjs';
import { aneurysmPanels, renderAneurysmReview } from '../web/app/js/views/aneurysm-review.mjs';

const raw=path=>readFileSync(new URL('../'+path,import.meta.url));
const digest=path=>createHash('sha256').update(raw(path)).digest('hex');
const original=JSON.parse(indexReportText);
const followup=JSON.parse(extensionReportText);
const fixed=n=>n.toFixed(6);

test('Both records match the immutable reports, protocols, study code and methods links',async()=>{
  const data=await verifiedAneurysm();
  assert.deepEqual(data.original,original);
  assert.deepEqual(data.followup,followup);
  for(const [stem,key,text,report] of [['INDEX','original',data.originalText,original],
                                      ['EXTENSIONS','followup',data.followupText,followup]]) {
    const file='docs/ANEURYSM-'+stem+'-RESULTS.json';
    assert.equal(text,raw(file).toString('utf8'));
    assert.equal(aneurysmDigests[key],digest(file));
    assert.equal(report.planSha256,digest('docs/ANEURYSM-'+stem+'-PLAN.md'));
    for(const [name,sha] of Object.entries(report.codeSha256))
      assert.equal(sha,digest((name==='lesion-masks.mjs'?'web/lib/':'scripts/')+name));
  }
  assert.ok(aneurysmLinks.originalPlan.includes(original.plan));
  assert.ok(aneurysmLinks.originalResults.includes(followup.plan));
  assert.ok(aneurysmLinks.followPlan.includes(followup.plan));
  assert.ok(aneurysmLinks.followResults.endsWith('ed7f4741748b1a7f17b9fad67b15bbe30c785a65/docs/ANEURYSM-EXTENSIONS-RESULTS.md'));
  assert.ok(aneurysmLinks.dataset.endsWith(original.doi));
  for(const name of ['web/lib/aneurysm-review.mjs','web/app/js/views/aneurysm-review.mjs'])
    assert.doesNotMatch(raw(name).toString(),/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|logRun|parseLesionMask|FileReader/);
});

test('Unexpected payloads cannot replace either report or mutate the next download',async()=>{
  for(const pair of [[indexReportText.trim(),extensionReportText],
                     [indexReportText,extensionReportText.replace('0.132208','0.132308')],
                     [indexReportText,indexReportText],[JSON.stringify(original),extensionReportText],
                     [null,extensionReportText],[indexReportText,followup]])
    await assert.rejects(verifiedAneurysm(...pair),/Inconsistent/);
  const data=await verifiedAneurysm();
  assert.throws(()=>{data.original.maskAudit.eligibleMasks=150;},TypeError);
  assert.throws(()=>{data.select().group.gap95[0]=0;},TypeError);
  assert.throws(()=>{data.followup.groups.replication.identifiers=52;},TypeError);
  for(const key of ['','__proto__','constructor',{},null,2]) {
    assert.throws(()=>data.select(key));
    assert.throws(()=>data.snapshot('replication',key));
  }
});

test('The follow-up cannot obscure a withheld result, change data, conflate visits or weaken checks',()=>{
  const breakRecords=[
    (a,b)=>a.maskAudit.status='measured', (a,b)=>a.maskAudit.eligibleMasks=150,
    (a,b)=>a.maskAudit.repeatVolume.medianAbsoluteRelativeChange=0,
    (a,b)=>a.maskAudit.checks.maxBrowserScoreDiscrepancy=0,
    (a,b)=>a.maskAudit.groups.primary.means={gap:0},(a,b)=>a.assignment='verified',
    (a,b)=>a.inventory.sessions--,(a,b)=>a.inventory.maskIdentifiers+=10,
    (a,b)=>a.repeatRegistration.offDiagonalPairs=100,(a,b)=>a.repeatRegistration.pairs=20,
    (a,b)=>a.repeatRegistration.stages.mni2struct.within+=.001,
    (a,b)=>a.repeatRegistration.combined.betweenMinusWithin--,
    (a,b)=>a.repeatRegistration.exactTail.permutations--,
    (a,b)=>a.repeatRegistration.exactTail.noLarger++,
    (a,b)=>b.inputsSha256='changed',(a,b)=>b.codeSha256['lesion-masks.mjs']='changed',
    (a,b)=>b.originalReportSha256='changed',(a,b)=>b.methodAssignment='voxelwise',
    (a,b)=>b.headers.candidates++,(a,b)=>b.headers.excludedNoUnits--,
    (a,b)=>b.headers.framedBlocks--,(a,b)=>b.status='blocked',
    (a,b)=>b.coverageFloors.primary=1,(a,b)=>b.coverageFloors.replication=1,
    (a,b)=>b.checks.rejectedAffineControls--,(a,b)=>b.checks.maxBrowserScoreDiscrepancy=NaN,
    (a,b)=>b.checks.shiftedPairs=900,(a,b)=>b.groups.primary.masks++,
    (a,b)=>b.groups.replication.directions=301,(a,b)=>b.groups.replication.identifiers=52,
    (a,b)=>b.groups.replication.means.gap=.015,(a,b)=>b.groups.primary.means.jaccard=1,
    (a,b)=>b.groups.primary.means.kStepMm=-1,(a,b)=>b.groups.primary.gap95.reverse(),
    (a,b)=>b.groups.primary.gap95[1]=.24
  ];
  for(const change of breakRecords) {
    const a=structuredClone(original), b=structuredClone(followup);
    change(a,b);
    assert.throws(()=>reconcileAneurysm(a,b),/Inconsistent/,String(change));
  }
});

test('All six choices show the correct denominator, signed distance and paired uncertainty',async()=>{
  const data=await verifiedAneurysm();
  assert.deepEqual(data.included,{expectedIdentifiers:156,identifiers:118,visits:129,masks:150,directions:900});
  for(const cohort of Object.keys(cohorts)) for(const stage of Object.keys(stages)) {
    const selected=data.select(cohort,stage);
    const panels=aneurysmPanels(selected);
    const g=followup.groups[cohort], r=original.repeatRegistration;
    const comparison=stage==='combined'?r.combined:r.stages[stage];
    assert.deepEqual(selected.group,g);
    assert.deepEqual(selected.registration,comparison);
    assert.ok(panels.shift.includes(`${g.identifiers} of ${g.expectedIdentifiers} identifiers`));
    assert.ok(panels.shift.includes(`${g.visits} visits · ${g.masks} masks · ${g.directions} shifts`));
    for(const key of ['ceiling','dice','gap','jaccard']) assert.ok(panels.shift.includes(fixed(g.means[key])));
    assert.ok(panels.shift.includes(g.gap95.map(fixed).join(' to ')));
    assert.ok(panels.status.includes(fixed(g.means.gap)));
    for(const value of Object.values(comparison)) assert.ok(panels.repeat.includes(fixed(value)));
    assert.ok(panels.repeatStatus.includes(stages[stage]));
    assert.doesNotMatch(Object.values(panels).join(''),/NaN|undefined|Infinity/);
    if(stage==='combined') {
      assert.match(panels.repeat,/46,942 of 3,628,800/);
      assert.match(panels.repeat,/0\.012936/);
    } else {
      assert.equal(selected.exactTail,null);
      assert.doesNotMatch(panels.repeat,/46,942|0\.012936/);
    }
    const report=JSON.parse(JSON.stringify(data.snapshot(cohort,stage)));
    assert.deepEqual(report.selection,{cohort,stage});
    assert.deepEqual(report.original,original);
    assert.deepEqual(report.followup,followup);
    assert.deepEqual(report.reportSha256,aneurysmDigests);
    assert.match(report.scope,/synthetic/);
    assert.doesNotMatch(JSON.stringify(report),/sub-\d|ses-\d|\.nii\.gz|\.pkl/);
  }
});

test('Delayed report verification cannot overwrite a later navigation',async()=>{
  const container={innerHTML:'',querySelector:()=>({}),contains:()=>false};
  const pending=renderAneurysmReview(container);
  container.innerHTML='Other page';
  await pending;
  assert.equal(container.innerHTML,'Other page');
});
