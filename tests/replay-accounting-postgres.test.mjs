// Disposable PostgreSQL with generated projects and worker counters. Never uses DATABASE_URL.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { startPostgres, unavailable } from './postgres-fixture.mjs';
import { PostgresStore } from '../server/sync-postgres.mjs';
import { getMethods } from '../server/replay-methods.mjs';
import { claimReplay, manageReplay } from '../server/replay-queue.mjs';
import { pollOne } from '../scripts/replay-worker.mjs';
import { startClaim } from '../scripts/replay-accounting.mjs';
import { costReport } from '../scripts/replay-costs.mjs';

test('PostgreSQL replay costs reconcile retries, cancellations and a lost worker', { skip:unavailable }, async t => {
  const accounting = mkdtempSync(join(tmpdir(),'cerebro-pg-meter-'));
  t.after(() => rmSync(accounting, { recursive:true, force:true }));
  const pg = startPostgres();
  let store;
  try {
    store = await PostgresStore.connect({ databaseUrl:await pg.database(), key:randomBytes(32).toString('hex') });
    const { pool } = store, methods = getMethods('chb-annotations'), [method] = methods;
    const owner = { id:randomUUID(), username:'owner' }, viewer = { id:randomUUID(), username:'viewer' };
    const team = { id:randomUUID(), name:'Generated', invites:[],
      members:[{ userId:owner.id, role:'owner' },{ userId:viewer.id, role:'viewer' }] };
    const projects = [{ id:'one', teamId:team.id, revision:1, project:{ name:'Generated private project' } }];
    await store.importState({ version:1, users:[owner,viewer], teams:[team], sessions:[], audit:[], projects });

    const activity = [];
    const request = (action, data, user = owner) => store.run('SERIALIZABLE', client =>
      manageReplay(client, { action, data, methods, user, team, projects, record:action => activity.push(action) }));
    const data = { projectId:'one', revision:1, method:method.kind };
    const submissions = [];
    const submit = async () => {
      const queued = await request('request',data);
      submissions.push(queued.id);
      return queued.id;
    };
    const summary = async () => {
      const { jobs } = await request('list',{},viewer);
      const receipts = jobs.map(({ id, revision, projectHash, method, state, created, updated, attempts, result, failure }) =>
        ({ schema:'cerebro-team-replay-v1', id, revision, projectHash, method, state,
          created:created.toISOString(), updated:updated.toISOString(), attempts, result, failure, review:null }));
      const submissionsSha256 = createHash('sha256').update(JSON.stringify([...submissions].sort())).digest('hex');
      const start = new Date(Math.min(...jobs.map(j => j.created.getTime()))-1000).toISOString();
      const end = new Date(Math.max(...jobs.map(j => j.updated.getTime()))+1000).toISOString();
      return costReport({ schema:'cerebro-pilot-window-v1', start, end, submitted:submissions.length,
        submissionsSha256, receipts, setups:null, resumes:null, access:null, cost:null }, accounting);
    };
    const generated = { fingerprint:method.expected, cpuMillis:1, wallMillis:2, peakKiB:50, python:'3.12.1' };
    const run = callback => pollOne(pool, { methods, accounting }, {
      runnerFn:async (_, __, ___, meter) => {
        Object.assign(meter, { cpuMicros:1200, peakKiB:52 });
        return callback();
      },
    });
    await assert.rejects(request('request',data,viewer), { status:403 });
    await submit();
    assert.equal((await run(() => ({ failure:'interrupted' }))).outcome, 'interrupted');
    assert.equal((await run(() => generated)).outcome, 'verified');
    const active = await submit();
    const stopped = await run(async () => {
      await request('cancel', { id:active });
      return { failure:'interrupted' };
    });
    assert.equal(stopped.outcome, 'superseded');
    await request('cancel', { id:await submit() });
    await submit();
    assert.equal((await run(() => ({ failure:'source' }))).outcome, 'source');
    const initial = await summary();
    assert.deepEqual(initial.jobs.states, { verified:1, failed:1, cancelled:2, queued:0, running:0 });
    assert.equal(initial.jobs.cancelledBeforeClaim, 1);
    assert.equal(initial.queue.firstWaitMillis.measured, 3);
    assert.equal(initial.retries.attempts, 1);
    assert.equal(initial.byDisposition.cancelled.attempts, 1);
    assert.equal(initial.observedAttempts.cpuMicros.measuredSum, 4800);
    assert.equal(initial.pricing.fullEstimateMicros, null);

    await submit();
    const abandoned = await claimReplay(pool,methods);
    await startClaim(accounting,pool,abandoned,() => assert.fail());
    await pool.query("UPDATE cerebro_replays SET deadline=clock_timestamp()-interval '1 second' WHERE id=$1 AND lease=$2",
      [abandoned.id, abandoned.lease]);
    assert.equal((await run(() => generated)).attempt, 2);
    const after = await summary();
    assert.equal(after.evidence.possibleAbandonments, 1);
    assert.equal(after.observedAttempts.cpuMicros.missing, 1);
    assert.equal(after.jobs.states.verified, 2);
    assert.equal(activity.filter(action => action === 'replay.queued').length, 5);
    assert.equal(activity.filter(action => action === 'replay.cancelled').length, 2);
    const text = JSON.stringify(after);
    for (const value of [...submissions, team.id, owner.id, viewer.id, abandoned.lease, method.pin, accounting])
      assert.ok(!text.includes(value));
  } finally {
    try { await store?.close(); } finally { pg.stop(); }
  }
});
