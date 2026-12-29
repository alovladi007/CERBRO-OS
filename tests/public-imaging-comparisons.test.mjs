import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {computeImagingComparison,imagingComparisons} from '../web/lib/public-imaging-comparisons.mjs';

const read=name=>readFileSync(new URL('../docs/'+name+'-RESULTS.json',import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const centerRaw=read('CONNECTOME-CALIBRATION'),timingRaw=read('DALLAS-TIMING');
const centers=JSON.parse(centerRaw),timing=JSON.parse(timingRaw);
const check=(ok,message)=>assert.ok(ok,message);
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-11,a+' versus '+b);
const row=(label,numerator,denominator=null,scale=1)=>({label,numerator,denominator,scale,
  value:numerator*scale/(denominator??1)});
function contrast(digest,scope,metric,type,first,second,expected) {
  assert.ok(['reduction','C','H'].includes(type));
  const effect=type==='reduction'?100*(1-second.value/first.value):second.value-first.value;
  near(effect,expected);
  return {digest,scope,metric,type,first,second,effect};
}
const helpers={row,contrast,check,near};
const choices=Object.entries(imagingComparisons).flatMap(([study,group])=>
  Object.keys(group.variants).map(variant=>({study,variant})));
const run=input=>computeImagingComparison(input,helpers);

test('the two immutable menus expose only the twelve supported arithmetic recipes in fixed order',async()=>{
  assert.deepEqual(Object.keys(imagingComparisons),['centerCalibration','visitTiming']);
  const {centerCalibration:calibration,visitTiming:visits}=imagingComparisons;
  assert.deepEqual(Object.keys(calibration.variants),['mean','original','mismatch','peopleMean','peopleOriginal','peopleMismatch']);
  assert.deepEqual(Object.keys(visits.variants),['Hmatch','Hdistribution','Htotal','Cmatch','Cdistribution','Ctotal']);
  assert.equal(calibration.source[4],'https://doi.org/'+centers.doi);
  assert.equal(calibration.source[3],centers.license);
  assert.equal(calibration.route,'connectome-contrasts');
  assert.equal(visits.source[4],'https://doi.org/'+timing.source.original.doi);
  assert.equal(visits.source[1],'1.3.0 with 1.2.0 recall');
  assert.equal(visits.route,'dallas-forecast');
  assert.equal(visits.source[3],'CC0 1.0');
  assert.match(calibration.limits,/mismatch interval includes zero/);
  assert.match(calibration.limits,/every center lost to the training mean/);
  assert.match(visits.limits,/hindsight/);
  assert.match(visits.limits,/matching includes zero/);
  assert.match(visits.limits,/0\.000001/);
  assert.throws(()=>{calibration.source[0]='other';},TypeError);
  assert.throws(()=>{visits.variants.Cmatch='new';},TypeError);
  const expected=[-4.423840151287,8.709793654514,0.370016696345,-5.539946533511,11.012579114882,0.584667031764,
    -0.002582000000,0.003077000000,0.000495000000,-0.020156000000,0.097533000000,0.077377000000];
  for(const [i,input] of choices.entries()){
    const computed=await run(input);
    near(computed.effect,expected[i]);
    assert.equal(computed.digest,digest(i<6?centerRaw:timingRaw));
    for(const value of [computed.first,computed.second]){
      assert.equal(value.denominator,null);
      assert.equal(value.scale,1);
      assert.equal(value.value,value.numerator);
    }
    assert.doesNotMatch(JSON.stringify(computed),/undefined|NaN|Infinity|sub-[0-9]/);
  }
});

test('rebuild each calibrated MSE from prior errors and finite panels, then pool before division',async()=>{
  const groups=Object.values(centers.centers);
  for(const [i,input] of choices.slice(0,6).entries()){
    const equalPeople=i>=3;
    const records=groups.flatMap(({terms:t,people:n})=>{
      const correction=n/(n-1)*1.25*t.spread;
      const mismatch=t.trainingMean+correction;
      const calibrated=mismatch-(t.originalMismatch-t.original);
      const baseline=[t.trainingMean,t.original,mismatch][i%3];
      return Array(equalPeople?n:1).fill({calibrated,baseline});
    });
    const mean=fn=>records.reduce((sum,item)=>sum+fn(item),0)/records.length;
    const a=mean(v=>v.baseline),b=mean(v=>v.calibrated);
    const result=await run(input);
    near(result.first.value,a);
    near(result.second.value,b);
    near(result.effect,100*(a-b)/a);
    assert.ok(Math.abs(result.effect-mean(v=>100*(1-v.calibrated/v.baseline)))>1e-6);
    assert.equal(result.type,'reduction');
    assert.match(result.scope,/4 groups · 72 people · 121 sessions/);
    if(equalPeople) {
      assert.match(result.scope,/Equal people.*Descriptive point estimate/);
      assert.doesNotMatch(result.scope,/95%/);
    } else {
      assert.match(result.scope,/Equal centers.*95% interval/);
      assert.ok(result.scope.includes(['−5.811% to −3.037%','+5.316% to +12.103%','−0.805% to +1.545%'][i]));
    }
  }
});

test('timing controls use separate outcome denominators and exact six-place arms, keeping the paired estimate visible',async()=>{
  const common=JSON.parse(read('DALLAS-COMPLETE-CASE'));
  const original=JSON.parse(read('DALLAS-FORECAST'));
  assert.equal(digest(read('DALLAS-COMPLETE-CASE')),timing.commonReportSha256);
  assert.equal(digest(read('DALLAS-FORECAST')),timing.originalReportSha256);
  const differences=[];
  for(const [i,input] of choices.slice(6).entries()){
    const key=i<3?'H':'C',entry=timing.outcomes[key];
    const {issued,own,mismatched}=entry.lossMinusPersistence;
    const [a,b,paired]=[[mismatched,own,'ownMinusMismatched'],[issued,mismatched,'mismatchedMinusIssued'],
      [issued,own,'ownMinusIssued']][i%3];
    const actual=await run(input);
    assert.equal(actual.first.value,a);
    assert.equal(actual.second.value,b);
    assert.equal(actual.effect,b-a);
    assert.equal(actual.type,key);
    assert.equal(actual.metric,'Mean absolute error minus persistence');
    assert.equal(entry.observed,original.outcomes[key].observed);
    assert.ok(entry.observed>common.common);
    assert.ok(actual.scope.includes(entry.observed+' of 108 held-out people'));
    assert.ok(actual.scope.includes(entry.observed*(entry.observed-1)+' dependent pairs'));
    assert.equal(issued,Number(common.outcomes[key].publishedDifference.toFixed(6)));
    const published=entry.contrasts[paired];
    assert.ok(actual.scope.includes(published.difference.toFixed(6).replace('-','−')));
    for(const endpoint of published.ci95)assert.ok(actual.scope.includes(endpoint.toFixed(6).replace('-','−')));
    if(Math.abs(actual.effect-published.difference)>1e-11){
      near(Math.abs(actual.effect-published.difference),.000001);
      differences.push(input.variant);
    }
  }
  assert.deepEqual(differences,['Hmatch','Cdistribution']);
});

test('unsupported study keys, borrowed variants and extra input fail before producing a contrast',async()=>{
  let called=false;
  for(const bad of [null,[],{},Object.create(choices[0]),{...choices[0],path:'other'},
    {...choices[0],variant:'Hmatch'},{...choices[6],variant:'mismatch'},{...choices[0],study:'__proto__'},
    {...choices[6],variant:'constructor'},{...choices[0],variant:['mean']},{...choices[6],variant:'Hcommon'}]){
    await assert.rejects(computeImagingComparison(bad,{...helpers,contrast:()=>{called=true;}}));
  }
  assert.equal(called,false);
});
