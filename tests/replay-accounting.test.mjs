// Synthetic operator windows only. All SQL responses below are in-memory fixtures.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { getMethods } from '../server/replay-methods.mjs';
import { pollOne, workerConfig } from '../scripts/replay-worker.mjs';
import { accountDirectory, capture, ledger, monitor, readInput, startClaim, ticket } from '../scripts/replay-accounting.mjs';
import { costReport } from '../scripts/replay-costs.mjs';

const [method] = getMethods('chb-annotations');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rate = { currency:'USD', unit:'cpu-hour', microsPerHour:'3600000' };
const instant = ms => new Date(Date.UTC(2025,0,1) + ms).toISOString();
const python = '/usr/bin/python3';
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'replay-accounting-'));
  t.after(() => rmSync(root, { recursive:true, force:true }));
  const accounting = join(root, 'ledger'), cache = join(root, 'generated-empty');
  for (const dir of [accounting,cache]) mkdirSync(dir, { mode:0o700 });
  return { root, cache, accounting, methods:[method], python, roots:{ [method.kind]:cache } };
}
function job(state = 'verified', attempts = 1) {
  return { schema:'cerebro-team-replay-v1', id:randomUUID(), revision:1, projectHash:hash('generated'), method,
    state, attempts, created:instant(0), updated:instant(90_000), review:null, failure:state === 'failed' ? 'source' : null,
    result:state === 'verified' ? { fingerprint:method.expected, peakKiB:200, cpuMillis:1, wallMillis:100, python:'3.12.5' } : null };
}
function cohort(...receipts) {
  return { schema:'cerebro-pilot-window-v1', start:instant(0), end:instant(99_000), submitted:receipts.length,
    submissionsSha256:hash(JSON.stringify(receipts.map(j => j.id).sort())), receipts,
    setups:null, resumes:null, access:null, cost:null };
}

function database(receipt, n, { accepted=true, alive=true, age=17, finishError=false } = {}) {
  const row = { id:receipt.id, lease:randomUUID(), pin:method.pin, method:method.kind, attempts:n };
  const state = { row, queries:0, finishCalls:0, renewals:0 };
  state.query = async (sql, args) => {
    state.queries++;
    if (sql.includes("failure='interrupted'")) return { rowCount:0 };
    if (sql.includes('WITH ready')) return { rows:[row] };
    assert.deepEqual(args.slice(0,2), [row.id,row.lease]);
    if (sql.includes(' AS age')) {
      assert.ok(sql.includes('deadline>clock_timestamp()'));
      assert.equal(args[2], n);
      return { rows:[{ age:String(age) }] };
    }
    if (sql.includes('SET deadline')) {
      state.renewals++;
      return { rowCount:Number(alive) };
    }
    assert.ok(sql.includes('SET state=$3') && sql.includes('deadline>clock_timestamp()'));
    state.finishCalls++;
    state.receipt = args[3];
    if (finishError) throw Error('Generated unavailable database');
    return { rowCount:Number(accepted) };
  };
  return state;
}

async function attempt(config, receipt, n, outcome, cpu, options = {}) {
  const pool = database(receipt, n, options);
  const call = await pollOne(pool, config, { runnerFn:async (_config, _method, _signal, meter) => {
    if (meter && cpu !== null) Object.assign(meter, { cpuMicros:cpu, peakKiB:200+n });
    return outcome === 'verified' ? receipt.result : { failure:outcome };
  } });
  assert.equal(pool.finishCalls, 1);
  assert.deepEqual(pool.receipt, outcome === 'verified' ? receipt.result : null);
  return call;
}

