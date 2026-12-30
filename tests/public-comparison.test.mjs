import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRun} from '../web/app/js/provenance.mjs';
import {newProject} from '../web/app/js/store.mjs';
import {fieldsFor} from '../web/app/js/views/protocols.mjs';
import {inspectStudyPlans,prepareStudyEdit,applyStudyEdit,studySources} from '../web/lib/study-plan.mjs';
import {publicComparison,COMPARISONS,primarySource,verifyComparisonRun,comparisonPath,comparisonCatalog} from '../web/lib/public-comparison.mjs';
import {makeProjectBundle,serializeBundle,verifyProjectBundle,supportedRunLabel} from '../web/lib/project-bundle.mjs';

const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const ordered=x=>Array.isArray(x)?x.map(ordered):x && typeof x==='object'?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,ordered(x[k])])):x;
const choices=Object.entries(COMPARISONS).flatMap(([study,s])=>Object.keys(s.variants).map(variant=>({study,variant})));
async function saved(input) {
  const data=await publicComparison(input);
  return createRun('public-comparison',data.input,data.result,{methodVersion:data.methodVersion,resultData:data});
}
const study=()=>{
  const p=newProject('PRIVATE_DESCRIPTION');
  p.protocols.push({id:'v1',version:1,template:'review',title:'Compare public evidence',
    question:'Does the selected difference reproduce?',selection:'Use the specified source.'});
  return p;
};
const config={protocol:0,papers:[],doi:'10.13026/C28G6P',runs:[0],record:{limitations:'Published aggregates.',
  failures:'Only the selected inputs were checked.',edits:'Initial version.',exclusions:'No local rows.',
  instructions:'Check the tabulated measurements and arithmetic.'}};

test('every public comparison uses a known primary source and finite reproducible arithmetic',async()=>{
  const sources=studySources();
  const reference=[45.871560,46.788991,31.192661,32.110092,-1.329056,1.956464,2.517483,
    13.152108,11.418924,13.322692,14.128263,0.805571,1.789093,.006536,1.509257,1.065759,-1.399882,3.146997,
    -.003273,-.000959,-.002420,4.776786,-.401786,3.258929,-.004654,-.002518,
    22.383755,.048613,1.613150,.132209,.149896,.140446,.174699,.203444,.063568,
    .002051,.001457,-.130326,-.074644,-.132377,-.076101,-.082115,-.055948,1.215106,.131591,
    1.092707,.023128,1.069578,-5.988593,1.029342,1.206376,1.130287,1.137464,1.001115,
    2.272366,1.876535,2.436989,1.899839,3.716138,
    35.976904,4.952018,-4.540459,.213982,.886351,.177742,.714974,
    58.928571428571,24.064643182755,.647125088462,-10.112761703412,-7.157514653182,7.272821650070,
    1.119570220949,1.032847471913,.474955245391,2.241920519112,
    -4.423840151287,8.709793654514,.370016696345,-5.539946533511,11.012579114882,.584667031764,
    -.002582,.003077,.000495,-.020156,.097533,.077377,
    5.569838286418,7.610126198152,5.577777664823,4.238893486442,5.733533436262,4.391134452499,
    2.657590916493,3.690697673574,2.884179314999,-.295486111111,1.070572916667,.339930555556,
    -.480338939773,-9.362964693184,-3.243370786682,-3.421999916108,
    -2.034429244503,-5.965516574657,-3.190778833031,-3.341654474354];
  const legacy=createHash('sha256'),priorRelease=createHash('sha256');
  assert.equal(Object.keys(COMPARISONS).length,25);
  assert.equal(choices.length,reference.length);
  for (const [i,input] of choices.entries()) {
    const data=await publicComparison(input);
    if(i<100) priorRelease.update(JSON.stringify(data)+'\n');
    if(i<66) legacy.update(JSON.stringify(data)+'\n');
    const {source,result:r}=data;
    assert.equal(source.inventoryId,primarySource(input));
    const entry=sources.find(x=>x.id===source.inventoryId);
    assert.equal(entry.url,source.url);
    assert.equal(entry.license,source.license);
    assert.match(source.evidenceSha256,/^[a-f0-9]{64}$/);
    for(const row of [r.first,r.second]) {
      assert.equal(row.value,row.numerator*row.scale/(row.denominator??1));
      assert.ok(Number.isFinite(row.value));
    }
    assert.ok(Math.abs(r.effect-reference[i])<(i<66?.00000051:1e-11),input.study+' '+input.variant);
    assert.throws(()=>{r.first.value=99},TypeError);
    const run=await saved(input);
    assert.ok(supportedRunLabel(run).includes(source.condition));
    assert.equal(run.fullResultSha256,hash(data));
    assert.deepEqual(await verifyComparisonRun(run,source.inventoryId),data);
  }
  // All 100 choices from e459586 must remain portable across profiles.
  assert.equal(priorRelease.digest('hex'),'90be0036b00c6f3c7fdb18b4d8e2d2669dbfbebd181f4292293d506a12280bd9');
  // Exact newline-delimited JSON of all 66 pre-extension results from 1b8f8aa.
  assert.equal(legacy.digest('hex'),'3ba74e1ed9d4632390a19f80b5c488d348cc516526d48085a393230a80ebc2ca');
});

