import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { epiDigest, verifiedEpi } from '../web/lib/epi-phantom.mjs';
import { motionReportText } from '../web/lib/epi-motion-evidence.mjs';
import { kinds, motionDigest, motionLinks, reconcileMotion, verifiedMotion } from '../web/lib/epi-motion.mjs';
import { enableMotion, motionPanels } from '../web/app/js/views/epi-motion.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const raw=read('docs/EPI-MOTION-RECOVERY-RESULTS.json');
const original=JSON.parse(raw);
const {report:base}=await verifiedEpi();

test('Motion release binds all methods, the original scan and the byte-identical JSON',async()=>{
  const {text,report}=await verifiedMotion(base);
  assert.equal(text,motionReportText);
  assert.equal(text,raw.toString());
  assert.equal(motionDigest,digest(raw));
  assert.deepEqual(report,original);
  assert.deepEqual(report.files,base.files);
  assert.equal(report.methodSha256['docs/EPI-WATER-PHANTOM-RESULTS.json'],epiDigest);
  for(const [name,hash] of Object.entries(report.methodSha256)) assert.equal(digest(read(name)),hash,name);
  assert.ok(motionLinks.plan.endsWith('/'+report.protocolCommit+'/docs/EPI-MOTION-RECOVERY-PLAN.md'));
  assert.ok(motionLinks.method.endsWith('/348fe807cda8efc4e5af9caa3673b9e22c2ddf22/scripts/epi_motion_recovery.py'));
  assert.ok(motionLinks.results.endsWith('/18460c4989a392ff4466a05a0730ae19611215f7/docs/EPI-MOTION-RECOVERY-RESULTS.md'));
  for(const path of ['web/app/js/views/epi-motion.mjs','web/lib/epi-motion.mjs'])
    assert.doesNotMatch(read(path).toString(),/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB|logRun/);
  assert.throws(()=>{report.cases[3].fit.rmsMm=0;},TypeError);
  assert.throws(()=>{report.signPairs.pop();},TypeError);
});

test('Changed bytes, source acquisition, original masks and geometry fail closed',async()=>{
  for(const text of [null,original,JSON.stringify(original),motionReportText.trimEnd(),
    motionReportText.replace('0.24138812719756306','0.24138812719756316')])
    await assert.rejects(verifiedMotion(base,text),/Inconsistent/);
  for(const mutation of [b=>b.sourceCommit='other',b=>b.files.README.sha256='a'.repeat(64),
    b=>b.mask.threshold++,b=>b.geometry.shape[3]--,b=>b.nativeQc.voxels--,b=>b.codeSha256['fmri_realign.py']='other']) {
    const changed=structuredClone(base);
    mutation(changed);
    await assert.rejects(verifiedMotion(changed),/Inconsistent/);
  }
});

test('Independent arithmetic, masks, strict thresholds, ordering and refusal denominators are enforced',()=>{
  for(const mutate of [
    r=>r.acquisitions++,r=>r.participants++,r=>r.additionalAcquisitions++,r=>r.release='1.0.2',
    r=>r.referenceIndex--,r=>r.originalProtocolCommit='other',r=>r.protocolCommit='other',
    r=>r.methodSha256['scripts/epi_motion_recovery.py']='other',r=>r.versions.numpy='other',
    r=>r.maskSha256.fit='changed',r=>r.maskSha256.measurement='other',r=>r.mask.sectorVoxels.reverse(),
    r=>r.mask.measurementVoxels++,r=>r.policy.fdRadiusMm++,r=>r.policy.tieThroughMm=0,
    r=>r.sham.fdMm=1.0001e-6,r=>r.sham.finalCorrelation=.99999,r=>r.sham.rmsMm=-1,
    r=>r.sham.imageBitwiseEqual=false,r=>r.maxErrors.fdMm=1e-10,r=>r.maxErrors.centerMm=1e-7,
    r=>r.maxErrors.trilinearIntensity=1e-6,r=>delete r.maxErrors.fittedMapMm,
    r=>r.cases.reverse(),r=>r.cases.pop(),r=>r.cases[0].fit=null,r=>r.cases[0].reason='poor-correlation',
    r=>r.cases[4].level='high',r=>r.cases[5].truthFdMm=1,r=>r.cases[6].status='refused',
    r=>r.cases[7].fit.rmsMm=NaN,r=>r.cases[8].fit.improvementMm=-.01,
    r=>r.cases[10].fit.fdMm+=.01,r=>r.cases[11].fit.fdDecision='incorrect',r=>r.cases[15].fit.aboveLimit=false,
    r=>r.cases[16].fit.offAxisFdMm=-1,r=>r.cases[17].fit.finalCorrelation=.899999,
    r=>r.cases[19].fit.initialCorrelation=1.2,r=>r.cases[21].fit.signedEstimate*=-1,
    r=>r.cases[22].command=-.019,r=>r.cases[23].axis='Y',
    r=>{for(const k of [22,23]) {r.cases[k].baselineRmsMm+=.001; r.cases[k].fit.improvementMm+=.001;}},
    r=>r.signPairs[1].absoluteSum=0,r=>r.signPairs[5].unit='rad',r=>r.signPairs.reverse(),
    r=>r.primary.fraction=.99,r=>r.primary.total--,r=>r.counts.improved--,r=>r.fdByLevel.low.unavailable++,
    r=>r.byLevelAndKind.high.rotation.refused++,r=>r.refusalReasons['poor-correlation']=1
  ]) {
    const report=structuredClone(original);
    mutate(report);
    assert.throws(()=>reconcileMotion(report,base),/Inconsistent/,String(mutate));
  }
});

