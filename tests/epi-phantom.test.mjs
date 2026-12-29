import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { epiDigest, epiLinks, grids, reconcileEpi, verifiedEpi } from '../web/lib/epi-phantom.mjs';
import { epiReportText } from '../web/lib/epi-phantom-evidence.mjs';
import { epiPanels, renderEpiPhantom } from '../web/app/js/views/epi-phantom.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const raw=read('docs/EPI-WATER-PHANTOM-RESULTS.json');
const original=JSON.parse(raw);
const fixed=x=>x.toFixed(6).replace('-','−');

test('Bundled bytes match the paper, plan, source revision and all five offline scripts',async()=>{
  const {text,report}=await verifiedEpi();
  assert.equal(text,raw.toString());
  assert.equal(text,epiReportText);
  assert.equal(epiDigest,sha(raw));
  assert.deepEqual(report,original);
  assert.equal(report.planSha256,sha(read('docs/EPI-WATER-PHANTOM-PLAN.md')));
  assert.equal(Object.keys(report.codeSha256).length,5);
  for(const [name,value] of Object.entries(report.codeSha256))
    assert.equal(sha(read('scripts/'+name)),value);
  assert.ok(epiLinks.plan.endsWith(report.protocolCommit+'/docs/EPI-WATER-PHANTOM-PLAN.md'));
  assert.ok(epiLinks.results.endsWith('f049735a71247420f338fe5bb640c236fe10ef38/docs/EPI-WATER-PHANTOM-RESULTS.md'));
  assert.ok(epiLinks.release.includes(report.sourceCommit));
  assert.ok(epiLinks.dataset.endsWith(report.dataset+'/versions/'+report.release));
  assert.ok(epiLinks.paper.endsWith('10.1371/journal.pone.0148393'));
  for(const path of ['web/lib/epi-phantom.mjs','web/app/js/views/epi-phantom.mjs'])
    assert.doesNotMatch(read(path).toString(),/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|logRun/);
});

test('The release digest rejects plausible changed measurements, reformatted JSON and extra fields',async()=>{
  for(const changed of [
    epiReportText.replace('4.196831065','4.196831165'), JSON.stringify(original), epiReportText.trimEnd(),
    JSON.stringify({...original,extra:[1,2]}),null,original
  ]) await assert.rejects(verifiedEpi(changed),/Inconsistent/);
  const checked=await verifiedEpi();
  assert.throws(()=>{checked.report.realignment.orders.k.correlations.edges=0;},TypeError);
  const view=checked.review();
  view.selected.voxels=0;
  assert.equal(checked.review().selected.voxels,1676);
});

test('Reconciliation separately detects wrong geometry, controls, attrition and check limits',()=>{
  const breakReport=[
    r=>r.release='1.0.0', r=>r.status='failed',r=>r.geometry.shape.reverse(),
    r=>r.geometry.sliceAxisInHeader=1,r=>r.geometry.sliceCode=1,
    r=>r.timing.missingExplicitDirectionRejected=false,r=>r.timing.resolved='k-',
    r=>r.nativeQc.voxels--,r=>r.realignment.commonVoxels.reverse(),r=>r.nativeQc.maxMeanError=1e-7,
    r=>r.realignment.censor.additionalRejected++,r=>r.realignment.censor.p95FdMm=.9,
    r=>r.realignment.minFittedCorrelation=.8,r=>r.realignment.maxAbsRotationRad=.2,
    r=>r.realignment.censor.referenceKept=false,r=>r.realignment.maxControlDifferenceBetweenOrders=1,
    r=>r.nativeOrders.k.probes--,r=>r.nativeOrders.k.maxProbeError=NaN,
    r=>r.nativeOrders['k-'].attrition.retained--,r=>r.nativeOrders.k.attrition.unsupported++,
    r=>r.nativeOrders.k.correlations={},r=>r.nativeOrders.k.sectorRmsShift[0]=-.1,
    r=>r.nativeOrders['k-'].meanDvarsUnshiftedAndTimed[0]+=.001,
    r=>delete r.realignment.orders['k-'],r=>r.realignment.orders.k.pairedDifferences++,
    r=>r.realignment.orders.k.correlations.maxIndependentCorrelationError=1e-8,
    r=>r.realignment.orders.k.correlations.condition=1e8,
    r=>r.realignment.orders.k.correlations.residualDf--,
    r=>r.realignment.orders['k-'].correlations.edges++,
    r=>r.realignment.orders.k.correlations.maxAbsoluteChange=.01
  ];
  for(const mutate of breakReport) {
    const r=structuredClone(original);
    mutate(r);
    assert.throws(()=>reconcileEpi(r),/Inconsistent/,String(mutate));
  }
});

