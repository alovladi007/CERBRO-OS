import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {evidence as cho} from '../web/lib/cho-evidence.mjs';
import {evidence as transfer} from '../web/lib/eeg-transfer-evidence.mjs';
import {comparison} from '../web/lib/encoder-comparison.mjs';
import {recoverReferences} from '../web/lib/encoder-references.mjs';

test('four independently reconstructed reference downloads match both published evaluations',async()=>{
  const receipt=JSON.parse(await readFile(new URL('../docs/EEG-REFERENCE-REPLAY.json',import.meta.url)));
  const files=await recoverReferences();
  assert.equal(files.length,receipt.reproducedFiles);
  assert.equal(new Set(files.map(x=>x.digest)).size,4);
  for (const {publication,study,text,digest,bytes} of files) {
    assert.equal(createHash('sha256').update(text).digest('hex'),digest);
    assert.equal(receipt.referenceFiles[study][publication+'Bytes'],bytes);
    assert.equal(receipt.referenceFiles[study][publication+'Sha256'],digest);
    assert.equal(comparison.runs[publication].referenceSha256[study],digest);
    assert.ok(text.endsWith('\n'));
  }
  const [full,oldCho,calculation,newCho]=files.map(x=>JSON.parse(x.text));
  for (const field of ['doi','licenseUrl','files','license']) delete full[field];
  assert.deepEqual(full,calculation);
  assert.deepEqual(newCho,oldCho);
});

test('a changed publication, comparator or probability prevents every download',async()=>{
  const runs=structuredClone(comparison.runs);
  runs.main.referenceSha256.cho=runs.workbench.referenceSha256.cho;
  await assert.rejects(recoverReferences({transfer,cho},runs));
  for (const change of [s=>s.cho.gain++,s=>s.cho.signFlipP*=10,s=>s.transfer.files++,
    s=>s.transfer.external.trials++,s=>s.cho.external.models.spatial.confusion[0][1]++]) {
    const sources=structuredClone({transfer,cho});
    change(sources);
    await assert.rejects(recoverReferences(sources));
  }
});