test('retries, publication loss, failure and cancellation stay distinct from final job states', async t => {
  const cfg = fixture(t), ok = job('verified', 3), failed = job('failed'), stopped = job('cancelled');
  const waiting = job('cancelled', 0), verified = job();
  const window = cohort(ok, failed, stopped, waiting, verified);
  await attempt(cfg, ok, 1, 'interrupted', 1500);
  await attempt(cfg, ok, 2, 'interrupted', 2000, { accepted:false });
  await attempt(cfg, ok, 3, 'verified', 3000);
  await attempt(cfg, failed, 1, 'source', 4000);
  await attempt(cfg, stopped, 1, 'interrupted', 5000, { accepted:false });
  await attempt(cfg, verified, 1, 'verified', 1000);
  const out = costReport(window, cfg.accounting, rate);
  assert.deepEqual(out.jobs.states, { verified:2, failed:1, cancelled:2, running:0, queued:0 });
  assert.equal(out.jobs.cancelledBeforeClaim, 1);
  assert.deepEqual(out.queue.firstWaitMillis, { measured:4, missing:0, measuredSum:68, maximum:17 });
  assert.equal(out.queue.cancelledBeforeClaimMillis.measuredSum, 90_000);
  assert.equal(out.queue.retryWaitMillis.missing, 2);
  assert.equal(out.queue.retryWaitMillis.measuredSum, null);
  assert.equal(out.observedAttempts.attempts, 6);
  assert.equal(out.observedAttempts.cpuMicros.measuredSum, 16500);
  assert.equal(out.observedAttempts.peakKiB.maximum, 203);
  assert.equal(out.retries.attempts, 2);
  assert.equal(out.retries.cpuMicros.measuredSum, 5000);
  assert.equal(out.byWorkerOutcome.interrupted.attempts, 3);
  assert.equal(out.byWorkerOutcome.source.attempts, 1);
  for (const key of ['failed','superseded','requeued','cancelled']) assert.equal(out.byDisposition[key].attempts, 1);
  assert.equal(out.pricing.fullEstimateMicros, '17'); // Half up.
  assert.equal(out.pricing.perVerifiedEstimateMicros, '8'); // One rounding, after the division.
  assert.equal(out.pricing.settledExpense, null);
  assert.equal(out.pricing.unpricedObservedAttempts, 0);
  const noRate = costReport(window, cfg.accounting);
  assert.equal(noRate.pricing.measuredEstimateMicros, null);
  assert.equal(noRate.pricing.unpricedObservedAttempts, 6);
  assert.equal(costReport(window, cfg.accounting, { ...rate, microsPerHour:'0' }).pricing.fullEstimateMicros, '0');
  const encoded = JSON.stringify(out);
  for (const privateItem of [cfg.root, job().projectHash, method.expected, method.pin, ok.id,
    ticket(ok.id, method.pin, 1), instant(0), window.submissionsSha256]) assert.ok(!encoded.includes(privateItem));
  for (const file of readdirSync(cfg.accounting)) {
    const path = join(cfg.accounting, file), text = readFileSync(path,'utf8');
    assert.equal(statSync(path).mode & 0o777, 0o600);
    for (const omitted of [ok.id, ok.projectHash, cfg.root, method.pin, method.expected]) assert.ok(!text.includes(omitted));
  }
});

test('missing starts, unfinished attempts, open jobs and absent CPU measurements never become zero costs', async t => {
  const cfg = fixture(t), ok = job('verified', 3), pool = database(ok, 2);
  await startClaim(cfg.accounting, pool, pool.row, () => assert.fail());
  await attempt(cfg, ok, 3, 'verified', 2500);
  const out = costReport(cohort(ok), cfg.accounting, rate);
  assert.equal(out.byDisposition.missing.attempts, 1);
  assert.equal(out.evidence.possibleAbandonments, 1);
  assert.equal(out.pricing.unpricedObservedAttempts, 2);
  assert.equal(out.pricing.reason, 'uncaptured-usage');
  assert.equal(out.pricing.measuredEstimateMicros, '3');
  assert.equal(out.pricing.perVerifiedEstimateMicros, null);
  const pending = job('queued', 1);
  assert.equal((await attempt(cfg, pending, 1, 'interrupted', null)).accounting, 'unmeasured');
  const partial = costReport(cohort(pending), cfg.accounting, rate);
  assert.equal(partial.pricing.reason, 'open-jobs');
  assert.equal(partial.pricing.measuredEstimateMicros, null);
  assert.equal(partial.observedAttempts.cpuMicros.measuredSum, null);
  assert.equal(partial.observedAttempts.wallMillis.measured, 1);
  assert.equal(costReport({ ...cohort(ok), submitted:null, submissionsSha256:null }, cfg.accounting, rate)
    .pricing.reason, 'unreconciled-jobs');
  assert.equal(costReport(cohort(job('cancelled', 0)), cfg.accounting, rate).pricing.reason, 'no-measured-attempts');
});