test('All sixteen selections retain paired controls, voxel axis order and full table precision',async()=>{
  const evidence=await verifiedEpi();
  for(const [grid,label] of Object.entries(grids)) {
    const orders=grid==='aligned'?original.realignment.orders:original.nativeOrders;
    for(let i=0;i<8;i++) {
      const review=evidence.review(grid,i+1), panels=epiPanels(review);
      const {dvars,selected:s}=review;
      assert.equal(review.pairedDifferences,141);
      assert.equal(dvars.control,orders.k.meanDvarsUnshiftedAndTimed[0]);
      assert.equal(dvars.control,orders['k-'].meanDvarsUnshiftedAndTimed[0]);
      assert.equal(dvars.increasing,orders.k.meanDvarsUnshiftedAndTimed[1]);
      assert.equal(dvars.reversed,orders['k-'].meanDvarsUnshiftedAndTimed[1]);
      assert.equal(dvars.difference,dvars.reversed-dvars.increasing);
      assert.ok(dvars.difference<0);
      assert.equal(s.voxels,original.mask.sectorVoxels[i]);
      assert.equal(s.increasing,orders.k.sectorRmsShift[i]);
      assert.equal(s.reversed,orders['k-'].sectorRmsShift[i]);
      assert.equal(s.half.reduce((code,x,j)=>code+(x==='upper'?2**j:0),0),i);
      assert.equal(review.rows.reduce((n,row)=>n+row.voxels,0),13575);
      assert.ok(panels.summary.includes(label));
      assert.ok(panels.summary.includes(fixed(-dvars.difference)));
      assert.ok(panels.detail.includes('Sector '+(i+1)));
      assert.ok(panels.detail.includes(fixed(s.reversed-s.increasing)));
      assert.ok(panels.selection.includes(fixed(s.increasing)));
      assert.equal(panels.plot.match(/data-epi-row=/g).length,8);
      assert.equal(panels.table.match(/<tr>/g).length,9);
      for(const row of review.rows) for(const value of [row.increasing,row.reversed])
        assert.ok(panels.table.includes(fixed(value)));
      assert.doesNotMatch(Object.values(panels).join(''),/NaN|undefined|Infinity/);
      if(grid==='aligned') {
        assert.match(panels.summary,/2\.31 times/);
        assert.match(panels.summary,/0\.017017/);
        assert.match(panels.summary,/0\.039244/);
      } else {
        assert.equal(review.correlations,null);
        assert.match(panels.summary,/No fitted nuisance model/);
        assert.doesNotMatch(panels.summary,/0\.017017|0\.039244/);
      }
    }
  }
});

test('Sector exports recover exact checked values and reject unsupported selections',async()=>{
  const {review,csv}=await verifiedEpi();
  for(const invalid of [null,'aligned ','__proto__','constructor',[],{},'reversed']) {
    assert.throws(()=>review(invalid));
    assert.throws(()=>csv(invalid));
  }
  for(const sector of [0,1.2,9,'1',null,{},NaN]) assert.throws(()=>review('aligned',sector));
  for(const grid of Object.keys(grids)) {
    const [header,...data]=csv(grid).trimEnd().split('\r\n');
    assert.equal(header.split(',').length,12);
    assert.equal(data.length,8);
    for(const [i,line] of data.entries()) {
      const s=review(grid,i+1).selected;
      assert.deepEqual(line.split(','),['ds000172','1.0.1',epiDigest,grid,String(i+1),
        ...s.half,String(s.voxels),'142',String(s.increasing),String(s.reversed)]);
    }
  }
});

test('Finishing verification after navigation cannot replace the new route',async()=>{
  const marker={};
  const outlet={innerHTML:'',querySelector:()=>marker,contains:()=>false};
  const pending=renderEpiPhantom(outlet);
  outlet.innerHTML='Next view';
  await pending;
  assert.equal(outlet.innerHTML,'Next view');
});
