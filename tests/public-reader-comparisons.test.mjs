import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {readerComparisons,computeReaderComparison} from '../web/lib/public-reader-comparisons.mjs';

const hash=async file=>createHash('sha256').update(await readFile(new URL('../docs/'+file,import.meta.url))).digest('hex');
const check=ok=>assert.ok(ok);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-11,a+' differs from '+b);
const helpers={
  check,near,
  row(label,numerator,denominator=null,scale=1) {
    // These are published means. No artificial participant denominator is needed.
    assert.equal(denominator,null);
    return {label,numerator,scale,value:numerator*scale};
  },
  contrast(digest,scope,metric,type,first,second,expected) {
    const effect=second.value-first.value;
    near(effect,expected);
    return {digest,scope,metric,type,first,second,effect};
  }
};
const compute=(study,variant)=>computeReaderComparison({study,variant},helpers);

test('all nine recording-weighted dissent contrasts use percentage points and the exact public report',async()=>{
  const source=readerComparisons.readerBudget;
  assert.equal(source.route,'neonatal-agreement');
  assert.equal(source.source[4],'https://doi.org/10.5281/zenodo.4940267');
  const digest=await hash('NEONATAL-REVIEW-RESULTS.json');
  const reference=[
    ['matched5',5.569838286418],['uniform5',7.610126198152],['reverse5',5.577777664823],
    ['matched10',4.238893486442],['uniform10',5.733533436262],['reverse10',4.391134452499],
    ['matched20',2.657590916493],['uniform20',3.690697673574],['reverse20',2.884179314999]
  ];
  assert.deepEqual(Object.keys(source.variants),reference.map(x=>x[0]));
  assert.deepEqual(reference.filter(([id])=>source.variants[id].includes('primary')).map(x=>x[0]),['matched10']);
  for(const [id,effect] of reference) {
    const r=await compute('readerBudget',id);
    assert.equal(r.digest,digest);
    assert.equal(r.type,'difference');
    assert.equal(r.scope,'79 recordings · '+id.match(/\d+/)[0]+'% review budget');
    assert.equal(r.first.scale,100);
    assert.equal(r.second.scale,100);
    near(r.effect,effect);
    if(id==='matched10') {
      near(r.first.value,5.197180033075);
      near(r.second.value,9.436073519517);
      assert.notEqual(r.second.value,100*9780.816262918308/113930.9);
    }
  }
});

test('Cork extrema use the recorded mean and only the uniform means support the shuffle comparison',async()=>{
  const source=readerComparisons.corkChoices;
  assert.equal(source.route,'cork-continuity');
  assert.equal(source.source[4],'https://doi.org/10.5281/zenodo.7477575');
  assert.deepEqual(Object.keys(source.variants),['minimum','uniform','maximum']);
  const digest=await hash('CORK-HOUR-CHOICE-RESULTS.json');
  // Convert the reported complete-hour extrema and the uniformly weighted means
  // independently to counts on the 960 and 11,520 denominator grids.
  const recorded=12608/11520, shuffled=275/11520;
  for(const [variant,before,after,delta] of [
    ['minimum',recorded,767/960,-3404],['uniform',shuffled,recorded,12333],['maximum',recorded,1377/960,3916]
  ]) {
    const r=await compute('corkChoices',variant);
    assert.equal(r.digest,digest);
    assert.equal(r.type,'pairs');
    assert.equal(r.scope,'16 paired infants · 32 hours per choice');
    assert.equal(r.first.label.includes('Shuffled'),variant==='uniform');
    assert.equal(r.second.label.includes('Shuffled'),false);
    near(r.first.value,before);
    near(r.second.value,after);
    near(r.effect,delta/11520);
  }
});

test('only predeclared projections are selectable and the study catalog is immutable',async()=>{
  assert.deepEqual(Object.keys(readerComparisons),['readerBudget','corkChoices']);
  assert.throws(()=>{readerComparisons.corkChoices.variants.lower='Invalid';},TypeError);
  assert.throws(()=>{readerComparisons.readerBudget.source[0]='Changed';},TypeError);
  for(const request of [null,{},[],{study:'constructor',variant:'toString'},
    {study:'readerBudget',variant:'__proto__'},{study:'readerBudget',variant:'matched15'},
    {study:'readerBudget',variant:['matched10']},{study:'corkChoices',variant:'shuffledMinimum'},
    {study:'corkChoices',variant:'minimum',file:'other'},{study:'readerBudget',variant:'maximum'}])
    await assert.rejects(computeReaderComparison(request,helpers));
});
