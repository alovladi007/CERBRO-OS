import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../web/app/js/provenance.mjs';
import {makeProjectBundle, serializeBundle} from '../web/lib/project-bundle.mjs';
import {publicComparison} from '../web/lib/public-comparison.mjs';
import {createReviewKey, reviewKeyId, reviewDigest, checkCalculationAssessment} from '../web/lib/signed-review.mjs';
import {makeAssessment, compareAssessments, MAX_RECEIPT, ASSESSMENTS} from '../web/lib/bundle-assessment.mjs';

async function build(version=1) {
  const project={protocols:[{version,template:'observational',title:'Private protocol title',
    question:'How many swaps were recovered?',analysis:'Read the published counts.'}],papers:[],runs:[]};
  for(const variant of ['imagery','movement']) {
    const m=await publicComparison({study:'routing',variant});
    project.runs.push(await createRun('public-comparison',m.input,m.result,{methodVersion:m.methodVersion,resultData:m}));
  }
  const bundle=await makeProjectBundle(project,{protocol:0,papers:[],doi:'10.13026/C28G6P',runs:[0,1],
    record:{limitations:'Simulated faults.',failures:'No failed replay.',edits:'No edits.',
      exclusions:'Other conditions were omitted.',instructions:'Check the comparator.'}});
  return {bundle,expected:bundle.sha256,raw:serializeBundle(bundle)};
}

test('a detached decision covers the selected bundle, study version and ordered calculations only',async()=>{
  const {raw,expected,bundle}=await build();
  const keys=await createReviewKey();
  const answers=['checked','defer'];
  const pending=makeAssessment(keys,raw,expected,answers);
  answers[0]='methods';
  const output=await pending;
  assert.equal(output.reviewer,await reviewKeyId(keys));
  assert.ok(output.raw.length<MAX_RECEIPT);
  assert.doesNotMatch(output.raw,/Private protocol title|EEGMMIDB|C28G6P|participant|movement|inputSha256|privateKey/);
  const {body}=await checkCalculationAssessment(JSON.parse(output.raw));
  assert.equal(body.bundle,expected);
  assert.equal(body.protocol,bundle.payload.protocolSha256);
  assert.deepEqual(body.runs.map(row=>row.digest),await Promise.all(bundle.payload.runs.map(reviewDigest)));
  const result=await compareAssessments(raw,expected,[{reviewer:output.reviewer,raw:new TextEncoder().encode(output.raw)}]);
  assert.equal(result.disagreementCount,null);
  assert.equal(result.followUpCount,1);
  assert.deepEqual(result.results.map(r=>r.decisions),[['checked'],['defer']]);
});

test('two different profile keys can agree on an outstanding concern or disagree, with no automatic resolution',async()=>{
  const {raw,expected}=await build();
  const a=await createReviewKey(),b=await createReviewKey();
  const first=await makeAssessment(a,raw,expected,['checked','exclusions']);
  const second=await makeAssessment(b,raw,expected,['uncertainty','exclusions']);
  const view=await compareAssessments(raw,expected,[first,second]);
  assert.equal(view.disagreementCount,1);
  assert.equal(view.followUpCount,2);
  assert.deepEqual(view.results.map(row=>row.disagreement),[true,false]);
  assert.equal(view.results[1].needsReview,true);
  await assert.rejects(compareAssessments(raw,expected,[first,first]),/different reviewer/);
  await assert.rejects(compareAssessments(raw,expected,[{...first,reviewer:second.reviewer}]),/different reviewer/);
  await assert.rejects(compareAssessments(raw,expected,[]));
  await assert.rejects(compareAssessments(raw,expected,[first,second,first]));
});

test('every decision is required, typed and bound to the independently supplied evidence digest',async()=>{
  const {raw,expected}=await build();
  const keys=await createReviewKey();
  for (const choices of [[],['checked'],['checked','checked','defer'],['notes','source'],
      ['checked',{}],['source','__proto__'],['checked',null],new Array(2)]) {
    await assert.rejects(makeAssessment(keys,raw,expected,choices));
  }
  for(const code of Object.keys(ASSESSMENTS)) {
    const it=await makeAssessment(keys,raw,expected,[code,code]);
    const result=await compareAssessments(raw,expected,[it]);
    assert.equal(result.followUpCount,code==='checked'?0:2);
  }
  for(const wrong of ['',null,'0'.repeat(64),expected.toUpperCase()])
    await assert.rejects(makeAssessment(keys,raw,wrong,['checked','checked']));
});

test('a different version, changed decision or malformed file invalidates the returned review',async()=>{
  const {raw,expected}=await build();
  const file=await makeAssessment(await createReviewKey(),raw,expected,['checked','checked']);
  const other=await build(2);
  await assert.rejects(compareAssessments(other.raw,other.expected,[file]),/different evidence/);
  const packet=JSON.parse(file.raw);
  packet.body.runs[0].assessment='source';
  await assert.rejects(compareAssessments(raw,expected,[{...file,raw:serializeBundle(packet)}]),/signature/);
  const privatePacket=JSON.parse(file.raw);
  privatePacket.body.runs[0].note='Not an allowed field';
  for (const value of [serializeBundle(privatePacket),file.raw+'\n','{}',new Uint8Array([0xff]),
    ' '.repeat(MAX_RECEIPT+1), '[[[[[[[[[[[]]]]]]]]]]]',file.raw.replace('"key":','"key":"extra","key":')])
    await assert.rejects(compareAssessments(raw,expected,[{...file,raw:value}]));
});
