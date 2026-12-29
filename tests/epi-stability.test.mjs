import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { verifiedEpi, epiDigest } from '../web/lib/epi-phantom.mjs';
import { stabilityReportText } from '../web/lib/epi-stability-evidence.mjs';
import {
  reconcileStability, stabilityDigest, stabilityLinks, subsets, verifiedStability
} from '../web/lib/epi-stability.mjs';
import { enableStability, stabilityPanels } from '../web/app/js/views/epi-stability.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const bytes=read('docs/EPI-STABILITY-RESULTS.json');
const original=JSON.parse(bytes);
const {report:base}=await verifiedEpi();

test('Exact JSON export binds the earlier phantom, plan, all methods and public report',async()=>{
  const {report,text}=await verifiedStability(base);
  assert.equal(stabilityReportText,text);
  assert.equal(text,bytes.toString());
  assert.deepEqual(report,original);
  assert.equal(stabilityDigest,digest(bytes));
  for(const [path,sha] of Object.entries(report.sha256)) assert.equal(sha,digest(read(path)),path);
  assert.equal(report.sha256['docs/EPI-WATER-PHANTOM-RESULTS.json'],epiDigest);
  assert.deepEqual(report.source.files,base.files);
  assert.ok(stabilityLinks.plan.endsWith('/'+report.protocolCommit+'/docs/EPI-STABILITY-PLAN.md'));
  assert.ok(stabilityLinks.results.endsWith('/b13f27d686770ab731906f9fdfb7fdc123a1cdd8/docs/EPI-STABILITY-RESULTS.md'));
  for(const path of ['web/lib/epi-stability.mjs','web/app/js/views/epi-stability.mjs'])
    assert.doesNotMatch(read(path).toString(),/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|logRun/);
  assert.throws(()=>{report.measurements.primary.voxels--;},TypeError);
});

test('Reject changed bytes and an unrelated parent study',async()=>{
  for(const raw of [null,original,stabilityReportText.trimEnd(),JSON.stringify(original),
    stabilityReportText.replace('23.17175548705809','23.17175548705810')])
    await assert.rejects(verifiedStability(base,raw),/Inconsistent/);
  for(const change of [r=>r.release='1.0.2',r=>r.mask.sectorVoxels.reverse(),
    r=>r.nativeOrders.k.attrition.retained--,r=>r.nativeOrders.k.meanDvarsUnshiftedAndTimed.reverse(),
    r=>r.files.README.bytes--,r=>r.geometry.trSeconds++]) {
    const other=structuredClone(base);
    change(other);
    await assert.rejects(verifiedStability(other),/Inconsistent/);
  }
});

test('Control identity, full mask, paired pooled statistics and exact model weights reconcile',()=>{
  for(const mutate of [
    r=>r.support.additionalAcquisitions++,r=>r.support.nativeGrid=false,r=>r.support.inMemoryDirection='k-',
    r=>r.protocolCommit=r.previousStudyCommit,r=>r.source.sourceCommit='changed',
    r=>r.measurements.maximumAbsoluteError.residual=1e-7,r=>r.measurements.maximumAbsoluteError.gain=1e-8,
    r=>r.measurements.nativeExact=false,r=>r.measurements.identityExact=false,
    r=>r.measurements.checkedTargetVoxels--,r=>r.measurements.identity.gainRange[0]=.99999,
    r=>r.measurements.identity.medianPairedRatioChangePct=.1,r=>r.measurements.halves.reverse().pop(),
    r=>r.measurements.halves[0].targets++,r=>r.measurements.halves[1].momentRatioRange[0]--,
    r=>r.measurements.primary.pooledStd.reverse(),r=>r.measurements.primary.residualDf--,
    r=>r.measurements.primary.observedMinusModeledPp=0,
    r=>r.measurements.primary.absoluteShiftBands.oneSixthToThird.voxels--,
    r=>r.measurements.primary.absoluteShiftBands.underOneSixth.slices--,
    r=>r.measurements.primary.absoluteShiftBands.thirdThroughHalf.medianSignalToFluctuation[0]=NaN,
    r=>{const x=r.measurements.primary.absoluteShiftBands.oneSixthToThird;
      x.modeledChangePct+=.01; x.observedMinusModeledPp-=.01;},
    r=>{const x=r.measurements.primary.absoluteShiftBands.thirdThroughHalf;
      x.pooledStd=x.pooledStd.map(v=>v*.9999);}
  ]) {
    const changed=structuredClone(original);
    mutate(changed);
    assert.throws(()=>reconcileStability(changed,base),/Inconsistent/,String(mutate));
  }
});

test('All seven selections keep aligned values, support, plot and explanatory labels',async()=>{
  const {review}=await verifiedStability(base);
  assert.equal(review().id,'full');
  for(const id of [null,'full ','__proto__','constructor',[],['first'],1,'k-']) assert.throws(()=>review(id));
  const expected={
    full:['−23.17%','−24.32%','+1.15','+13.51%'],small:['−9.68%','−10.28%','+0.60','+5.09%'],
    medium:['−22.17%','−23.57%','+1.40','+12.66%'],large:['−32.53%','−33.60%','+1.07','+22.05%'],
    first:['−23.72%','−24.85%','+1.13','+14.46%'],last:['−24.55%','−24.80%','+0.25','+14.57%'],
    identity:['0.00%','0.00%','0.00','0.00%']
  };
  assert.deepEqual(Object.keys(subsets),Object.keys(expected));
  for(const [id,values] of Object.entries(expected)) {
    const selection=review(id), panels=stabilityPanels(selection);
    for(const v of values.slice(0,3)) {
      assert.ok(panels.summary.includes('>'+v+'<'),id+' '+v);
      assert.ok(panels.status.includes(v));
    }
    assert.ok(panels.detail.includes(values.at(-1)));
    assert.ok(panels.detail.includes(subsets[id]));
    assert.ok(panels.detail.includes(selection.selected.voxels.toLocaleString('en-US')+' voxels'));
    assert.ok(panels.detail.includes(selection.selected.targets+' targets'));
    assert.ok(panels.calibration.includes(selection.selected.residualDf+' residual'));
    assert.equal(panels.plot.match(/data-stability-row=/g).length,7);
    assert.equal(panels.plot.match(/font-weight="bold"/g).length,1);
    assert.doesNotMatch(Object.values(panels).join(''),/Infinity|NaN|undefined|−0\.00%/);
  }
  assert.match(stabilityPanels(review('identity')).detail,/matched the native measurements exactly/);
  assert.match(stabilityPanels(review('first')).detail,/can overlap/);
  assert.match(stabilityPanels(review('small')).detail,/different physical slices/);
});

test('The optional panel verifies at first opening and contains failures within the panel',async()=>{
  const host={innerHTML:'',isConnected:true};
  const details={open:false,querySelector:()=>host};
  enableStability(details,{...base,release:'different'});
  await details.ontoggle();
  assert.equal(host.innerHTML,'');
  details.open=true;
  await details.ontoggle();
  assert.match(host.innerHTML,/could not be verified/);
  assert.doesNotMatch(host.innerHTML,/stability-export/);
  const detached={innerHTML:'',isConnected:false};
  const discarded={open:false,querySelector:()=>detached};
  enableStability(discarded,base);
  discarded.open=true;
  await discarded.ontoggle();
  assert.doesNotMatch(detached.innerHTML,/stability-export|stability-observed/);
});
