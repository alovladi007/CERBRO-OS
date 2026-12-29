import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {evidence} from '../web/lib/sleep-evidence.mjs';
import {telemetry} from '../web/lib/sleep-telemetry-evidence.mjs';
import {sleepCheckpointText} from '../web/lib/sleep-checkpoint-evidence.mjs';
import {verifiedSleepCheckpoint,reconcileSleepCheckpoint,checkpointComparison,matchesCheckpointReceipt,
  sleepCheckpointDigest} from '../web/lib/sleep-checkpoint.mjs';
import {mountSleepCheckpoint} from '../web/app/js/views/sleep-checkpoint.mjs';

const published=JSON.parse(sleepCheckpointText);
const bytes=path=>readFile(new URL('../'+path,import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');
const sum=xs=>xs.reduce((a,b)=>a+b,0);

test('receipt preserves the unmodified operator output and commitments for 20 frozen public files',async()=>{
  const raw=await bytes('docs/SLEEP-CHECKPOINT-RESULTS.json');
  assert.equal(raw.length,3163);
  assert.equal(raw.toString('utf8'),sleepCheckpointText);
  assert.equal(hash(raw),sleepCheckpointDigest);
  assert.equal(sleepCheckpointDigest,'51f1213bc13dc354c764b1f7ee0b16a3962c7e6aa58a35f0bea838e26f6b5256');
  const r=await verifiedSleepCheckpoint();
  assert.deepEqual(r,published);
  assert.equal(r.checkpointSha256,'5ef4f420f46ab58da51dd441dda4e34422a3a91d599e8238600d3e8d46800e82');
  assert.notEqual(r.checkpointSha256,sleepCheckpointDigest);
  assert.equal(r.checkpointBytes,3000);
  assert.equal(r.codeSha256,hash(await bytes('scripts/sleep_checkpoint.py')));
  assert.equal(r.scalarSha256,hash(await bytes('scripts/sleep_checkpoint_scalar.py')));
  const plan=await bytes('docs/SLEEP-CHECKPOINT-PLAN.md');
  assert.equal(r.planSha256,hash(plan));
  const names=plan.toString().split('```text\n')[1].split('```')[0].trim().split('\n');
  assert.deepEqual(names,[...new Set(names)].sort());
  assert.equal(names.length,20);
  let manifest='';
  for(const name of names) manifest+=hash(await bytes(name))+'  '+name+'\n';
  assert.equal(hash(manifest),r.manifestSha256);
  assert.doesNotMatch(sleepCheckpointText,/SC4\d|ST7\d|\.edf|\.npz|\/workspace|"(weights|rows|headers|recordings|scores|predictions|person|coefficients)":/);
});

test('implementation agreement stays distinct from rating agreement for all stages and both windows',()=>{
  assert.equal(published.scorePositions,199175);
  assert.equal(published.identicalDecisions,39835);
  assert.ok(published.maxScoreSpread>0 && published.maxScoreSpread<published.absoluteTolerance);
  for(const [scope,epochs,hits] of [['full',39835,30185],['sleepContext',39741,30094]]) {
    const all=checkpointComparison(published,scope);
    assert.equal(all.identical,epochs);
    assert.equal(all.ratingMatches,hits);
    assert.equal(all.ratingDisagreements,epochs-hits);
    assert.equal(all.agreement,hits/epochs);
    const old=telemetry.scopes[scope];
    const groups=published.stages.map(stage=>checkpointComparison(published,scope,stage));
    for(const key of ['epochs','ratingMatches','ratingDisagreements','identical'])
      assert.equal(sum(groups.map(g=>g[key])),all[key]);
    groups.forEach((g,i)=>{
      const p=old.paired.stages[i];
      assert.equal(g.ratingMatches,p.bothCorrect+p.corrected);
      assert.equal(g.ratingDisagreements,p.lost+p.bothWrong);
      assert.equal(g.epochs,sum(old.models.combined.confusion[i]));
      assert.equal(g.identical,g.epochs);
    });
  }
  assert.equal(checkpointComparison(published,'full','1').ratingMatches,1132);
  for(const args of [['invalid'],['full',1],['sleepContext','3'],['full','__proto__']])
    assert.throws(()=>checkpointComparison(published,...args),/evidence/);
  assert.throws(()=>checkpointComparison({...published,identicalDecisions:39834}),/evidence/);
});

test('tampering with support, numerical gates, private fields or prior evidence fails verification',async()=>{
  for(const edit of [
    r=>r.codeSha256='x',r=>r.scalarSha256='x',r=>r.planSha256='x',r=>r.checkpointSha256=sleepCheckpointDigest,
    r=>r.manifestSha256='x',r=>r.transferProtocol='x',r=>r.stages.reverse(),r=>r.license='CC0',
    r=>r.indexSha256='x',r=>r.featuresSha256='x',r=>r.indexedDigests.distinct--,r=>r.indexedDigests.psg++,
    r=>r.training.people++,r=>r.training.epochs--,r=>r.evaluation.nights--,r=>r.audit.movement++,
    r=>r.trailingSeconds++,r=>r.identicalDecisions--,r=>r.scorePositions++,r=>r.absoluteTolerance=1e-7,
    r=>r.maxScoreSpread=1.000001e-8,r=>r.maxScoreSpread=NaN,r=>r.maxScoreSpread=-1e-11,
    r=>r.coefficientBitsEqual=false,r=>r.samePathScoreBitsEqual=false,r=>r.checkpointBytes++,
    r=>r.scopes.full.epochs--,r=>r.scopes.full.agreements++,r=>r.scopes.sleepContext.disagreements++,
    r=>{r.scopes.full.confusion[0][1]--;r.scopes.full.confusion[0][2]++;},
    r=>r.scopes.sleepContext.confusion[1][0]++,r=>r.weights=[],r=>r.scopes.full.rows=[]
  ]) {
    const candidate=structuredClone(published);
    edit(candidate);
    assert.throws(()=>reconcileSleepCheckpoint(candidate),undefined,String(edit));
  }
  const old=structuredClone(telemetry);
  old.scopes.full.paired.stages[0].lost++;
  assert.throws(()=>reconcileSleepCheckpoint(published,evidence,old),/evidence/);
  const candidate=structuredClone(published);
  candidate.maxScoreSpread=0;
  assert.ok(reconcileSleepCheckpoint(candidate));
  await assert.rejects(verifiedSleepCheckpoint(JSON.stringify(candidate)),/evidence/);
  await assert.rejects(verifiedSleepCheckpoint(sleepCheckpointText,{...evidence,limitations:'changed'}),/evidence/);
  await assert.rejects(verifiedSleepCheckpoint(sleepCheckpointText,evidence,old),/evidence/);
});

test('local receipt matching ignores names, compares raw bytes and rejects large files before reading',async()=>{
  const raw=sleepCheckpointText;
  assert.ok(await matchesCheckpointReceipt(new Blob([raw])));
  for(const variant of [raw.trimEnd(),raw.replace('199175','199174'),raw.replaceAll('\n','\r\n'),
    raw.replace('1e-08','1e-8'),JSON.stringify(published),raw.replace('  "a','  "b'),'\uFEFF'+raw.slice(3)])
    assert.equal(await matchesCheckpointReceipt(new Blob([variant])),false);
  const oversize=new Blob([raw,' ']);
  oversize.arrayBuffer=()=>{throw Error('should not be read');};
  assert.equal(await matchesCheckpointReceipt(oversize),false);
  assert.equal(await matchesCheckpointReceipt(null),false);
});

test('linked controls stay synchronized and a delayed local read cannot overwrite a newer rejection',async()=>{
  const host=Object.create(null),el=id=>host['#sleep-checkpoint-'+id];
  const root={querySelector:id=>host[id]??={value:id.endsWith('-stage')?'all':''}};
  const external=new EventTarget();
  external.value='sleepContext';
  await mountSleepCheckpoint(root,external);
  assert.equal(el('scope').value,external.value);
  assert.match(el('result').innerHTML,/39,741/);
  external.value='full';
  external.dispatchEvent(new Event('change'));
  assert.equal(el('scope').value,'full');
  el('scope').value='sleepContext';
  el('scope').onchange();
  assert.equal(external.value,'sleepContext');
  el('stage').value='1';
  el('stage').onchange();
  assert.match(el('result').innerHTML,/1,132/);
  const deferred=new Blob([sleepCheckpointText]);
  let finish;
  deferred.arrayBuffer=()=>new Promise(resolve=>{finish=resolve;});
  const file=el('file');
  file.files=[deferred];
  const pending=file.onchange();
  file.files=[new Blob(['bad'])];
  await file.onchange();
  finish(new TextEncoder().encode(sleepCheckpointText).buffer);
  await pending;
  assert.match(el('status').textContent,/No exact match/);
  file.files=[new Blob([sleepCheckpointText])];
  await file.onchange();
  assert.match(el('status').textContent,/Exact match/);
});