test('All twelve sign pairs retain their own six rows, common scale and units',async()=>{
  const {review}=await verifiedMotion(base);
  assert.equal(review().minus.command,-.25);
  const commands=new Set();
  for(const kind of Object.keys(kinds)) for(const axis of ['X','Y','Z']) for(const level of ['low','high']) {
    const row=review(kind,axis,level), {minus,plus,pair,group}=row;
    assert.equal(group.length,6);
    assert.ok(group.every(c=>c.kind===kind&&c.level===level));
    assert.equal(minus.axis,axis);
    assert.equal(plus.axis,axis);
    assert.equal(minus.command,-plus.command);
    assert.equal(pair.absoluteSum,Math.abs(minus.fit.signedEstimate+plus.fit.signedEstimate));
    const {detail,plot,status}=motionPanels(row);
    assert.equal(plot.match(/data-motion-row=/g).length,6);
    assert.equal(plot.match(/font-weight="bold"/g).length,2);
    for(const command of group) {
      assert.ok(plot.includes('cx="'+(42+248*command.fit.rmsMm)+'"'));
      assert.ok(plot.includes('x="'+(42+248*command.baselineRmsMm-4)+'"'));
    }
    for(const cmd of [minus,plus]) {
      commands.add(cmd);
      assert.ok(detail.includes(cmd.fit.rmsMm.toFixed(5)));
      assert.ok(status.includes(cmd.fit.rmsMm.toFixed(5)));
      assert.ok(detail.includes(cmd.fit.fdMm.toFixed(5)));
      assert.ok(detail.includes(cmd.fit.offAxisFdMm.toFixed(5)));
      assert.ok(detail.includes(Math.abs(cmd.fit.signedEstimate).toFixed(6)));
    }
    assert.ok(detail.includes(pair.absoluteSum.toFixed(7)+' '+pair.unit));
    assert.ok(detail.includes(level==='low'?'at or below':'above'));
    assert.doesNotMatch(detail+status+plot,/NaN|undefined|Infinity/);
  }
  assert.equal(commands.size,24);
  assert.match(motionPanels(review('rotation','Z','high')).detail,/\+0\.014883/);
  for(const bad of [null,'constructor','__proto__',[],['X'],1,'rotation ',''])
    for(const args of [[bad],['rotation',bad],['translation','Z',bad]]) assert.throws(()=>review(...args));
  review().group.reverse();
  assert.equal(review().group[0].axis,'X');
});

test('The optional study defers verification until opened and isolates a mismatched parent or stale route',async()=>{
  const host={innerHTML:'',isConnected:true};
  const details={open:false,querySelector:()=>host};
  enableMotion(details,{...base,release:'other'});
  await details.ontoggle();
  assert.equal(host.innerHTML,'');
  details.open=true;
  await details.ontoggle();
  assert.match(host.innerHTML,/Could not verify/);
  assert.doesNotMatch(host.innerHTML,/motion-export/);
  const stale={innerHTML:'',isConnected:false};
  const previous={open:false,querySelector:()=>stale};
  enableMotion(previous,base);
  previous.open=true;
  await previous.ontoggle();
  assert.doesNotMatch(stale.innerHTML,/motion-primary|motion-export/);
});
