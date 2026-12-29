import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSource, exactReport, fingerprint, getMethods } from '../server/replay-methods.mjs';
import { finishReplay } from '../server/replay-queue.mjs';
import { runMethod, workerConfig } from '../scripts/replay-worker.mjs';
import { CHB_ANNOTATIONS } from '../web/lib/event-review.mjs';
import { evidence } from '../web/lib/eeg-reliability-evidence.mjs';
import { createSyncAPI, syncConfig } from '../server/sync-api.mjs';

test('method locks tie each worker to versioned source and the complete public reference', () => {
  assert.deepEqual(getMethods(''),[]);
  for (const list of ['unrecognized','chb-annotations,chb-annotations','__proto__','constructor','eeg-integrity,'])
    assert.throws(() => getMethods(list));
  const methods = getMethods('chb-annotations,eeg-integrity');
  assert.equal(methods.length,2);
  for (const [index, value] of [CHB_ANNOTATIONS,evidence].entries()) {
    const method = methods[index];
    checkSource(method.kind);
    assert.equal(method.expected, fingerprint(value));
    assert.equal(method.scope,value.scope);
    assert.equal(exactReport(method.kind,Object.fromEntries(Object.entries(value).reverse())),true);
    assert.equal(exactReport(method.kind,{...value,scope:'stale'}),false);
    assert.equal(exactReport(method.kind,{...value,privateSubject:'excluded'}),false);
  }
  assert.throws(() => workerConfig({}),/approved method/);
  assert.throws(() => workerConfig({REPLAY_METHODS:'chb-annotations',REPLAY_PYTHON:'python'}),/absolute/);
  assert.throws(() => workerConfig({REPLAY_METHODS:'chb-annotations',REPLAY_PYTHON:process.execPath,REPLAY_CHB_DIR:'.'}),/private/);
  assert.throws(() => createSyncAPI(syncConfig({SYNC_ENABLED:'1',SYNC_ORIGIN:'http://localhost:4700',REPLAY_METHODS:'chb-annotations'})), /PostgreSQL/);
});

test('no mismatched report or unauthorized receipt field can be written to a job', async () => {
  const [method] = getMethods('chb-annotations');
  const job = {pin:method.pin,method:method.kind,attempts:1};
  const result = {cpuMillis:3,wallMillis:9,peakKiB:50,fingerprint:method.expected,python:'3.12.16'};
  const pool = {query() { assert.fail('Database must not be called'); }};
  for (const change of [{person:'unknown'},{fingerprint:'x'},{wallMillis:-1},{python:'3.bad'},{failure:'/tmp/private'}])
    await assert.rejects(finishReplay(pool,job,method,{...result,...change}), /Invalid worker receipt/);
  await assert.rejects(finishReplay(pool,{...job,pin:'wrong'},method,result),/method mismatch/);
});

test('worker never publishes file paths on missing source or interruption', async t => {
  const [method] = getMethods('chb-annotations');
  const dir = await mkdtemp(join(tmpdir(),'cpu-empty-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const config = { python:process.env.REPLAY_PYTHON || 'python3',roots:{[method.kind]:dir} };
  const stopped = new AbortController();
  stopped.abort();
  assert.deepEqual(await runMethod(config,method,stopped.signal), {failure:'interrupted'});
  if (process.platform === 'linux') {
    const error = await runMethod(config,method);
    assert.ok(['source','worker'].includes(error.failure));
    assert.deepEqual(Object.keys(error),['failure']);
  }
});
