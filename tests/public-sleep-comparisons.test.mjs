import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {sleepComparisons,computeSleepComparison} from '../web/lib/public-sleep-comparisons.mjs';

function receipt(name){
  const raw=readFileSync(new URL('../docs/SLEEP-'+name+'-RESULTS.json',import.meta.url));
  return {digest:createHash('sha256').update(raw).digest('hex'),report:JSON.parse(raw)};
}
const coverage=receipt('COVERAGE'),repeat=receipt('REPEATABILITY');
const near=(x,y)=>assert.ok(Number.isFinite(x) && Math.abs(x-y)<1e-11,x+' differs from '+y);
// Capture what the public calculator receives. Reference results below
// come from the separate JSON files and independently tabulated counts.
const helpers={
  near,check:assert.ok,
  row:(label,numerator,denominator=null,scale=1)=>({label,numerator,denominator,scale}),
  contrast(digest,scope,metric,type,first,second,expected){
    assert.equal(type,'difference');
    const value=r=>r.numerator/(r.denominator??1)*r.scale;
    const effect=value(second)-value(first);
    near(effect,expected);
    return {digest,scope,metric,first,second,effect};
  }
};
const run=(study,variant)=>computeSleepComparison({study,variant},helpers);
const counts=r=>[r.first,r.second].map(x=>[x.numerator,x.denominator,x.scale]);

test('only named Telemetry conditions are selectable',async()=>{
  assert.deepEqual(Object.keys(sleepComparisons),['sleepCoverage','sleepRepeat']);
  for(const entry of Object.values(sleepComparisons)){
    assert.equal(entry.route,'sleep-validation');
    assert.equal(entry.source[3],coverage.report.license);
    assert.equal(entry.source[4],'https://doi.org/'+repeat.report.doi);
    assert.throws(()=>{entry.variants.unlisted='Extra';},TypeError);
  }
  assert.deepEqual(Object.keys(sleepComparisons.sleepCoverage.variants),
    ['all','wake','stage1','stage2','deep','rem','recurrence']);
  assert.deepEqual(Object.keys(sleepComparisons.sleepRepeat.variants),['observed','lower','upper']);
  for(const args of [['constructor','all'],['sleepCoverage','__proto__'],['sleepCoverage','observed'],
    ['sleepRepeat','all'],['sleepRepeat','toString'],['sleepRepeat',['observed']],['sleepCoverage','complete']]){
    await assert.rejects(run(...args));
  }
});

test('all rated exclusions retain joint outside-limit epochs in both denominators',async()=>{
  const r=await run('sleepCoverage','all'),{audit,patterns}=coverage.report;
  assert.equal(r.digest,coverage.digest);
  assert.deepEqual(counts(r),[[417,2856,100],[2100,2856,100]]);
  assert.equal(audit.amplitude-417-2100,patterns.rated.both);
  assert.match(r.scope,/339/);
  assert.match(r.first.label,/EEG/);
  assert.match(r.second.label,/Eye/);
  near(r.effect,58.928571428571);
});

test('each stage uses a disjoint count-weighted reference of all other rated epochs',async()=>{
  for(const [key,other,nOther,removed,n,expected] of [
    ['wake',1606,38268,1250,4423,24.064643182755],
    ['stage1',2590,39038,266,3653,0.647125088462],
    ['stage2',2602,22840,254,19851,-10.112761703412],
    ['deep',2817,36276,39,6415,-7.157514653182],
    ['rem',1809,34342,1047,8349,7.272821650070]
  ]){
    const r=await run('sleepCoverage',key);
    assert.equal(r.digest,coverage.digest);
    assert.deepEqual(counts(r),[[other,nOther,100],[removed,n,100]]);
    assert.equal(other+removed,coverage.report.audit.amplitude);
    assert.equal(nOther+n,coverage.report.rated);
    near(r.effect,expected);
  }
});

test('recurrence uses smaller loss means with different-person pairs as reference',async()=>{
  const r=await run('sleepCoverage','recurrence'),x=coverage.report.recurrence;
  assert.equal(r.digest,coverage.digest);
  assert.deepEqual(counts(r),[[x.mismatchedMinimum.value,null,100],[x.matchedMinimum.value,null,100]]);
  assert.match(r.scope,/22 same-person pairs.*462 different-person pairs/);
  near(r.effect,1.119570220949);
});

test('night gaps stay in points and stage bounds subtract opposite endpoints',async()=>{
  const {observed:o,standardized:s}=repeat.report;
  assert.equal(s.nightStages-s.supportedNightStages,1);
  for(const [variant,same,other,effect] of [
    ['observed',o.matched,o.mismatched,1.032847471913],
    ['lower',s.matchedUpper,s.mismatchedLower,0.474955245391],
    ['upper',s.matchedLower,s.mismatchedUpper,2.241920519112]
  ]){
    const r=await run('sleepRepeat',variant);
    assert.equal(r.digest,repeat.digest);
    assert.match(r.first.label,/Same person/);
    assert.match(r.second.label,/Different people/);
    assert.deepEqual(counts(r),[[same.estimate,null,1],[other.estimate,null,1]]);
    near(r.effect,effect);
  }
  assert.ok(o.contrast.interval[0]<0 && o.contrast.interval[1]>0);
  assert.match(sleepComparisons.sleepRepeat.limits,/interval includes zero/);
});
