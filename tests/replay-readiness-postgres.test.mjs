// Disposable fixture only. Neither the service nor reader URL is taken from the environment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { startPostgres, unavailable } from './postgres-fixture.mjs';
import { PostgresStore } from '../server/sync-postgres.mjs';
import { getMethods } from '../server/replay-methods.mjs';
import { manageReplay, claimReplay } from '../server/replay-queue.mjs';
import { run } from '../scripts/replay-readiness.mjs';

const secret = () => randomBytes(32).toString('hex');
async function provisionReader(pool, databaseUrl) {
  const { rows:[{ database }] } = await pool.query('SELECT current_database() AS database');
  assert.ok(/^t[0-9]+$/.test(database));
  const password = secret();
  await pool.query("CREATE ROLE queue_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD '" + password + "'");
  await pool.query('GRANT CONNECT ON DATABASE ' + database + ' TO queue_reader');
  await pool.query('GRANT USAGE ON SCHEMA public TO queue_reader');
  await pool.query('GRANT SELECT(method, pin, state, attempts, deadline) ON public.cerebro_replays TO queue_reader');
  const columns = await pool.query(`
    SELECT column_name, privilege_type FROM information_schema.column_privileges
    WHERE table_schema='public' AND table_name='cerebro_replays' AND grantee='queue_reader'
    ORDER BY column_name`);
  assert.deepEqual(columns.rows.map(r => r.column_name), ['attempts', 'deadline', 'method', 'pin', 'state']);
  assert.ok(columns.rows.every(r => r.privilege_type === 'SELECT'));
  // Retain the fixture's socket query or assigned loopback address.
  const url = databaseUrl.replace(/^postgresql:\/\/cerebro(?::[0-9a-f]+)?@/, 'postgresql://queue_reader:' + password + '@');
  assert.ok(url !== databaseUrl);
  return url;
}

test('PostgreSQL queue check with five column grants holds expired, stranded and hidden work', { skip:unavailable }, async () => {
  const pg = startPostgres();
  let store;
  try {
    const databaseUrl = await pg.database();
    store = await PostgresStore.connect({ databaseUrl, key:secret() });
    const pool = store.pool;
    const reader = await provisionReader(pool, databaseUrl);
    const user = { id:randomUUID(), username:'generated-owner' };
    const team = { id:randomUUID(), name:'Generated', invites:[], members:[{ userId:user.id, role:'owner' }] };
    const projects = Array.from({ length:3 }, () =>
      ({ id:randomUUID(), teamId:team.id, revision:1, project:{ name:'Generated private content' } }));
    await store.importState({ users:[user], teams:[team], projects, audit:[], sessions:[], version:1 });
    const list = 'chb-annotations,eeg-integrity';
    const methods = getMethods(list);
    const request = (action, data) => store.run('SERIALIZABLE', client =>
      manageReplay(client, { action, data, methods, user, team, projects, record:() => {} }));
    const submit = i => request('request', { method:methods[i % 2].kind, projectId:projects[i].id, revision:1 });
    const oldPin = secret(), unknown = 'unregistered-' + secret();
    const hidden = [oldPin, unknown, reader, user.id, user.username, team.id, projects[0].project.name, ...projects.map(p => p.id)];
    const snapshot = async () => JSON.stringify((await pool.query('SELECT * FROM public.cerebro_replays ORDER BY id')).rows);
    async function inspect(status, selected = list, strict = false) {
      const before = await snapshot();
      const result = await run(strict ? ['--require-drained'] : [],
        { REPLAY_CHECK_DATABASE_URL:reader, REPLAY_METHODS:selected });
      assert.equal(result.report.status, status);
      const expected = status === 'check-unavailable' ? 1 : ['drained','compatible-queue'].includes(status) ? 0 : 2;
      assert.equal(result.exitCode, expected);
      assert.ok(hidden.every(value => !JSON.stringify(result).includes(value)));
      assert.ok(await snapshot() === before, 'the reader must leave all generated rows unchanged');
      return result.report;
    }
    await inspect('drained');
    const first = await submit(0);
    hidden.push(first.id);
    assert.equal((await inspect('compatible-queue')).exact[0].queued, 1);
    await inspect('drain-required', list, true);
    assert.equal((await inspect('drain-incompatible-work', methods[1].kind)).orphaned.byCause.unselected, 1);

    const job = await claimReplay(pool, methods);
    hidden.push(job.lease);
    assert.equal((await inspect('wait-for-running-work')).totals.leased, 1);
    const expire = () => pool.query("UPDATE public.cerebro_replays SET deadline=clock_timestamp()-interval '1 second' WHERE id=$1", [first.id]);
    await expire();
    assert.equal((await inspect('wait-for-running-work')).exact[0].expiredBelowLimit, 1);
    for (const expected of [2,3]) {
      assert.equal((await claimReplay(pool, methods)).attempts, expected);
      await expire();
    }
    assert.equal((await inspect('wait-for-running-work')).totals.expiredAtLimit, 1);

    const second = await submit(1), third = await submit(2);
    hidden.push(second.id, third.id);
    await pool.query('UPDATE public.cerebro_replays SET pin=$1 WHERE id=$2', [oldPin, second.id]);
    await pool.query('UPDATE public.cerebro_replays SET method=$1,pin=$2 WHERE id=$3', [unknown,oldPin,third.id]);
    const drifted = await inspect('drain-incompatible-work');
    assert.equal(drifted.totals.active, 3);
    assert.equal(drifted.orphaned.queued, 2);
    assert.deepEqual(drifted.orphaned.byCause, { unselected:1, differentPin:1, methodMismatch:0 });
    // A selected pin paired with the wrong method must hold the migration before any claims.
    await pool.query('UPDATE public.cerebro_replays SET pin=$1 WHERE id=$2', [methods[0].pin, third.id]);
    assert.equal((await inspect('inspect-inconsistent-work')).orphaned.byCause.methodMismatch, 1);
    await pool.query('UPDATE public.cerebro_replays SET attempts=3 WHERE id=$1', [second.id]);
    await pool.query('UPDATE public.cerebro_replays SET attempts=0 WHERE id=$1', [first.id]);
    const invalid = await inspect('inspect-inconsistent-work');
    assert.equal(invalid.totals.invalidQueued, 1);
    assert.equal(invalid.totals.invalidRunning, 1);

    await pool.query('ALTER TABLE public.cerebro_replays ENABLE ROW LEVEL SECURITY');
    await inspect('check-unavailable');
    await pool.query('ALTER TABLE public.cerebro_replays DISABLE ROW LEVEL SECURITY');
    for (const { id } of [first, second, third]) await request('cancel', { id });
    assert.equal((await inspect('drained', list, true)).totals.active, 0);
  } finally {
    try { await store?.close(); } finally { pg.stop(); }
  }
});
