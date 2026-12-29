import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { getMethods } from '../server/replay-methods.mjs';
import { run } from '../scripts/replay-readiness.mjs';

const secret = 'GENERATED-PRIVATE-MARKER';
const url = 'postgresql://generated:' + secret + '@db.invalid/fixture';
const list = 'eeg-integrity,eeg-archive';
const env = { REPLAY_CHECK_DATABASE_URL:url, REPLAY_METHODS:list };
const methods = getMethods(list);
const cell = (slot, bucket, n = 1) => ({ slot, bucket, n:String(n) });
const total = n => cell(null, null, n);
function reader(rows) {
  const client = new EventEmitter();
  const log = { calls:[], closed:0, opens:0 };
  client.query = async (sql, values) => {
    log.calls.push({ sql, values });
    return { rows, rowCount:rows.length };
  };
  client.end = async () => { log.closed++; };
  return { log, client, connect:async databaseUrl => {
    log.opens++;
    assert.equal(databaseUrl, url);
    return client;
  } };
}
async function report(rows, argv = []) {
  const { log, connect } = reader(rows);
  const outcome = await run(argv, env, connect);
  assert.equal(log.closed, 1);
  assert.ok(!JSON.stringify(outcome).includes(secret));
  return outcome;
}

test('queue comparison binds exact local pins and reads only aggregate operational columns', async () => {
  const { log, connect } = reader([cell(2, 'waiting', 2), total(2)]);
  const { exitCode, report } = await run([], env, connect);
  assert.equal(exitCode, 0);
  assert.equal(report.status, 'compatible-queue');
  assert.equal(report.totals.active, 2);
  assert.equal(report.orphaned.active, 0);
  assert.equal(log.opens, 1);
  assert.equal(log.closed, 1);
  assert.deepEqual(report.exact.map(row => [row.method, row.pin, row.queued]),
    methods.map((m, i) => [m.kind, m.pin, i * 2]));
  assert.notEqual(report.exact[0].pin, report.exact[1].pin);
  assert.deepEqual(log.calls.slice(0,-1).map(q => q.sql), [
    'SET LOCAL search_path = pg_catalog', 'SET LOCAL row_security = off', "SET LOCAL statement_timeout = '30s'",
  ]);
  const { sql, values } = log.calls.at(-1);
  assert.deepEqual(values, [methods.map(m => m.kind), methods.map(m => m.pin)]);
  assert.match(sql, /FROM public\.cerebro_replays WHERE state IN \('queued','running'\)/);
  assert.match(sql, /GROUP BY GROUPING SETS/);
  assert.match(sql, /deadline > statement_timestamp\(\)/);
  assert.doesNotMatch(sql, /\b(?:UPDATE|INSERT|DELETE|CREATE|DROP|ALTER|lease|id|team_id|spec|requester|project_id|result|verdict|reviewer)\b/i);
});

test('strict mode requires no active work, including jobs with an exact candidate pin', async () => {
  const strict = ['--require-drained'];
  assert.equal((await report([total(0)], strict)).report.status, 'drained');
  const outcome = await report([total(1), cell(1,'waiting')], strict);
  assert.equal(outcome.report.status, 'drain-required');
  assert.equal(outcome.exitCode, 2);
  const { connect } = reader([total(0)]);
  const empty = await run(strict, { REPLAY_CHECK_DATABASE_URL:url }, connect);
  assert.equal(empty.exitCode, 0);
  assert.deepEqual(empty.report.exact, []);
});

test('a live lease or either expired lease class holds retirement even with exact pins', async () => {
  const outcome = await report([cell(2,'leased',3), cell(1,'expiredBelowLimit',2), cell(2,'expiredAtLimit'), total(6)]);
  assert.equal(outcome.exitCode, 2);
  assert.equal(outcome.report.status, 'wait-for-running-work');
  assert.deepEqual(outcome.report.totals, {
    active:6, queued:0, running:6, leased:3, expired:3, expiredBelowLimit:2, expiredAtLimit:1,
    invalidQueued:0, invalidRunning:0,
  });
  assert.equal(outcome.report.exact[0].running, 2);
  assert.equal(outcome.report.exact[1].running, 4);
});

