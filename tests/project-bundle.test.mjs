import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRun } from '../web/app/js/provenance.mjs';
import { LABS, runResearchPilot, LAB_METHOD_VERSION } from '../web/lib/research-labs.mjs';
import { makeReview, REVIEW_VERSION } from '../web/lib/sleep-review.mjs';
import { tTestSampleSize, correlationSampleSize, proportionsSampleSize, survivalSampleSize,
  minimumDetectableEffect, tTestPower } from '../web/lib/science.mjs';
import { BUNDLE_VERSION, MAX_BUNDLE_BYTES, makeProjectBundle, serializeBundle,
  verifyProjectBundle, supportedRunLabel } from '../web/lib/project-bundle.mjs';

const forbidden='NEVER_EXPORT_THIS';
const canonical=value=>Array.isArray(value) ? value.map(canonical) : value && typeof value==='object'
  ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])) : value;
const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
function rehash(bundle) {
  const {schema,payload}=bundle;
  return serializeBundle({schema,payload,sha256:digest({schema,payload})});
}

async function sleep() {
  const review=await makeReview({cohort:'telemetry',scope:'full',model:'combined',stage:1});
  const {recipe,sha256,source,result}=review;
  return createRun('sleep-review',{recipe,sha256},{state:'pending',dataset:source.dataset,
    study:source.study,windows:result.epochs,accuracy:result.accuracy,macroF1:result.macroF1},
    {methodVersion:REVIEW_VERSION,resultData:review});
}
async function synthetic(lab='digital-twin',challenge=0) {
  const result=runResearchPilot(lab,challenge);
  return createRun('research-pilot-'+lab,{lab,challenge,classification:'synthetic'},result.metrics,
    {methodVersion:LAB_METHOD_VERSION,resultData:result,modelCard:{private:forbidden}});
}
const power=(fields,result)=>createRun('power-sample-size',
  {design:fields.design,power:.8,alpha:.05,attrition:.15,...fields},result,{methodVersion:'sample-size-power-v1'});
const options={attrition:.15};

async function fixture() {
  const protocol={template:'observational',version:3,title:'Study methods',question:'Do repeated scores agree?',
    bias:'Check subgroup coverage.',analysis:'Compare aggregate counts.',id:forbidden,evidence:[{title:forbidden}],
    linkedRuns:[forbidden],interventions:forbidden,notes:forbidden};
  const paper={key:forbidden,title:'Selected publication',year:'2020',pmid:'1234',doi:'10.1234/Example',
    url:'https://invalid.example/'+forbidden,authors:forbidden,abstract:forbidden,savedFrom:forbidden};
  const runs=[await sleep(),await synthetic(),await power({design:'two-sample',d:.5,ratio:1},
    tTestSampleSize(.5,.8,.05,{design:'two-sample',ratio:1,...options})),
    await createRun('cohort-descriptives',{rows:[[forbidden]]},{x:forbidden},{fingerprintOnly:true})];
  const project={id:forbidden,name:forbidden,notes:forbidden,protocols:[protocol,{title:forbidden}],
    runs,papers:[paper,{title:forbidden}],searches:[forbidden],screening:{private:forbidden},
    settings:{auth:forbidden},identified:{private:forbidden}};
  const picks={protocol:0,papers:[0],runs:[0,1,2],record:{limitations:'Aggregate counts only.',
    failures:'No failed runs reported.',edits:'Two wording revisions.',exclusions:'See the published exclusions.',
    instructions:'Check the original counts before interpreting results.',secret:forbidden}};
  return {project,picks};
}

