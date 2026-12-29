import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { unavailable } from './postgres-fixture.mjs';
import { drill, fixtureWorkerUrl } from '../scripts/team-replay-drill.mjs';
import { checkSource, exactReport, fingerprint, getMethods } from '../server/replay-methods.mjs';
import { runMethod, workerConfig } from '../scripts/replay-worker.mjs';
import { neonatalAgreement } from '../web/lib/neonatal-agreement-evidence.mjs';

test('restricted worker keeps the exact socket or loopback address and drops the fixture login', () => {
  const password = 'b'.repeat(64);
  const socket = '/t1?host=%2Ftmp%2Fa%20path%40%2Fcpg-test&port=5432';
  const loopback = '127.0.0.1:4703/t2';
  const login = 'postgresql://drill_worker:' + password + '@';
  assert.equal(fixtureWorkerUrl('postgresql://cerebro@' + socket, password), login + socket);
  assert.equal(fixtureWorkerUrl('postgresql://cerebro:' + 'a'.repeat(64) + '@' + loopback, password), login + loopback);
  assert.throws(() => fixtureWorkerUrl('postgresql://unexpected@' + socket, password), /disposable login/);
  assert.throws(() => fixtureWorkerUrl('postgresql://cerebro@' + socket, 'x@host'), /disposable login/);
});

test('replay rehearsal accepts only one selected method', async ()=>{
  for (const kind of [undefined, {}, true, [], '', 'eeg-integrity,chb-annotations','neonatal-agreement,'])
    await assert.rejects(drill(kind,false,{}));
  await assert.rejects(drill('chb-annotations','--unsafe',{}));
});

test('observer job locks the label collection, method and all reported outcomes separately',()=>{
  checkSource('neonatal-agreement');
  const [labels,annotations]=getMethods('neonatal-agreement,chb-annotations');
  assert.equal(labels.expected,'2266dde6df3fbdae18e1fd6033dd08f85689b96ce6cc4562fcc880fe14aa24d4');
  assert.equal(labels.scope,'three-observers-v4');
  assert.equal(labels.wallSeconds,600);
  assert.equal(labels.manifest,fingerprint(neonatalAgreement.files));
  assert.equal(labels.pin,'0621fe10b71f924c48f3deda8a94714b8fb64dd0ab87cef8e5a29c098ecdcc19');
  assert.equal(annotations.pin,'cac668fef98a3e24d13e9e22ab4e3cb05dfba5667aa473779e3ca54b556de54e');
  assert.equal(exactReport(labels.kind,neonatalAgreement),true);
  assert.equal(exactReport(annotations.kind,neonatalAgreement),false);
  const altered=structuredClone(neonatalAgreement);
  altered.pairs.AB.cells[0][1]++;
  assert.equal(exactReport(labels.kind,altered),false);
  assert.equal(exactReport(labels.kind,{...neonatalAgreement,extra:true}),false);
  assert.throws(()=>workerConfig({REPLAY_METHODS:labels.kind,REPLAY_PYTHON:process.execPath,
    REPLAY_CHB_DIR:tmpdir()}),/private/);
});

test('a missing observer archive or the wrong replay scope yields no reference report',async t=>{
  if(process.platform!=='linux')return;
  const root=mkdtempSync(join(tmpdir(),'no-observer-input-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const [method]=getMethods('neonatal-agreement');
  const config={python:process.env.REPLAY_PYTHON||'python3',roots:{[method.kind]:root}};
  for(const scope of ['text-summaries-only',method.scope]) {
    const failure=await runMethod(config,{...method,scope});
    assert.deepEqual(failure,{failure:'source'});
  }
});

test('disposable PG with a restricted worker restores a failed job without presenting a review or result',
  {skip:unavailable || (process.platform!=='linux' && 'Linux replay only')},async t=>{
    const root=mkdtempSync(join(tmpdir(),'private-empty-labels-'));
    t.after(()=>rmSync(root,{recursive:true,force:true}));
    const result=await drill('neonatal-agreement',false,{
      REPLAY_PYTHON:process.env.REPLAY_PYTHON||'/usr/bin/python3',REPLAY_NEONATAL_DIR:root,
      DATABASE_URL:'never-use-this-url',REPLAY_ACCOUNTING_DIR:'never-use-this-directory'});
    assert.equal(result.workerLoginChecks,'passed');
    assert.equal(result.state,'failed');
    assert.equal(result.failure,'source');
    assert.equal(result.attempts,1);
    assert.equal(result.decision,null);
    assert.equal(result.measurement,null);
    assert.equal(result.usage.settledCost,null);
    assert.equal(result.restoredReceiptMatches,true);
    for(const marker of [root,'never-use-this','postgresql://','userId','projectHash','loginRole'])
      assert.ok(!JSON.stringify(result).includes(marker));
  });