test('links and terms restrict conditions to the selected primary source',()=>{
  for(const input of choices){
    const path=comparisonPath(input);
    const [source,...keys]=path.slice('#research-labs/reproduce/'.length).split('/');
    assert.equal(source,primarySource(input));
    assert.deepEqual(keys,[input.study,input.variant]);
    const group=comparisonCatalog(source,keys).find(x=>x.id===input.study);
    assert.ok(group.options.some(([id])=>id===input.variant));
    assert.equal(comparisonCatalog('wrong',keys),null);
  }
  for(const path of [['constructor','test'],['routing','movement'],['routing'],['routing','imagery','extra'],['__proto__','toString']])
    assert.equal(comparisonCatalog('imagery',path),null);
  assert.equal(comparisonCatalog('',['routing','imagery']),null);
  assert.deepEqual(comparisonCatalog('brainvision'),[]);
  assert.deepEqual(comparisonCatalog('imagery',[],'Neonatal'),[]);
  assert.deepEqual(comparisonCatalog('',[],'  matched   NEONATAL 10% ').map(g=>g.options.map(([k])=>k)),[['matched10']]);
  assert.equal(comparisonCatalog('imagery').find(x=>x.id==='routing').options.length,2);
  assert.throws(()=>comparisonPath({...choices[0],project:'private'}));
});

test('an independent profile can replay each group from a bounded bundle',async()=>{
  for(let i=0;i<choices.length;i+=8) {
    const p=study();
    p.runs=await Promise.all(choices.slice(i,i+8).map(saved));
    const body=await makeProjectBundle(p,{...config,runs:p.runs.map((_,j)=>j)});
    const text=serializeBundle(body);
    assert.doesNotMatch(text,/PRIVATE_DESCRIPTION|projectId|private-path|chb\d{2}|\.edf|\.npz/);
    assert.deepEqual(await verifyProjectBundle(text,body.sha256),body);
    for(const mutate of [r=>r.result.effect+=1,r=>r.source.evidenceSha256='0'.repeat(64),
      r=>r.source.inventoryId='unknown',r=>r.recipe.other='unlisted',r=>r.recipe.variant='unknown']) {
      const {schema,payload}=structuredClone(body);
      mutate(payload.runs[0]);
      const forged=serializeBundle({schema,payload,sha256:hash(ordered({schema,payload}))});
      await assert.rejects(verifyProjectBundle(forged),/does not reproduce/);
    }
  }
});

test('invalid selectors and extra input are rejected before a calculation can be saved',async()=>{
  for (const value of [null,[],{study:'constructor',variant:'toString'},{study:'routing',variant:'__proto__'},
    {study:'staging',variant:'rate'},{...choices[0],patient:'private'},Object.create(choices[0])]) {
    await assert.rejects(publicComparison(value));
  }
});

test('study plans require the exact primary source, canonical calculation and participant-free record',async()=>{
  const p=study();
  const run=await saved({study:'routing',variant:'movement'});
  p.runs=[run];
  const view=()=>inspectStudyPlans(p,fieldsFor);
  const edit=async args=>applyStudyEdit(p,await prepareStudyEdit(await view(),args));
  const freeze=sourceId=>edit({action:'freeze',sourceId,protocolId:'v1',analysis:'Compare recovery'});
  const assign=async source=>edit({action:'link',planId:(await view()).plans
    .find(item=>item.entry.snapshot.source.id===source).entry.snapshot.id,runId:run.id,attested:true});
  await freeze('imagery');
  await assert.rejects(assign('imagery'),/different primary source/);
  await freeze('movement');
  const pristine=structuredClone(run);
  run.result.effect=0;
  run.resultSha256=hash(run.result);
  await assert.rejects(assign('movement'),/installed evidence/);
  p.runs[0]=pristine;
  await assign('movement');
  assert.equal((await view()).plans.find(item=>item.link)?.status,'review');
  pristine.input.variant='imagery';
  assert.equal((await view()).plans.find(item=>item.link)?.status,'blocked');
});

test('a withheld tumor endpoint cannot be requested or substituted for a valid calculation',async()=>{
  assert.throws(()=>primarySource({study:'ivygap',variant:'WT'}));
  await assert.rejects(publicComparison({study:'ivygap',variant:'WT'}));
  const value=await saved({study:'ivygap',variant:'ET'});
  await assert.rejects(verifyComparisonRun({...value,input:{study:'ivygap',variant:'WT'}},'ivygap'));
});
