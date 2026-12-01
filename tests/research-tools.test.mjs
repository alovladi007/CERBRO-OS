import test from 'node:test';
import assert from 'node:assert/strict';
import { pairedScreen,eventEffects,benefitIntervals,mutationLandscape } from '../web/lib/research-tools.mjs';
test('agreement ignores unpaired votes and preserves undefined kappa',()=>{
  assert.equal(pairedScreen([{first:'include',second:'include'}]).kappa,null);
  const rows=[['include','include'],['exclude','exclude'],['include','exclude'],['exclude','include'],['include','']].map(([first,second])=>({first,second}));
  assert.deepEqual(pairedScreen(rows),{paired:4,agreements:2,conflicts:2,kappa:0});
});
test('absolute effects preserve direction and undefined ratios',()=>{
  assert.equal(eventEffects(1,10,3,10).numberNeeded,5);
  assert.equal(eventEffects(1,10,0,10).riskRatio,null);
  assert.throws(()=>eventEffects(3,2,1,2));
});
test('bootstrap matches analytic null and deterministic resampling',()=>{
  const rows=benefitIntervals([0,1],[0,0],[.5]);
  assert.equal(rows[0].lower,0);assert.equal(rows[0].upper,0);
  const run=()=>benefitIntervals([0,1],[0,1],[.5]);
  assert.deepEqual(run(),run());assert.equal(run()[0].model,.5);
});
test('MAF counts distinct observed samples and preserves classifications',()=>{
  const matrix=mutationLandscape('#version\nHugo_Symbol\tTumor_Sample_Barcode\tVariant_Classification\nTP53\tA\tMissense\nTP53\tA\tNonsense\nTP53\tB\tMissense');
  assert.equal(matrix.genes[0].sampleCount,2);assert.deepEqual(matrix.genes[0].calls.A,['Missense','Nonsense']);
});
