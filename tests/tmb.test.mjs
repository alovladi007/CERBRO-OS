import test from 'node:test';
import assert from 'node:assert/strict';
import {burdenFromEligibleCalls as calc} from '../web/lib/tmb.mjs';
const head='Tumor_Sample_Barcode\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2';
const maf=head+'\nA\tchr1\t10\t10\tG\tA\nA\t1\t10\t10\tg\ta\nA\t1\t10\t10\tG\tC';
const territory='sample,callable_mb\nA,0.8\nB,1.5';
test('retains distinct alleles, deduplicates repeated calls and includes assayed zeros',()=>{
 const r=calc(maf,territory,'panel X').samples;
 assert.deepEqual(r.map(x=>[x.duplicates,x.mutations,x.mutationsPerMb]),[[1,2,2.5],[0,0,0]]);
 assert.equal(calc(head,territory,'panel X').samples[0].mutations,0);
});
test('rejects missing, duplicate or invalid denominators and invalid calls',()=>{
 for(const d of ['sample,callable_mb\nB,2',territory+'\nA,1',territory.replace('0.8','0')])assert.throws(()=>calc(maf,d,'panel X'));
 assert.throws(()=>calc(maf.replace('chr1\t10','chr1\t-2'),territory,'panel X'));
 assert.throws(()=>calc(maf,territory,' '));
});