test('orphaned jobs never merge into the exact method counts or disclose unselected values', async () => {
  const rows = [cell(1,'waiting'), cell(0,'waiting',2), cell(-1,'expiredBelowLimit'), cell(-1,'leased')];
  const outcome = await report([...rows, total(5)]);
  assert.equal(outcome.exitCode, 2);
  assert.equal(outcome.report.status, 'drain-incompatible-work');
  assert.equal(outcome.report.totals.active, 5);
  assert.equal(outcome.report.exact[0].active, 1);
  assert.equal(outcome.report.orphaned.active, 4);
  assert.equal(outcome.report.orphaned.expired, 1);
  assert.deepEqual(outcome.report.orphaned.byCause, { unselected:2, differentPin:2, methodMismatch:0 });
  for (const detail of [cell(-2,'waiting'), cell(2,'invalidQueued'), cell(1,'invalidRunning')]) {
    const result = await report([...rows, detail, total(6)]);
    assert.equal(result.exitCode, 2);
    assert.equal(result.report.status, 'inspect-inconsistent-work');
  }
});

test('bad configuration never falls back to service credentials or tries to connect', async () => {
  const { connect, log } = reader([total(0)]);
  for (const [argv, change] of [
    [[], { REPLAY_CHECK_DATABASE_URL:undefined, DATABASE_URL:url }],
    [[], { REPLAY_CHECK_DATABASE_URL:'postgresql://' }],
    [[], { REPLAY_CHECK_DATABASE_URL:'postgresql://missing@/db' }],
    [[], { REPLAY_CHECK_DATABASE_URL:'postgresql://db.invalid/db' }],
    [[], { REPLAY_METHODS:'' }], [[], { REPLAY_METHODS:'eeg-archive,eeg-archive' }],
    [[], { REPLAY_METHODS:secret }], [['--require-drained',secret], {}], [[secret], {}],
  ]) {
    const result = await run(argv, { ...env, ...change }, connect);
    assert.equal(result.exitCode, 1);
    assert.equal(result.report.status, 'check-unavailable');
    assert.ok(!JSON.stringify(result).includes(secret));
  }
  assert.equal(log.opens, 0);
});

test('missing, duplicated, invalid or inconsistent groups never produce a clean result', async () => {
  const first = cell(1,'waiting');
  for (const rows of [[], [first], [first,total(0)], [total(0),total(0)], [first, first, total(2)],
    [cell(4,'waiting'),total(1)], [cell(1,secret),total(1)], [cell(1,'__proto__'),total(1)],
    [cell(1,'leased',0),total(0)], [total('01')], [total(2 ** 53)]]) {
    const result = await report(rows);
    assert.equal(result.exitCode, 1);
    assert.equal(result.report.status, 'check-unavailable');
  }
});

test('reader failures close connections and suppress all partial results and diagnostics', async () => {
  for (const failure of ['connection', 'row policy', 'transport', 'close']) {
    const { connect, client, log } = reader([total(0)]);
    const stop = async () => { throw Error(secret); };
    if (failure === 'row policy') client.query = stop;
    if (failure === 'transport') client.end = async () => { log.closed++; client.emit('error', Error(secret)); };
    if (failure === 'close') client.end = async () => { log.closed++; await stop(); };
    const result = await run([], env, failure === 'connection' ? stop : connect);
    assert.deepEqual(result, { exitCode:1, report:{
      schema:'cerebro-replay-readiness-v1', ok:false, status:'check-unavailable',
    } });
    assert.equal(log.closed, failure === 'connection' ? 0 : 1);
  }
});