test('receipt boundaries, future attempts and numerical consistency fail closed', async t => {
  const cfg = fixture(t), mine = job(), other = job('failed');
  await attempt(cfg, mine, 1, 'verified', 5100);
  const before = costReport(cohort(mine), cfg.accounting, rate);
  await attempt(cfg, other, 1, 'source', 987650);
  assert.deepEqual(costReport(cohort(mine), cfg.accounting, rate), before);
  for (const change of [{ result:{ ...mine.result, cpuMillis:2 } }, { attempts:0, state:'cancelled', result:null },
    { state:'failed', failure:'source', result:null }])
    assert.throws(() => costReport(cohort({ ...mine, ...change }), cfg.accounting));
  for (const extra of [{ unit:'worker-hour' }, { currency:'SECRET' }, { microsPerHour:3 },
    { microsPerHour:'-1' }, { microsPerHour:'1.1' }, { opaque:'injected' }])
    assert.throws(() => costReport(cohort(mine), cfg.accounting, { ...rate, ...extra }));
  const file = join(cfg.accounting, '0002.json');
  const original = readFileSync(file, 'utf8');
  writeFileSync(file, original.replace('5100','5101'));
  assert.throws(() => costReport(cohort(mine), cfg.accounting));
  writeFileSync(file, original);
  unlinkSync(file);
  assert.throws(() => costReport(cohort(mine), cfg.accounting));
});

test('metering never substitutes for lease checks and cannot overwrite a successful database commit', async t => {
  const cfg = fixture(t), cancelled = job('cancelled'), pool = database(cancelled, 1, { accepted:false, alive:false });
  const result = await pollOne(pool, cfg, { heartbeat:5, runnerFn:async (_, __, signal, meter) => {
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once:true }));
    Object.assign(meter, { cpuMicros:3200, peakKiB:100 });
    return { failure:'interrupted' };
  } });
  assert.ok(pool.renewals > 0);
  assert.equal(result.outcome, 'superseded');
  assert.equal(costReport(cohort(cancelled), cfg.accounting).byDisposition.cancelled.cpuMicros.measuredSum, 3200);
  const ok = job(), done = database(ok, 1);
  const badFile = join(cfg.accounting, 'stray');
  const answer = await pollOne(done, cfg, { runnerFn:async () => { writeFileSync(badFile, ''); return ok.result; } });
  assert.equal(answer.accounting, 'incomplete');
  assert.equal(answer.outcome, 'verified');
  assert.deepEqual(done.receipt, ok.result);
  assert.equal(done.finishCalls, 1);
  await assert.rejects(pollOne(done, cfg));
  assert.equal(done.finishCalls, 1);
  unlinkSync(badFile);
  assert.equal(costReport(cohort(ok), cfg.accounting, rate).pricing.fullEstimateMicros, null);
  const uncertain = job(), lost = database(uncertain, 1, { finishError:true });
  await assert.rejects(pollOne(lost, cfg, { runnerFn:async (_, __, ___, meter) => {
    Object.assign(meter, { cpuMicros:51000, peakKiB:90 });
    return uncertain.result;
  } }));
  assert.equal(costReport(cohort(uncertain), cfg.accounting, rate).pricing.reason, 'unconfirmed-publication');
});

test('the unmetered worker keeps the original receipt, invocation, reads and output', async t => {
  const config = fixture(t), receipt = job(), pool = database(receipt, 1);
  delete config.accounting;
  const answer = await pollOne(pool, config, { runnerFn:async (...args) => {
    assert.equal(args.length, 3);
    return receipt.result;
  } });
  assert.deepEqual(answer, { method:'chb-annotations', attempt:1, outcome:'verified' });
  assert.deepEqual(pool.receipt, receipt.result);
  assert.equal(pool.queries, 3);
});

