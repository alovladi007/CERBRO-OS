import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dallasCompleteCaseText} from '../web/lib/dallas-complete-case-evidence.mjs';
import {dallasCompleteCaseDigest,dallasCompleteCaseLinks,dallasScenario,
  reconcileDallasCompleteCase,verifiedDallasCompleteCase} from '../web/lib/dallas-complete-case.mjs';
import {dallasSensitivityPanel} from '../web/app/js/views/dallas-forecast.mjs';

const file=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const raw=file('docs/DALLAS-COMPLETE-CASE-RESULTS.json');
const prior=file('docs/DALLAS-FORECAST-RESULTS.json');
const source=JSON.parse(raw), original=JSON.parse(prior);
const near=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps);
const fixed=(v,n)=>(v>0?'+':'')+v.toFixed(n).replace('-','−');
const interval=(x,n)=>x.map(v=>fixed(v,n)).join(' to ');

test('Dallas sensitivity verifies both exact report bytes, source correction and publication paths',async()=>{
  const d=await verifiedDallasCompleteCase();
  assert.equal(dallasCompleteCaseText,raw.toString());
  assert.equal(d.text,raw.toString());
  assert.equal(dallasCompleteCaseDigest,hash(raw));
  assert.equal(d.report.baseline.sha256,hash(prior));
  assert.equal(d.report.protocol.sha256,hash(file('docs/DALLAS-COMPLETE-CASE-PLAN.md')));
  for(const [path,digest] of Object.entries(d.report.codeSha256)) assert.equal(hash(file(path)),digest);
  const suffixes={paper:'RESULTS.md',aggregate:'RESULTS.json',plan:'PLAN.md'};
  for(const [id,path] of Object.entries(dallasCompleteCaseLinks))
    assert.ok(path.endsWith('/2f63fa693e0e43ff8e03b0f192b864b368c40437/docs/DALLAS-COMPLETE-CASE-'+suffixes[id]));
  assert.equal(d.report.source.originalLinkedForecasts,'blocked');
  assert.deepEqual(d.report.source.correction,original.source.correction);
  assert.throws(()=>{d.report.outcomes.C.tipping.averageAtTie=1;},TypeError);
  for(const k of ['__proto__','joint','H ',null,[],['H'],{},2]) assert.throws(()=>d.review(k));
  for(const value of [null,{},d.text.trimEnd(),d.text+' ',d.text.replace('0.2836','0.2837')])
    await assert.rejects(verifiedDallasCompleteCase(value));
  await assert.rejects(verifiedDallasCompleteCase(d.text,prior.toString().trimEnd()));
});

test('Dallas sensitivity rejects inconsistent denominators, pairs, intervals, disclosure grids and thresholds',()=>{
  assert.equal(reconcileDallasCompleteCase(source,original),source);
  for(const mutation of [
    r=>r.issued--,r=>r.common++,r=>r.outcomes.H.missing++,r=>r.outcomes.C.observed--,
    r=>r.design.left='sameMeasure',r=>r.design.bootstrap.seed++,r=>r.design.bootstrap.refit=false,
    r=>r.design.bootstrap.pairedAcrossOutcomes=false,r=>r.design.bootstrap.percentiles.reverse(),
    r=>r.source.originalLinkedForecasts='scored',r=>r.source.correction.doi=r.source.original.doi,
    r=>r.baseline.sha256='0'.repeat(64),r=>r.outcomes.H.unit='words',
    r=>r.outcomes.C.publishedBounds[1]+=.001,r=>r.outcomes.H.publishedDifference*=-1,
    r=>r.outcomes.H.grid=.1,r=>r.outcomes.C.commonRange[0]-=.05,
    r=>r.outcomes.H.shiftRange[0]-=.01,r=>r.outcomes.C.commonCI95.reverse(),
    r=>r.outcomes.H.shiftCI95[1]+=.0001,r=>r.outcomes.H.commonEstimate=0,
    r=>r.outcomes.H.tipping.status='boundary-tie',r=>r.outcomes.C.tipping.averageAtTie+=.0001,
    r=>r.outcomes.C.tipping.missingEnvelope[0]-=.0001,r=>r.outcomes.H.tipping.zeroWidth=true
  ]) {
    const altered=structuredClone(source);
    mutation(altered);
    assert.throws(()=>reconcileDallasCompleteCase(altered,original));
  }
});

test('Dallas generated scenarios preserve unequal group weighting, direction and zero-width bounds',()=>{
  const row={observed:6,missing:2,publishedDifference:-1,publishedBounds:[-1.75,.25]};
  assert.deepEqual(dallasScenario(row,0),{percent:0,overall:-.75,assumption:0});
  assert.deepEqual(dallasScenario(row,75),{percent:75,overall:0,assumption:3});
  assert.deepEqual(dallasScenario(row,-100),{percent:-100,overall:-1.75,assumption:-4});
  assert.deepEqual(dallasScenario(row,100),{percent:100,overall:.25,assumption:4});
  const reversed={...row,publishedDifference:1,publishedBounds:[-.25,1.75]};
  assert.equal(dallasScenario(reversed,-75).overall,0);
  const pinned={...row,publishedBounds:[-.75,-.75]};
  for(const v of [-100,0,100]) assert.equal(dallasScenario(pinned,v).overall,-.75);
  for(const value of [-101,101,NaN,Infinity,1.1,[],null,'0']) assert.throws(()=>dallasScenario(row,value));
  for(const wrong of [{observed:0},{missing:0},{publishedBounds:[1,0]},{publishedBounds:[-1,2]},
    {publishedDifference:'-1'},{publishedBounds:[-Infinity,Infinity]}])
    assert.throws(()=>dallasScenario({...row,...wrong},1));
});

test('Dallas scenarios retain every known observation, hit both original bounds and show no unbinned estimates',async()=>{
  const report=await verifiedDallasCompleteCase();
  for(const key of ['C','H']) {
    const r=report.review(key), o=r.outcome;
    const row=original.outcomes[key].contrasts.find(pair=>pair.left==='bothMeasures'&&pair.right==='persistence');
    const html=dallasSensitivityPanel(r);
    assert.equal(r.common,67);
    assert.ok(html.includes('Among all '+o.observed+' observed outcomes'));
    assert.ok(html.includes('the '+o.missing+' missing outcomes'));
    for(const x of [o.commonRange,o.commonCI95,o.shiftRange,o.shiftCI95]) assert.ok(html.includes(interval(x,2)));
    assert.ok(html.includes(fixed(o.tipping.averageAtTie,4)));
    assert.ok(html.includes(interval(row.fullGroupBounds,5)));
    assert.doesNotMatch(html,/NaN|undefined|Infinity|sub-[0-9]/);
    assert.equal(r.scenario(-100).overall,row.fullGroupBounds[0]);
    assert.equal(r.scenario(100).overall,row.fullGroupBounds[1]);
    near(r.scenario(0).overall,row.delta*o.observed/108);
    const threshold=-o.observed*row.delta/o.missing;
    near(threshold,o.tipping.averageAtTie,.000051);
    let previous=-Infinity;
    for(let percent=-100;percent<=100;percent++) {
      const {overall,assumption}=r.scenario(percent);
      assert.ok(overall>previous);
      previous=overall;
      near(overall,(o.observed*row.delta+o.missing*assumption)/108);
      assert.equal(overall>0,assumption>threshold);
      near(assumption,percent*o.tipping.missingEnvelope[1]/100,.000051);
    }
    assert.equal(report.text,raw.toString());
  }
});