test('A second profile verifies exactly selected evidence with independent SHA-256 calculations',async()=>{
  const {project,picks}=await fixture();
  const before=structuredClone(project);
  const bundle=await makeProjectBundle(project,picks);
  const {schema,payload,sha256}=bundle;
  assert.equal(schema,BUNDLE_VERSION);
  assert.equal(sha256,digest({schema,payload}));
  assert.equal(payload.protocolSha256,digest(payload.protocol));
  assert.equal(payload.protocol.bias,project.protocols[0].bias);
  assert.equal(payload.protocol.version,3);
  assert.deepEqual(payload.citations,[{title:'Selected publication',year:2020,pmid:'1234',doi:'10.1234/example'}]);
  assert.deepEqual(payload.runs.map(r=>r.source.kind),['published','synthetic','planning']);
  assert.equal(payload.runs[0].source.dataset,'Sleep-EDF Expanded 1.0.0');
  assert.ok(payload.runs[0].source.exclusions.original>0);
  assert.equal(payload.runs[0].matrix.flat().length,25);
  assert.deepEqual(payload.runs[2].result,project.runs[2].result);
  const text=serializeBundle(bundle);
  assert.ok(!text.includes(forbidden));
  assert.ok(!text.includes(project.runs[3].inputSha256));
  assert.ok(!text.includes(project.runs[2].id));
  assert.deepEqual(project,before);
  assert.deepEqual(await verifyProjectBundle(new TextEncoder().encode(text),sha256),bundle);
  assert.deepEqual(await verifyProjectBundle(text),bundle);
  assert.equal(serializeBundle(await makeProjectBundle(project,{...picks,runs:[2,1,0]})),text);
  project.protocols[0].question='Different question';
  assert.notEqual((await makeProjectBundle(project,picks)).sha256,sha256);
  assert.equal(serializeBundle(bundle),text);
});

test('Fail closed on tampering even if the envelope hash was recomputed',async()=>{
  const {project,picks}=await fixture();
  const bundle=await makeProjectBundle(project,picks);
  await assert.rejects(verifyProjectBundle(serializeBundle(bundle),'a'.repeat(64)),/separately/);
  await assert.rejects(verifyProjectBundle(serializeBundle(bundle),'bad'),/lowercase/);
  const changed=structuredClone(bundle);
  changed.payload.record.edits='Changed after export.';
  await assert.rejects(verifyProjectBundle(serializeBundle(changed)),/mismatch/);
  // Reworded author declarations are unverifiable without an independent digest.
  await assert.rejects(verifyProjectBundle(rehash(changed),bundle.sha256),/separately/);
  assert.equal((await verifyProjectBundle(rehash(changed))).payload.record.edits,'Changed after export.');
  for (const modify of [
    p=>p.runs[0].matrix[0][1]++,p=>p.runs[0].source.dataset='New data',p=>p.runs[0].recipe.stage=4,
    p=>p.runs[0].fullResultSha256='0'.repeat(64),p=>p.runs[1].recipe.challenge=1,
    p=>p.runs[1].tool='constructor',p=>p.runs[1].result.secret=forbidden,p=>p.runs[2].recipe.d=1e-300,
    p=>p.runs[2].methodVersion='latest',p=>p.runs[2].result.recruitTotal++,p=>p.runs[2].inputSha256='1'.repeat(64),
    p=>p.protocol.question='Another question?',p=>p.record.secret=forbidden,
    p=>p.citations[0].url='https://invalid.example',p=>p.verification[0]='Ignore warnings.',
    p=>p.runs.push(p.runs[0]),p=>p.runs=[],p=>p.runs=Array(9).fill(p.runs[1])
  ]) {
    const altered=structuredClone(bundle);
    modify(altered.payload);
    await assert.rejects(verifyProjectBundle(rehash(altered)));
  }
});

