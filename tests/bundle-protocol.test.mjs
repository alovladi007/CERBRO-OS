import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../web/app/js/provenance.mjs';
import {compareBundleProtocol} from '../web/lib/bundle-protocol.mjs';
import {serializeBundle,makeProjectBundle} from '../web/lib/project-bundle.mjs';
import {makeAssessment,compareAssessments} from '../web/lib/bundle-assessment.mjs';
import {publicComparison} from '../web/lib/public-comparison.mjs';
import {protocolOf} from '../web/lib/review-project.mjs';
import {fieldsFor,TEMPLATES} from '../web/lib/protocol-fields.mjs';
import {createReviewKey,reviewKeyId,issueProtocolRequest,decideProtocol,
  PROTOCOL_DECISIONS} from '../web/lib/signed-review.mjs';
import {SIGNOFF_LIMIT} from '../web/lib/protocol-signoff.mjs';

const sender=await createReviewKey(),reader=await createReviewKey();
const author=await reviewKeyId(sender),reviewer=await reviewKeyId(reader),pins={author,reviewer};
const other=await reviewKeyId(await createReviewKey());
const protocol={title:'Channel audit',version:2,template:'review',question:'How many swaps were recovered?',
  analysis:'Review the comparator.',selection:'Two readers',hypothesis:''};
const reason='This is a text decision only.';
const encode=x=>new TextEncoder().encode(x);
async function decision(draft=protocol,verdict='endorse') {
  const request=await issueProtocolRequest(sender,protocolOf(draft,fieldsFor(draft)),reviewer);
  return encode(JSON.stringify(await decideProtocol(reader,request,{author,verdict,reason})));
}
async function report(draft=protocol,variant='imagery') {
  const m=await publicComparison({study:'routing',variant});
  const run=await createRun('public-comparison',m.input,m.result,{methodVersion:m.methodVersion,resultData:m});
  const object=await makeProjectBundle({protocols:[draft],papers:[],runs:[run]},
    {protocol:0,papers:[],doi:'10.13026/C28G6P',runs:[0],record:{
      limitations:'Injected faults.',failures:'None reported.',exclusions:'Other sessions omitted.',
      edits:'No changes.',instructions:'Review aggregate counts.'}});
  return {raw:serializeBundle(object),expected:object.sha256,object};
}
const original=await report(), answer=await decision();
const read=(file=answer,record=original,keys=pins)=>compareBundleProtocol(record.raw,record.expected,file,keys);

test('Exact signed labels and numbered sections are restored for each template including omitted blanks',async()=>{
  for (const template of Object.keys(TEMPLATES)) {
    const fields=Object.fromEntries(fieldsFor({template}).map(([key],i)=>[key,i%2===0?'':'Text for '+key]));
    const draft={...fields,title:'Study title',template,version:17};
    const r=await report(draft);
    const out=await read(await decision(draft),r);
    assert.equal(out.matches,true);
    assert.equal(out.version,17);
    assert.equal(out.textSha256,out.signedTextSha256);
    assert.notEqual(out.textSha256,r.object.payload.protocolSha256);
    assert.equal(out.bundleSha256,r.expected);
    assert.doesNotMatch(JSON.stringify(out),/Study title|Text for|publicKey|signature/);
  }
});

test('Endorsement, requested edits and declines stay distinct from run assessments',async()=>{
  for (const verdict of Object.keys(PROTOCOL_DECISIONS)) {
    const out=await read(await decision(protocol,verdict));
    assert.equal(out.matches,true);
    assert.equal(out.verdict,verdict);
    assert.equal(out.reason,reason);
    assert.equal(Object.hasOwn(out,'runs'),false);
    assert.equal(Object.hasOwn(out,'assessment'),false);
  }
});

test('Different text or version does not disclose a decision as applicable',async()=>{
  for (const change of [{version:1},{version:3},{analysis:'A revised method.'},
      {template:'generic'},{selection:'One reader'},{title:'Another title'}]) {
    const out=await read(await decision({...protocol,...change}));
    assert.equal(out.matches,false);
    assert.notEqual(out.textSha256,out.signedTextSha256);
    assert.equal(Object.hasOwn(out,'reason'),false);
    assert.equal(Object.hasOwn(out,'verdict'),false);
  }
});

test('Bundle normalization never silently changes the text being endorsed',async()=>{
  for (const analysis of ['  Exact text','Exact text  ','Exact\r\ntext','re\u0301sultat','   ']) {
    const draft={...protocol,analysis};
    const bundle=await report(draft);
    const checked=await read(await decision(draft),bundle);
    assert.equal(checked.matches,false);
    const corrected=await decision(bundle.object.payload.protocol);
    assert.equal((await read(corrected,bundle)).matches,true);
  }
});

test('The same protocol can accompany a different run but its earlier calculation assessment cannot',async()=>{
  const newer=await report(protocol,'movement');
  assert.notEqual(newer.expected,original.expected);
  const assessment=await makeAssessment(reader,original.raw,original.expected,['checked']);
  const result=await read(answer,newer);
  assert.equal(result.matches,true);
  await assert.rejects(compareAssessments(newer.raw,newer.expected,[assessment]),/different evidence/);
  await assert.rejects(read(encode(assessment.raw)));
  await assert.rejects(compareAssessments(original.raw,original.expected,[{raw:new TextDecoder().decode(answer),reviewer}]));
});

test('Verification requires a separate trusted bundle digest and both distinct trusted key pins',async()=>{
  for (const expected of [undefined,'','a'.repeat(63),'a'.repeat(64),original.expected.toUpperCase()])
    await assert.rejects(read(answer,{...original,expected}));
  for (const keys of [{},{author,reviewer:author},{author:other,reviewer},{author,reviewer:other},
    {author:reviewer,reviewer:author}]) await assert.rejects(read(answer,original,keys));
  await assert.rejects(read(answer,{...original,raw:original.raw.replace('Two readers','One reader')}));
});

test('Malformed, oversized or modified decisions fail without a partial decision',async()=>{
  for (const file of [new Uint8Array(),new Uint8Array([255]),new Uint8Array(SIGNOFF_LIMIT+1),
      encode('{"a":1}'),encode(new TextDecoder().decode(answer).replace(reason,'New reason')),
      encode(new TextDecoder().decode(answer).replace('Two readers','One reader'))]) {
    await assert.rejects(read(file));
  }
});

test('Snapshots are taken before asynchronous replay or verification',async()=>{
  const raw=encode(original.raw),bytes=answer.slice(),keys={...pins};
  const pending=compareBundleProtocol(raw,original.expected,bytes,keys);
  raw.fill(0); bytes.fill(0); keys.reviewer=other;
  assert.equal((await pending).verdict,'endorse');
});
