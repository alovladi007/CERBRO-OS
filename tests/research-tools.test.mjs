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

test('protein sites count distinct samples within each transcript and preserve unmapped calls',()=>{
  const head='Hugo_Symbol\tTumor_Sample_Barcode\tVariant_Classification\tTranscript_ID\tProtein_position';
  const data=mutationLandscape([head,...[['S1','T1','12/100'],['S1','T1','12'],['S2','T1','12'],['S2','T2','12'],['S3','T1','12-15'],['S4','','20']].map(r=>['G',r[0],'Missense',r[1],r[2]].join('\t'))].join('\n'));
  assert.equal(data.genes[0].sampleCount,4);assert.equal(data.unmappedRows,2);
  assert.deepEqual(data.proteinGroups.map(g=>[g.transcript,g.sites]),[['T1',[{position:12,sampleCount:2}]],['T2',[{position:12,sampleCount:1}]]]);
});
