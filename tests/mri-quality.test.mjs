import {homePlanReview} from '../web/app/js/views/study-plan.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRun} from '../web/app/js/provenance.mjs';
import {newProject} from '../web/app/js/store.mjs';
import {fieldsFor} from '../web/app/js/views/protocols.mjs';
import {MRI_SOURCE,MRI_TOOL,MRI_VERSION,mriSource,readMriReceipt,mriInput,
  checkMriQuality,verifyMriRun} from '../web/lib/mri-quality.mjs';
import {inspectStudyPlans,prepareStudyEdit,applyStudyEdit} from '../web/lib/study-plan.mjs';

const hash=s=>createHash('sha256').update(s).digest('hex');
const canonical=x=>JSON.stringify(x,(_k,v)=>v && typeof v==='object' && !Array.isArray(v)?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const blob=obj=>new Blob([canonical(obj)+'\n']);
const input={schema:MRI_SOURCE,commitment:hash('fixture only')};
const source=mriSource(input);
const quality=(origin=input.commitment,c={})=>{
  const body={schema:MRI_VERSION,source:origin,verification:hash('replay only'),
    counts:{inputFrames:56,sourceRejected:6,extraGuard:2,edge:2,unsupported:2,retained:44,
      regions:3,columns:8,residualDf:36,adjacentPairs:43,...c}};
  return {...body,sha256:hash(canonical(body))};
};
const planned=()=> {
  const p=newProject('Private MRI');
  p.protocols.push({id:'mri-protocol',version:1,template:'review',title:'Study review',
    question:'How many adjacent target pairs remained?',selection:'Adjudicate timing checks.'});
  return p;
};
const freeze={action:'freeze',sourceId:source.id,privateSource:source,protocolId:'mri-protocol',analysis:'Check QC'};
const link=(planId,id)=>({action:'link',planId,runId:id,attested:true});
const view=p=>inspectStudyPlans(p,fieldsFor);
const edit=async(p,request)=>{
  const ticket=await prepareStudyEdit(await view(p),request);
  applyStudyEdit(p,ticket);
  return ticket.id;
};
async function run(q) {
  return createRun(MRI_TOOL,mriInput(q),q,{methodVersion:MRI_VERSION});
}

test('strict source and quality projections reject raw anchors, duplicate keys and reinterpreted JSON',async()=>{
  assert.deepEqual(await readMriReceipt(blob(input),'source'),source);
  const q=await readMriReceipt(blob(quality()),'quality');
  assert.equal(q.counts.regions,3);
  assert.ok(Object.isFrozen(q.counts));
  for(const value of [blob({...input,secret:'private'}),blob({...quality(),patient:'private'}),
    new Blob([' '.repeat(1025)]),new Blob(['{"schema":"ignored",'+canonical(quality()).slice(1)]),
    new Blob([new Uint8Array([0xff])])]) {
    for(const kind of ['source','quality']) await assert.rejects(readMriReceipt(value,kind));
  }
  await assert.rejects(readMriReceipt(blob(quality()),'source'));
  await assert.rejects(readMriReceipt(blob(input),'quality'));
});

test('frame exclusions and adjacent pairs must reconcile even after a new checksum',async()=>{
  for(const c of [{retained:30},{sourceRejected:4},{edge:1},{columns:2,residualDf:42},
    {inputFrames:57},{regions:257},{unsupported:-2,extraGuard:6},{adjacentPairs:44},
    {adjacentPairs:2},{residualDf:35},{regions:true},{patient:'SECRET'}])
    await assert.rejects(checkMriQuality(quality(undefined,c)));
  const bad=quality();
  bad.counts.regions=4;
  await assert.rejects(checkMriQuality(bad),/changed/);
});

test('a private plan links only the matched private verification and detects edits',async()=>{
  const p=planned();
  const planId=await edit(p,freeze);
  const q=await checkMriQuality(quality());
  const candidate=await run(q);
  p.runs.push(candidate);
  assert.deepEqual(await verifyMriRun(candidate,source),q);
  await edit(p,link(planId,candidate.id));
  const report=await view(p);
  assert.equal(report.plans[0].status,'review');
  assert.equal(report.plans[0].entry.snapshot.source.commitment,input.commitment);
  assert.equal(report.sources.some(r=>r.id===source.id),false);
  const changed=structuredClone(p);
  changed.runs[0].result.counts.inputFrames++;
  assert.equal((await view(changed)).plans[0].status,'blocked');
  assert.equal((await view(JSON.parse(JSON.stringify(p)))).plans[0].status,'review');
  await edit(p,{action:'check',planId,note:'Comparison reviewed locally.'});
  assert.equal((await view(p)).plans[0].status,'checked');
});

test('a fresh fingerprint alone cannot attach another scan or a different tool',async()=>{
  const p=planned();
  const planId=await edit(p,freeze);
  const q=quality();
  const wrong=await run(quality(hash('different acquisition')));
  const other=await createRun('other',input,q);
  p.runs.push(wrong,other);
  for(const record of p.runs) await assert.rejects(edit(p,link(planId,record.id)));
  assert.equal((await view(p)).plans[0].status,'analysis');
  const publicId=await edit(p,{action:'freeze',sourceId:'voice',protocolId:'mri-protocol',analysis:'Voice'});
  await assert.rejects(edit(p,link(publicId,wrong.id)));
  await assert.rejects(edit(p,{...freeze,sourceId:'chb'}));
  await assert.rejects(edit(p,{...freeze,privateSource:{...source,reviewer:'private'}}));
  assert.equal(p.studyPlans.length,2);
});


test('the home queue replaces private acquisition, protocol and commitment details with generic labels',async()=>{
  const p=planned();
  p.protocols[0].title='Do not repeat this title';
  const id=await edit(p,freeze);
  const markup=await homePlanReview(p);
  assert.match(markup,/Private MRI study/);
  assert.match(markup,/Private acquisition/);
  assert.doesNotMatch(markup,/Do not repeat|mri-protocol|Check QC|adjacent target|Release unspecified/);
  assert.ok(!markup.includes(input.commitment) && !markup.includes(id));
});
