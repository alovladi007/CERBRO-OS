// Only aggregate, fixed public methods are eligible. This never serializes a
// project into a job, and never sends a user's environment to a worker.
import { randomUUID } from 'node:crypto';
import { fingerprint } from './replay-methods.mjs';

export const REPLAY_SCHEMA = `
CREATE TABLE IF NOT EXISTS cerebro_replays (
  id uuid PRIMARY KEY, team_id text NOT NULL REFERENCES cerebro_teams ON DELETE CASCADE,
  project_id text NOT NULL, revision integer NOT NULL CHECK (revision > 0),
  project_hash text NOT NULL, requester text NOT NULL REFERENCES cerebro_users ON DELETE CASCADE,
  method text NOT NULL, pin text NOT NULL, spec jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('queued','running','cancelled','failed','verified')),
  created timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  lease uuid, deadline timestamptz, result jsonb, failure text,
  reviewer text REFERENCES cerebro_users ON DELETE SET NULL, verdict text CHECK(verdict IN ('accepted','investigate')),
  reviewed timestamptz, FOREIGN KEY (team_id,project_id) REFERENCES cerebro_projects(owner,id) ON DELETE CASCADE,
  CHECK ((state = 'running') = (lease IS NOT NULL AND deadline IS NOT NULL)),
  CHECK ((state = 'verified') = (result IS NOT NULL)),
  CHECK (verdict IS NULL OR (state='verified' AND reviewed IS NOT NULL)),
  CHECK (reviewer IS NULL OR reviewer <> requester));
CREATE INDEX IF NOT EXISTS cerebro_replays_team ON cerebro_replays(team_id, created DESC);
CREATE INDEX IF NOT EXISTS cerebro_replays_available ON cerebro_replays(state, created);
CREATE UNIQUE INDEX IF NOT EXISTS cerebro_replays_unique_active
 ON cerebro_replays(team_id,project_id,revision,pin) WHERE state IN ('queued','running');
`;

const fail = (status, message) => Object.assign(Error(message), { status });
const sameKeys = (obj, ...keys) => Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
const current = (p, row) => p && p.revision === row.revision && fingerprint(p.project) === row.project_hash;
const present = (row, project, user, canWrite) => ({
  id: row.id, teamId: row.team_id, projectId: row.project_id, revision: row.revision,
  projectHash: row.project_hash, current: !!current(project, row), method: row.spec, state: row.state,
  created: row.created, updated: row.updated, attempts: row.attempts, result: row.result,
  failure: row.failure, requestedByMe: row.requester === user.id, canWrite,
  review: row.verdict ? { verdict: row.verdict, at: row.reviewed, byMe: row.reviewer === user.id,
    reviewerDeleted: !row.reviewer } : null
});

// Called inside the same transaction as membership, revision and activity log.
export async function manageReplay(client, { action, data, methods, user, team, projects, record }) {
  const membership = team.members.find(m => m.userId === user.id);
  if (!membership) throw fail(404, 'Team not found.');
  const canWrite = ['owner','editor'].includes(membership.role);
  const project = id => projects.find(p => p.teamId === team.id && p.id === id);
  const view = row => present(row, project(row.project_id), user, canWrite);
  if (action === 'list') {
    const { rows } = await client.query('SELECT * FROM cerebro_replays WHERE team_id=$1 ORDER BY created DESC,id', [team.id]);
    return { methods, jobs: rows.map(view) };
  }
  if (!canWrite) throw fail(403, 'Only an owner or editor can change research jobs.');
  if (action === 'request') {
    const p = project(data.projectId);
    const method = methods.find(m => m.kind === data.method);
    if (!sameKeys(data, 'method', 'projectId', 'revision') || !method || !Number.isSafeInteger(data.revision) || typeof data.projectId !== 'string')
      throw fail(400, 'Select one available public analysis and a published revision.');
    if (!p) throw fail(404, 'Team project not found.');
    if (p.revision !== data.revision) throw fail(409, 'Refresh the published project revision first.');
    const { rows } = await client.query(`SELECT * FROM cerebro_replays WHERE team_id=$1 ORDER BY created DESC`, [team.id]);
    const active = rows.filter(r => ['queued','running'].includes(r.state));
    const existing = active.find(r => r.project_id === p.id && r.revision === p.revision && r.pin === method.pin);
    if (existing) return view(existing);
    if (active.length >= 3 || rows.length >= 100) throw fail(409, 'A team can hold three active runs and 100 total. Archive a finished run before removing it.');
    const { rows: [row] } = await client.query(`INSERT INTO cerebro_replays
        (id, team_id, project_id, revision, project_hash, requester, method, pin, spec, state)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'queued') RETURNING *`,
      [randomUUID(), team.id, p.id, p.revision, fingerprint(p.project), user.id, method.kind, method.pin, method]);
    record('replay.queued', p.id);
    return view(row);
  }
  if (!validId(data.id) || !sameKeys(data, ...(action === 'review' ? ['id','verdict'] : ['id']))) throw fail(400, 'Invalid research job request.');
  const { rows: [row] } = await client.query('SELECT * FROM cerebro_replays WHERE team_id=$1 AND id=$2 FOR UPDATE', [team.id, data.id]);
  if (!row) throw fail(404, 'Research job not found.');
  const active = ['queued','running'].includes(row.state);
  if (action === 'remove') {
    if (membership.role !== 'owner') throw fail(403, 'Only a team owner can remove a run.');
    if (active) throw fail(409, 'Cancel an active job before removing it.');
    await client.query('DELETE FROM cerebro_replays WHERE id=$1', [row.id]);
    record('replay.removed', row.project_id);
    return { removed: true };
  }
  if (action === 'cancel') {
    if (!active) throw fail(409, 'The job has already ended.');
    const { rows: [next] } = await client.query(`UPDATE cerebro_replays SET state='cancelled',lease=NULL,
        deadline=NULL,updated=clock_timestamp() WHERE id=$1 RETURNING *`, [row.id]);
    record('replay.cancelled', row.project_id);
    return view(next);
  }
  if (action !== 'review' || !['accepted','investigate'].includes(data.verdict)) throw fail(400, 'Select a review decision.');
  if (row.requester === user.id) throw fail(403, 'A second team member must review the analysis.');
  if (row.state !== 'verified' || row.verdict || !current(project(row.project_id),row))
    throw fail(409, 'Review requires an unreviewed, verified result at the current project revision.');
  const { rows: [next] } = await client.query(`UPDATE cerebro_replays SET reviewer=$2,verdict=$3,reviewed=clock_timestamp(),
      updated=clock_timestamp() WHERE id=$1 RETURNING *`, [row.id,user.id,data.verdict]);
  record('replay.' + data.verdict, row.project_id);
  return view(next);
}