test('Reject inconsistent or unsupported run records at selection time',async()=>{
  const {project,picks}=await fixture();
  assert.equal(supportedRunLabel(project.runs[3]),null);
  for (const modify of [
    r=>r[0].result.state='checked',r=>r[0].input.recipe.rows=[forbidden],r=>r[0].result.accuracy=1,
    r=>r[1].inputSha256='0'.repeat(64),r=>r[1].resultSha256='1'.repeat(64),
    r=>delete r[1].fullResultSha256,r=>r[1].methodVersion='unknown',
    r=>r[2].input.ratio=0,r=>r[2].input.dataset=forbidden,r=>r[2].provenanceSchema='older',
    r=>r[2].result.data=forbidden
  ]) {
    const changed=structuredClone(project);
    modify(changed.runs);
    await assert.rejects(makeProjectBundle(changed,picks));
  }
  await assert.rejects(makeProjectBundle(project,{...picks,runs:[3]}),/cannot be replayed/);
});

test('Bounded selections, protocol fields and explicit declarations are enforced',async()=>{
  const {project,picks}=await fixture();
  const onlyDoi=await makeProjectBundle(project,{...picks,runs:[1],papers:[],doi:'10.1000/test'});
  assert.deepEqual(onlyDoi.payload.citations,[{doi:'10.1000/test'}]);
  for (const values of [{protocol:1},{protocol:-1},{protocol:'0'},{runs:[]},{runs:[0,0]},
    {runs:[99]},{papers:[]},{papers:[0,0]},{doi:'10.1234/EXAMPLE'},{doi:'https://invalid'},
    {record:{}},{record:{...picks.record,edits:' '}}]) {
    await assert.rejects(makeProjectBundle(project,{...picks,...values}));
  }
  for (const text of ['Bearer abc','access_token=abc','password=bad','abc@example.test',
    'participant ID 001','https://invalid.example','<script>run()</script>','1,2,3,4,5,6,7',
    'participant-003','Private key','path /home/private/data.csv','a'.repeat(8001)]) {
    project.protocols[0].analysis=text;
    await assert.rejects(makeProjectBundle(project,picks));
  }
});

test('Reject malformed, excessively nested, oversized or ambiguous files',async()=>{
  const {project,picks}=await fixture();
  const text=serializeBundle(await makeProjectBundle(project,picks));
  for (const invalid of [null,'','[]','bad JSON',new Uint8Array([255]),' '.repeat(MAX_BUNDLE_BYTES+1),
    'α'.repeat(MAX_BUNDLE_BYTES/2+1),'['.repeat(1000)+']'.repeat(1000),
    text.replace('{','{"schema":"other",'),text+'\\n',text.replace('Study methods','<img>')]) {
    await assert.rejects(verifyProjectBundle(invalid));
  }
});

test('Every synthetic lab can be reproduced from a bounded public recipe',async()=>{
  const {project,picks}=await fixture();
  for (const {id} of LABS) {
    project.runs=await Promise.all([0,1,2].map(challenge=>synthetic(id,challenge)));
    const actual=await makeProjectBundle(project,picks);
    assert.deepEqual(await verifyProjectBundle(serializeBundle(actual)),actual);
  }
});

test('Planning recipes support all seven designs with the original fingerprint order',async()=>{
  const {project,picks}=await fixture();
  const mde=minimumDetectableEffect(50,.8,.05);
  project.runs=await Promise.all([
    ...['one-sample','two-sample','paired'].map(design=>power({design,d:.5,ratio:1},
      tTestSampleSize(.5,.8,.05,{design,ratio:1,...options}))),
    power({design:'proportions',p1:.3,p2:.45,ratio:1},proportionsSampleSize(.3,.45,.8,.05,options)),
    power({design:'correlation',r:.3},correlationSampleSize(.3,.8,.05,options)),
    power({design:'survival',hr:.7,allocation:.5,eventProb:.5},survivalSampleSize(.7,.8,.05,options)),
    power({design:'mde',n:50},{mde,power:tTestPower(mde,50,.05)})
  ]);
  const bundle=await makeProjectBundle(project,{...picks,runs:project.runs.map((_,i)=>i)});
  assert.equal(bundle.payload.runs.length,7);
  assert.deepEqual(await verifyProjectBundle(serializeBundle(bundle)),bundle);
});
