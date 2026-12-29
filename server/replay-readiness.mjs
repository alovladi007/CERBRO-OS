// A read-only inventory of active jobs for one proposed deployment. The SQL returns
// only local allowlist positions and counts. No project, account, job or lease IDs.
import { checkSource, getMethods } from './replay-methods.mjs';
import { openRecoveryReader } from './sync-postgres.mjs';

const schema = 'cerebro-replay-readiness-v1';
const check = value => { if (!value) throw Error('Cannot verify replay queue readiness.'); };

// Match claimReplay's attempt limit and deadline comparison at one database instant.
// A known pin on another method is dangerous: a worker selects by pin before checking kind.
// GROUPING SETS supplies an independent total, even when there are no active rows.
const aggregate = `
WITH indexed AS (
  SELECT array_position($1::text[], method COLLATE "C") AS m,
         array_position($2::text[], pin COLLATE "C") AS p,
         state, attempts, deadline
  FROM public.cerebro_replays WHERE state IN ('queued','running')
), classified AS (
  SELECT CASE WHEN p IS NOT NULL AND p IS DISTINCT FROM m THEN -2
              WHEN p IS NOT NULL THEN p
              WHEN m IS NOT NULL THEN -1
              ELSE 0 END AS slot,
         CASE WHEN state = 'queued' THEN
                CASE WHEN deadline IS NULL AND attempts BETWEEN 0 AND 2 THEN 'waiting' ELSE 'invalidQueued' END
              WHEN deadline IS NULL OR NOT isfinite(deadline) OR attempts IS NULL OR attempts NOT BETWEEN 1 AND 3
                THEN 'invalidRunning'
              WHEN deadline > statement_timestamp() THEN 'leased'
              WHEN attempts = 3 THEN 'expiredAtLimit'
              ELSE 'expiredBelowLimit' END AS bucket
  FROM indexed
)
SELECT slot, bucket, count(*)::text AS n FROM classified
GROUP BY GROUPING SETS ((slot, bucket), ())`;

const empty = () => ({ waiting:0, invalidQueued:0, leased:0, expiredBelowLimit:0, expiredAtLimit:0, invalidRunning:0 });
function counts(group) {
  const { waiting, invalidQueued, leased, expiredBelowLimit, expiredAtLimit, invalidRunning } = group;
  const queued = waiting + invalidQueued;
  const expired = expiredBelowLimit + expiredAtLimit;
  const running = leased + expired + invalidRunning;
  return { active:queued + running, queued, running, leased, expired, expiredBelowLimit, expiredAtLimit,
    invalidQueued, invalidRunning };
}

function summarize(methods, requireDrained, { rows, rowCount }) {
  const labels = ['unselected', 'differentPin', 'methodMismatch'];
  const groups = new Map(methods.map((_, i) => [i + 1, empty()]));
  labels.forEach((_, i) => groups.set(-i, empty()));
  const all = empty(), missing = empty();
  check(Array.isArray(rows) && rows.length === rowCount && rowCount <= groups.size * Object.keys(all).length + 1);
  let total;
  for (const { slot, bucket, n } of rows) {
    check(typeof n === 'string' && /^(0|[1-9][0-9]{0,15})$/.test(n) && Number.isSafeInteger(Number(n)));
    if (slot === null && bucket === null) {
      check(total === undefined);
      total = Number(n);
      continue;
    }
    const group = groups.get(slot);
    check(group && typeof bucket === 'string' && Object.hasOwn(group, bucket) && !group[bucket] && Number(n) > 0);
    group[bucket] = Number(n);
    all[bucket] += Number(n);
    if (slot <= 0) missing[bucket] += Number(n);
  }
  const active = counts(all), orphaned = counts(missing);
  check(active.active === total);
  const byCause = Object.fromEntries(labels.map((name, i) => [name, counts(groups.get(-i)).active]));
  const exact = methods.map(({ kind, pin }, i) => ({ method:kind, pin, ...counts(groups.get(i + 1)) }));
  let status;
  if (active.invalidQueued || active.invalidRunning || byCause.methodMismatch) status = 'inspect-inconsistent-work';
  else if (orphaned.active) status = 'drain-incompatible-work';
  else if (active.running) status = 'wait-for-running-work';
  else if (!total) status = 'drained';
  else status = requireDrained ? 'drain-required' : 'compatible-queue';
  return { schema, status, ok:status === 'drained' || status === 'compatible-queue', requireDrained,
    totals:active, exact, orphaned:{ ...orphaned, byCause } };
}

export async function replayReadiness({ databaseUrl, methodList, requireDrained = false }, connect = openRecoveryReader) {
  check(typeof databaseUrl === 'string' && /^postgres(?:ql)?:\/\//i.test(databaseUrl) && !/[\s#]/.test(databaseUrl));
  // pg also accepts an empty authority host with a Unix socket in the query.
  // Require an explicit reader, database and host rather than driver defaults.
  const socket = databaseUrl.includes('@/');
  const url = new URL(socket ? databaseUrl.replace('@/', '@localhost/') : databaseUrl);
  check(url.pathname.length > 1 && (url.username || url.searchParams.get('user')) &&
    ((!socket && url.hostname) || url.searchParams.get('host')));
  check(typeof requireDrained === 'boolean');
  const methods = getMethods(methodList);
  check(methods.length || requireDrained);
  check(new Set(methods.map(method => method.pin)).size === methods.length);
  for (const method of methods) checkSource(method.kind);
  const client = await connect(databaseUrl);
  let failed = false, report;
  try {
    client.on('error', () => { failed = true; });
    await client.query('SET LOCAL search_path = pg_catalog');
    await client.query('SET LOCAL row_security = off');
    await client.query("SET LOCAL statement_timeout = '30s'");
    const result = await client.query(aggregate, [methods.map(m => m.kind), methods.map(m => m.pin)]);
    report = summarize(methods, requireDrained, result);
  } finally {
    // End rolls back the read-only transaction, including local session settings.
    await client.end();
  }
  check(!failed);
  return report;
}
