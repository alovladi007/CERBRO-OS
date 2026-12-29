import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {CONNECTOME_CONTRASTS} from '../web/lib/connectome-contrasts-evidence.mjs';
import {calibrationText} from '../web/lib/connectome-calibration-evidence.mjs';
import {calibrationComparators,calibrationDigest,calibrationLinks,calibrationScopes,priorLossDigest,
  reconcileCalibration,verifiedCalibration} from '../web/lib/connectome-calibration.mjs';
import {calibrationPanels,enableCalibration} from '../web/app/js/views/connectome-calibration.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const raw=read('docs/CONNECTOME-CALIBRATION-RESULTS.json');
const source=JSON.parse(raw);
const expected=await verifiedCalibration();
const pct=x=>(x>0?'+':'')+(100*x).toFixed(3).replace('-','−')+'%';
const signed=x=>(x>0?'+':'')+x.toFixed(8).replace('-','−');
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-12);

test('publication, plan, operator, supporting methods and all 15 original loss anchors are exact',()=>{
  assert.equal(hash(raw),calibrationDigest);
  assert.equal(raw.toString(),calibrationText);
  assert.equal(raw.toString(),expected.text);
  assert.deepEqual(expected.report,source);
  assert.equal(hash(read('docs/CONNECTOME-CALIBRATION-PLAN.md')),source.planSha256);
  for(const [path,digest] of Object.entries({...source.codeSha256,...source.dependencySha256}))
    assert.equal(hash(read(path)),digest);
  assert.equal(hash(JSON.stringify(source.codeSha256)),source.codeLock);
  assert.ok(calibrationLinks.plan.includes('/'+source.protocol+'/docs/CONNECTOME-CALIBRATION-PLAN.md'));
  for(const [key,suffix] of [['results','md'],['receipt','json']])
    assert.ok(calibrationLinks[key].endsWith('/07ce5457aa033d7341e5799bcf6419c2d3a71de1/docs/CONNECTOME-CALIBRATION-RESULTS.'+suffix));
  assert.ok(calibrationLinks.operator.endsWith('/98b08c70323ac55a5ba03435b17baf51d0e15cfe/scripts/connectome_calibration.py'));
  const prior=JSON.parse(read('web/lib/connectome-evidence.mjs').toString()
    .split('export const evidence = ')[1].trim().slice(0,-1));
  const previous=prior.studies['desikan-full'].measures.cohi.forward;
  const rows=[...previous.sites,previous.overall];
  const summary=rows.map(row=>[row.baseline,row.mse,row.wrong].map(v=>Math.round(v*1e12)));
  assert.equal(hash(JSON.stringify(summary)),priorLossDigest);
  [...Object.keys(prior.sites).map(k=>source.centers[k]),source.equalCenter].forEach(({terms:t},i)=>{
    near(t.original,rows[i].mse);
    near(t.originalMismatch,rows[i].wrong);
    near(t.trainingMean,rows[i].baseline);
  });
  assert.throws(()=>{expected.report.centers['64Ch7T'].terms.original=5;},TypeError);
  assert.throws(()=>{expected.review().selected.gain95[0]=0;},TypeError);
  for(const path of ['web/lib/connectome-calibration.mjs','web/app/js/views/connectome-calibration.mjs'])
    assert.doesNotMatch(read(path).toString(),/from ['"].*\/connectome-evidence\.mjs|\bfetch\s*\(|XMLHttpRequest|indexedDB|localStorage/);
});

test('tampering with counts, energy, mismatches, signs, coverage, controls or interval arithmetic fails closed',async()=>{
  assert.equal(reconcileCalibration(source),source);
  for(const mutation of [
    r=>r.protocol='bad',r=>r.schema='v2',r=>r.codeLock='x',r=>r.license='public',r=>r.people=[],
    r=>r.runtime.numpy='x',r=>r.runtime.numericalThreads=2,r=>r.coverage.groups--,
    r=>r.coverage.pairedSessionsPerPerson[2]++,r=>r.coverage.eegBands.reverse(),
    r=>r.coverage.edges++,r=>r.coverage.localEegReferences++,r=>r.coverage.orderedComparisons--,
    r=>r.checks.generated.zeroSpread=false,r=>r.checks.heldTargetAlterations--,r=>r.checks.deletionFoldRefits++,
    r=>r.checks.pairedReaderAgreement=false,r=>r.checks.pairingDifferenceInvariant=false,
    r=>r.centers['64Ch7T'].people++,r=>r.centers['64Ch1_5T'].sessions++,r=>r.centers['64Ch3T'].targetPanels--,
    r=>r.centers['256Ch3T'].orderedComparisons*=2,r=>r.centers['256Ch3T'].terms.covariance*=-1,
    r=>r.centers['64Ch3T'].terms.calibratedMismatch+=1e-5,r=>r.centers['64Ch7T'].terms.commonCost*=-1,
    r=>r.centers['64Ch3T'].terms.trainingMean=Infinity,r=>r.centers['64Ch1_5T'].terms.panelVariance=0,
    r=>r.centers['64Ch3T'].terms.spread*=.9,r=>r.centers['64Ch3T'].terms.correctionEnergy*=.9,
    r=>r.centers['64Ch7T'].effects.originalReduction*=-1,r=>r.centers['64Ch7T'].effects.calibratedMismatchGain=0,
    r=>r.equalCenter=r.equalPerson,r=>r.equalPerson=r.equalCenter,r=>r.equalPerson.terms.calibrated=NaN,
    r=>r.design.critical=1.96,r=>r.design.standardDeviationFloor=0,r=>r.design.penalty++,
    r=>r.jackknife.originalGain.se*=-1,r=>r.jackknife.trainingMeanReduction.ci95.reverse(),
    r=>r.jackknife.calibratedMismatchGain.ci95[0]=0,r=>r.jackknife.originalReduction.se+=.00001,
    r=>r.assessment.primaryDirection='uncertain',r=>r.assessment.conditions.positiveOverTrainingMean=true,
    r=>r.assessment.conditions.positiveOverOriginal=false,r=>r.assessment.conditions.matchedBelowMismatch=false,
    r=>r.assessment.advantage=true,r=>r.files[Object.keys(r.files)[0]].md5='x',
    r=>r.dependencySha256['scripts/connectome_study.py']='0'.repeat(64)
  ]) {
    const changed=structuredClone(source);
    mutation(changed);
    assert.throws(()=>reconcileCalibration(changed));
  }
  const paired=structuredClone(CONNECTOME_CONTRASTS);
  paired.coverage.centers['64Ch3T'].people++;
  assert.throws(()=>reconcileCalibration(source,paired));
  for(const value of [null,source,expected.text.trimEnd(),expected.text+' ',expected.text.replace('Zenodo','Zonodo')])
    await assert.rejects(verifiedCalibration(value));
  for(const key of ['__proto__','constructor','bad',null,false,{},['equalCenter'],['original']]){
    assert.throws(()=>expected.review(key));
    assert.throws(()=>expected.review('equalCenter',key));
  }
});

test('compare all 18 views with the public scores without carrying pooled intervals into center estimates',()=>{
  let visits=0;
  for(const scope of Object.keys(calibrationScopes))for(const comparator of Object.keys(calibrationComparators)){
    const v=expected.review(scope,comparator);
    const r=source[scope]??source.centers[scope];
    const panels=calibrationPanels(v);
    const pooled=scope==='equalCenter';
    visits++;
    assert.equal(v.selected.gain,r.effects[comparator+'Gain']);
    assert.equal(v.selected.reduction,r.effects[comparator+'Reduction']);
    assert.equal(v.selected.reference,r.terms[comparator]);
    assert.equal(v.primary,pooled&&comparator==='trainingMean');
    assert.equal(v.selected.count.people,scope in source.centers?r.people:72);
    assert.ok(panels.summary.includes(pct(v.selected.gain)));
    assert.ok(panels.summary.includes(signed(v.selected.reduction)));
    assert.ok(panels.breakdown.includes(r.terms.panelVariance.toFixed(8)));
    assert.ok(panels.breakdown.includes(signed(r.terms.originalMismatch-r.terms.original)));
    assert.ok(panels.chart.includes('data-ccal-row="'+scope+'" aria-current="true"'));
    assert.equal(panels.chart.match(/<circle /g).length,6);
    assert.equal(panels.table.match(/<tr>/g).length,7);
    assert.match(panels.table,/tabindex="0" role="region"/);
    if(pooled){
      assert.ok(panels.summary.includes(source.jackknife[comparator+'Gain'].ci95.map(pct).join(' to ')));
      assert.ok(panels.summary.includes(source.jackknife[comparator+'Reduction'].ci95.map(signed).join(' to ')));
    }else{
      assert.equal(v.selected.gain95,null);
      assert.equal(v.selected.reduction95,null);
      assert.match(panels.status,/Point estimate only/);
      assert.doesNotMatch(panels.summary,/95%/);
    }
    assert.doesNotMatch(Object.values(panels).join(''),/NaN|Infinity|undefined|sub-[0-9]/);
  }
  assert.equal(visits,18);
  const outcomes=Object.keys(calibrationComparators).map(k=>expected.review('equalCenter',k).lowerErrors);
  assert.deepEqual(outcomes,[0,3,2]);
  const people=Object.values(source.centers).flatMap(r=>Array(r.people).fill(r.terms));
  const total=k=>people.reduce((s,row)=>s+row[k],0);
  near(expected.review('equalPerson').selected.gain,1-total('calibrated')/total('trainingMean'));
  assert.notEqual(expected.review().selected.gain,expected.review('equalPerson').selected.gain);
});

test('panel withholds invalid evidence, fails closed on invalid choices and resets by keyboard',async()=>{
  const nodes={};
  const el=id=>nodes['#ccal-'+id];
  const panel={querySelector:key=>nodes[key]??={focus(){this.focused=true;},replaceChildren(){this.innerHTML='';}}};
  await enableCalibration(panel,expected.text.trimEnd());
  assert.match(panel.innerHTML,/could not be verified/);
  assert.doesNotMatch(panel.innerHTML,/id="ccal-export"/);
  await enableCalibration(panel);
  assert.match(panel.innerHTML,/Calibration failed the primary test/);
  assert.match(panel.innerHTML,/4\.424% higher/);
  assert.ok(panel.innerHTML.includes(calibrationDigest));
  assert.match(el('summary').innerHTML,/−5\.811% to −3\.037%/);
  el('scope').value='64Ch7T';
  el('scope').onchange();
  el('comparator').value='original';
  el('comparator').onchange();
  assert.match(el('summary').innerHTML,/−0\.467%/);
  assert.equal(el('export').disabled,false);
  el('scope').value='invalid';
  el('scope').onchange();
  assert.equal(el('export').disabled,true);
  assert.equal(el('table').innerHTML,'');
  assert.equal(el('chart').innerHTML,'');
  assert.equal(el('breakdown').innerHTML,'');
  assert.doesNotMatch(el('summary').innerHTML,/0\.467%/);
  el('reset').onclick();
  assert.equal(el('scope').focused,true);
  assert.equal(el('export').disabled,false);
  assert.equal(el('scope').value,'equalCenter');
  assert.equal(el('comparator').value,'trainingMean');
  assert.match(el('summary').innerHTML,/−4\.424%/);
  assert.match(el('status').textContent,/72 people/);
});