// A short database lease allows another worker to resume after process loss.
// Each attempt has a new token, and stale workers cannot publish a result.
export async function claimReplay(pool, methods) {
  if (!methods.length) return null;
  const pins = methods.map(m => m.pin);
  await pool.query(`UPDATE cerebro_replays SET state='failed',failure='interrupted',lease=NULL,deadline=NULL,
    updated=clock_timestamp() WHERE state='running' AND attempts>=3 AND deadline<=clock_timestamp()`);
  const { rows: [item] } = await pool.query(`WITH ready AS (
    SELECT id FROM cerebro_replays WHERE pin=ANY($1) AND attempts<3 AND
    (state='queued' OR (state='running' AND deadline<=clock_timestamp()))
    ORDER BY created,id LIMIT 1 FOR UPDATE SKIP LOCKED)
    UPDATE cerebro_replays q SET state='running',attempts=attempts+1,lease=$2,
      updated=clock_timestamp(),deadline=clock_timestamp()+interval '90 seconds'
    FROM ready WHERE q.id=ready.id RETURNING q.id,q.lease,q.pin,q.method,q.attempts`, [pins,randomUUID()]);
  return item ?? null;
}

export async function renewReplay(pool, job) {
  const q = await pool.query(`UPDATE cerebro_replays SET deadline=clock_timestamp()+interval '90 seconds'
      WHERE id=$1 AND lease=$2 AND state='running' AND deadline>clock_timestamp()`, [job.id,job.lease]);
  return q.rowCount === 1;
}

const reasons = new Set(['interrupted','timeout','memory','source','mismatch','worker']);
export async function finishReplay(pool, job, method, result) {
  if (!method || method.pin !== job.pin || method.kind !== job.method) throw Error('Worker method mismatch.');
  const reason = result.failure ?? null;
  if (reason !== null ? !reasons.has(reason) : !sameKeys(result, 'fingerprint','peakKiB','cpuMillis','wallMillis','python') ||
      result.fingerprint !== method.expected || !['peakKiB','cpuMillis','wallMillis'].every(key => Number.isSafeInteger(result[key]) && result[key]>=0) ||
      typeof result.python !== 'string' || !/^3\.\d{1,2}\.\d{1,2}$/.test(result.python)) throw Error('Invalid worker receipt.');
  const status = reason === null ? 'verified' : reason === 'interrupted' && job.attempts < 3 ? 'queued' : 'failed';
  const q = await pool.query(`UPDATE cerebro_replays SET state=$3,lease=NULL,deadline=NULL,result=$4,failure=$5,
      updated=clock_timestamp() WHERE id=$1 AND lease=$2 AND state='running' AND deadline>clock_timestamp()`,
    [job.id,job.lease,status, reason === null ? result : null, status === 'failed' ? reason : null]);
  return q.rowCount === 1;
}