test('lost ownership at the accounting read stops work and leaves gaps explicit', async t => {
  const cfg = fixture(t);
  for (const failedRead of [false, true]) {
    const receipt = job('cancelled'), pool = database(receipt, 1, { accepted:false });
    const standard = pool.query;
    pool.query = async (sql, args) => {
      if (!sql.includes(' AS age')) return standard(sql,args);
      if (failedRead) throw Error('Unavailable');
      return { rows:[] };
    };
    let aborted;
    const reply = await pollOne(pool, cfg, { runnerFn:async (_, __, signal) => {
      aborted = signal.aborted;
      return { failure:'interrupted' };
    } });
    assert.equal(aborted, true);
    assert.equal(reply.outcome, 'superseded');
    assert.equal(reply.accounting, failedRead ? 'incomplete' : 'unmeasured');
    assert.equal(pool.finishCalls, 1);
    const report = costReport(cohort(receipt), cfg.accounting, rate);
    assert.equal(report.queue.firstWaitMillis.missing, 1);
    assert.equal(report.pricing.reason, 'uncaptured-usage');
  }
});

test('empty generated input measures an ordinary child failure without storing output', {
  skip:process.platform !== 'linux',
}, async t => {
  const cfg = fixture(t), failed = job('failed');
  const env = { REPLAY_METHODS:method.kind, REPLAY_PYTHON:python, REPLAY_CHB_DIR:cfg.cache };
  assert.equal(workerConfig(env).accounting, undefined);
  assert.throws(() => workerConfig({ ...env, REPLAY_ACCOUNTING_DIR:cfg.cache }));
  const production = workerConfig({ ...env, REPLAY_ACCOUNTING_DIR:cfg.accounting });
  const answer = await pollOne(database(failed, 1), production);
  assert.deepEqual(answer, { method:'chb-annotations', attempt:1, outcome:'source', accounting:'recorded' });
  const summary = costReport(cohort(failed), cfg.accounting, rate);
  assert.ok(summary.byDisposition.failed.cpuMicros.measuredSum > 0);
  assert.ok(summary.byDisposition.failed.wallMillis.measuredSum > 0);
  assert.ok(summary.byDisposition.failed.peakKiB.maximum > 0);
  assert.equal(summary.pricing.perVerifiedEstimateMicros, null);
});

test('monitor reaps cancellation and retains child usage via the dedicated pipe', {
  skip:process.platform !== 'linux', timeout:20_000,
}, async t => {
  const { root } = fixture(t), file = join(root, 'replay_usage.py');
  copyFileSync(monitor, file);
  writeFileSync(join(root,'replay_cpu.py'), 'import time\nprint("started",flush=True)\ntime.sleep(15)\n');
  const child = spawn(python, ['-I','-B',file,'chb-annotations',root,'text-summaries-only'], {
    shell:false, env:{}, stdio:['ignore','pipe','ignore','pipe'],
  });
  const meter = {}, finish = capture(child.stdio[3], meter);
  child.stdout.once('data', () => child.stdio[3].write('x'));
  const status = await new Promise((resolve,reject) => child.once('close',resolve).once('error',reject));
  finish();
  assert.equal(status, 4);
  assert.ok(meter.cpuMicros > 0 && meter.peakKiB > 0);
});

test('private bounded canonical inputs and aggregate-only CLI output', t => {
  const { root, accounting } = fixture(t), receipt = job(), original = cohort(receipt);
  const input = join(root, 'window.json'), prices = join(root,'prices.json');
  writeFileSync(input, JSON.stringify(original, null, 2), { mode:0o600 });
  writeFileSync(prices, JSON.stringify(rate), { mode:0o600 });
  const cli = fileURLToPath(new URL('../scripts/replay-costs.mjs', import.meta.url));
  const run = () => spawnSync(process.execPath, [cli,accounting,input,prices],
    { env:{}, encoding:'utf8', timeout:30_000 });
  const ok = run();
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).pricing.reason, 'uncaptured-usage');
  for (const hidden of [receipt.id, method.pin, root]) assert.ok(!ok.stdout.includes(hidden));
  writeFileSync(prices, '{"unit":"cpu-hour","unit":"cpu-hour","currency":"USD","microsPerHour":"90"}');
  const bad = run();
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, '');
  assert.ok(!bad.stderr.includes(root));
  const linked = join(root,'alias');
  linkSync(input, linked);
  assert.throws(() => readInput(input));
  unlinkSync(linked);
  symlinkSync(input, linked);
  assert.throws(() => readInput(linked));
  chmodSync(input, 0o644);
  assert.throws(() => readInput(input));
  chmodSync(accounting, 0o755);
  assert.throws(() => ledger(accounting));
  assert.throws(() => accountDirectory(accounting, []));
});
