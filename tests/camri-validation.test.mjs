import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

import {camriValidationText,bidsToolchainText} from '../web/lib/camri-validation-evidence.mjs';
import {bidsToolchainDigest,camriProcess,camriValidationDigest,verifiedCamriValidation}
  from '../web/lib/camri-validation.mjs';

const hash=data=>createHash('sha256').update(data).digest('hex');
const bytes=file=>readFile(new URL('../docs/'+file,import.meta.url));

test('CAMRI and software reports retain exact published bytes and cross-linked SHA-256',async()=>{
  const evidence=await verifiedCamriValidation();
  for(const [file,text,digest] of [
    ['CAMRI-VALIDATION.json',evidence.validationText,camriValidationDigest],
    ['BIDS-TOOLCHAIN.json',evidence.toolchainText,bidsToolchainDigest],
  ]) {
    const raw=await bytes(file);
    assert.deepEqual(Buffer.from(text),raw);
    assert.equal(hash(raw),digest);
    assert.ok(text.endsWith('\n'));
    assert.doesNotMatch(text,/sub-|\.nii|\.gz|\/workspace|\/tmp|\/home|location|patient|subjectId|participantRows/i);
  }
  assert.equal(evidence.validation.planSha256,hash(await bytes('CAMRI-VALIDATION-PLAN.md')));
  assert.equal(evidence.toolchain.validationReceiptSha256,camriValidationDigest);
  assert.deepEqual(evidence.validation,JSON.parse(camriValidationText));
  assert.deepEqual(evidence.toolchain,JSON.parse(bidsToolchainText));
});

test('two passes cover identical files and warn per process without double counting',async()=>{
  const evidence=await verifiedCamriValidation();
  const {coverage:c,independentStructure:h}=evidence.validation;
  assert.equal(c.subjectCodes*c.sessionLabels,c.images);
  assert.equal(c.bytes,23343133);
  assert.equal(c.images+evidence.metadataFiles,c.files);
  assert.equal(c.images,h.gzipValid);
  assert.equal(c.images,h.nifti1+h.nifti2);
  assert.deepEqual(evidence.warnings.map(row=>row.count),[640,3,1]);
  assert.equal(evidence.warningTotal,644);
  for(const [choice,millis,peak] of [['first',4662.012,134160],['second',2426.841,138632]]) {
    const summary=camriProcess(evidence,choice);
    assert.equal(summary.releaseFiles,66);
    assert.equal(summary.releaseWarnings,644);
    assert.equal(summary.exitCode,0);
    assert.equal(summary.wallMillis,millis);
    assert.equal(summary.peakKiB,peak);
    assert.equal(summary.generated,false);
  }
});

test('damaged header control is a failure outside all source file counts',async()=>{
  const evidence=await verifiedCamriValidation();
  const control=camriProcess(evidence,'damaged');
  assert.equal(control.exitCode,16);
  assert.equal(control.headerErrors,1);
  assert.equal(control.releaseFiles,0);
  assert.equal(control.releaseWarnings,null);
  assert.equal(control.generated,true);
  assert.equal(control.wallMillis,2300.399);
  for(const choice of [0,'first ','control','__proto__',['first'],null]) assert.throws(()=>camriProcess(evidence,choice));
});

test('software audit preserves version disagreement, partial source verification and explicit holds',async()=>{
  const {validation:v,toolchain:t}=await verifiedCamriValidation();
  const s=t.embeddedSchema;
  assert.equal(s.bidsVersion,'1.11.2');
  assert.equal(s.dataDeclaredVersion,'1.0.1');
  assert.equal(s.version,'2.0.1');
  assert.equal(s.declaredVersionMatches,false);
  assert.equal(v.validator.schemaBidsVersion,s.bidsVersion);
  assert.equal(v.validator.denoSha256,t.nativeRuntime.executableSha256);
  assert.equal(v.validator.scriptSha256,t.distribution.scriptSha256);
  assert.equal(v.validator.wheelSha256,t.distribution.wheelSha256);
  assert.equal(t.distribution.mappedProjectFilesMatched,53);
  assert.equal(t.embeddedSchema.decimalSpellingsNormalized,1);
  assert.equal(t.independentlyRebuilt,false);
  assert.equal(t.invokedValidation,false);
  assert.equal(t.processingCleared,false);
  assert.equal(v.processingCleared,false);
  assert.equal(v.source.publisherSha256,false);
});

test('neither report can be substituted, altered or mutated in a verified snapshot',async()=>{
  for(const [left,right] of [
    [camriValidationText.trimEnd(),bidsToolchainText],
    [camriValidationText,bidsToolchainText+' '],
    [camriValidationText.replace('640','639'),bidsToolchainText],
    [camriValidationText,bidsToolchainText.replace('1.11.2','1.0.1')],
    [camriValidationText.replace('"processingCleared": false','"processingCleared": true'),bidsToolchainText],
    [bidsToolchainText,camriValidationText],
    [null,bidsToolchainText],['x'.repeat(17000),bidsToolchainText],
  ]) await assert.rejects(verifiedCamriValidation(left,right),/Inconsistent CAMRI evidence/);
  const evidence=await verifiedCamriValidation();
  assert.throws(()=>{evidence.validation.validator.runs[0].exitCode=16;},TypeError);
  assert.throws(()=>{evidence.warnings[0].count=0;},TypeError);
  assert.throws(()=>{evidence.toolchain.processingCleared=true;},TypeError);
});
