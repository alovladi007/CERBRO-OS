import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { evidence } from '../web/lib/eegmmidb-evidence.mjs';
import { trainingSet, preprocess, extract, matches, reproduce, classify } from '../web/lib/eegmmidb.mjs';

test('Browser training split matches the 64 frozen Python assignments',async () => {
  const people = await trainingSet();
  assert.equal(people.size,64);
  assert.equal(createHash('sha256').update([...people].sort().join('')).digest('hex'),
    'be8cb28d5c6b6bcd8a80edb13fc83ece1c69c6cd2e09701e7208a5f529689f3e');
});

test('Hann FIR boundaries, common reference and spectral features match SciPy fixture', () => {
  const wave = fn => Float64Array.from({length:9600},(_,i)=>fn(2*Math.PI*i/160,i));
  const average = wave(t=>15*Math.sin(60*t));
  const raw = [9,10,11,12].map(f=>wave((t,i)=>average[i]+10*Math.sin(f*t)+4*Math.cos(6*t)+7*Math.sin(19*t)));
  const filtered = preprocess({raw,average});
  const expected = [6.064537428006286,9.500125059604974,-5.450910743847272,12.020826704151332,11.899142950207558,-5.901273054883756];
  [0,1,150,500,9500,9599].forEach((k,i)=>assert.ok(Math.abs(filtered[0][k]-expected[i])<1e-8));
  const row=extract(filtered);
  assert.equal(row.kept,30);
  const values = [0.9030817620814725,0.903081762081472,0.9030817620814742,0.9030817620814678,
    1.698971485313114,1.6989690606113188,1.6989706086059204,1.6989696012250801,
    1.38916597337797,1.3891659733779695,1.3891659733779702,1.389165973377978];
  values.forEach((v,i)=>assert.ok(Math.abs(row.spectral[i]-v)<1e-9));
  filtered[0].fill(0,0,7*320);
  assert.deepEqual(extract(filtered),{kept:23});
});

test('Prediction order, tied classification and evidence comparisons are explicit', () => {
  const open={x:[-2]}, closed={x:[2]};
  assert.deepEqual(classify([[open,closed]],[[closed,open]],'x'),{confusion:[[0,1],[1,0]],neither:1,one:0,both:0});
  assert.equal(classify([[open,open]],[[closed,open]],'x').one,1);
  const report=structuredClone(evidence);
  assert.ok(matches(report,evidence));
  report.models.spectral.both++;
  assert.ok(!matches(report,evidence));
  assert.equal(evidence.status,'exploratory');
  assert.equal(evidence.test+evidence.train+evidence.shortPairs+evidence.rejectedPairs,109);
});

test('Missing files and untrusted checksum index are refused before reading signals',async () => {
  await assert.rejects(reproduce([]), /218/);
  const inputs=Array.from({length:109},(_,i)=>[1,2].map(r=>({name:'S'+String(i+1).padStart(3,'0')+'R0'+r+'.edf'}))).flat();
  await assert.rejects(reproduce([...inputs,{name:'SHA256SUMS.txt',size:10,arrayBuffer:()=>new ArrayBuffer(10)}]),/checksum/);
});
