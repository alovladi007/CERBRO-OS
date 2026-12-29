// Recovery evidence for a quiescent PostgreSQL pilot. No migrations and no writes to either database.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { openRecoveryReader, PostgresStore } from './sync-postgres.mjs';
import { fingerprint } from './replay-methods.mjs';
import { openComment } from './team-comments.mjs';

const schema = 'cerebro-restore-inventory-v2';
const kinds = ['users', 'teams', 'projects', 'plans', 'audit', 'replays', 'comments'];
const maxRows = 100_000;
export const maxReceipt = 16 * 1024 * 1024;
const valid = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const requireCheck = ok => { if (!ok) throw Error('PostgreSQL recovery evidence could not be verified.'); };
function credentials({ key, evidenceKey }) {
  requireCheck(typeof key === 'string' && /^[0-9a-fA-F]{64}$/.test(key) &&
    valid(evidenceKey) && key.toLowerCase() !== evidenceKey);
}
const mac = (secret, ...data) => createHmac('sha256', Buffer.from(secret, 'hex'))
  .update(JSON.stringify([schema, ...data])).digest('hex');
export const receiptDigest = bytes => createHash('sha256').update(bytes).digest('hex');
const integer = n => Number.isSafeInteger(n) && n >= 0;

// A restore must discard sessions and team invitations. No state (including
// leases) from queued/running jobs can be used to qualify a recovery point.
const queries = {
  users: `SELECT id, to_jsonb(u)::text AS body,
    (id = doc->>'id' AND username = doc->>'username' AND
     oidc IS NOT DISTINCT FROM ((doc->'oidc'->>'issuer') || ' ' || (doc->'oidc'->>'subject'))) AS valid
    FROM public.cerebro_users u`,
  teams: `SELECT id, jsonb_build_object('id', id, 'members', member_ids, 'team', doc - 'invites')::text AS body,
    jsonb_array_length(doc->'invites') AS invitations,
    (id = doc->>'id' AND jsonb_typeof(doc->'members') = 'array' AND jsonb_typeof(doc->'invites') = 'array'
      AND member_ids = ARRAY(SELECT elem->>'userId' FROM jsonb_array_elements(doc->'members') elem)
      AND invite_hashes = ARRAY(SELECT elem->>'hash' FROM jsonb_array_elements(doc->'invites') elem)
      AND cardinality(member_ids) = (SELECT count(DISTINCT m) FROM unnest(member_ids) m)
      AND EXISTS(SELECT FROM jsonb_array_elements(doc->'members') elem WHERE elem->>'role' = 'owner')
      AND NOT EXISTS(SELECT FROM jsonb_array_elements(doc->'members') elem
        LEFT JOIN public.cerebro_users u ON u.id=elem->>'userId'
        WHERE u.id IS NULL OR coalesce(elem->>'role','') NOT IN ('owner','editor','viewer'))
      AND NOT EXISTS(SELECT FROM public.cerebro_users u WHERE u.id=t.id)) AS valid
    FROM public.cerebro_teams t`,
  projects: 'SELECT owner, id, user_id, team_id, body FROM public.cerebro_projects',
  plans: `SELECT id, to_jsonb(p)::text AS body,
    (id=doc->>'id' AND user_id=doc->>'userId') AS valid FROM public.cerebro_plans p`,
  audit: `SELECT id, to_jsonb(a)::text AS body,
    (id=doc->>'id' AND user_id=doc->>'userId' AND at=doc->>'at') AS valid FROM public.cerebro_audit a`,
  replays: `SELECT id, to_jsonb(r)::text AS body, state IN ('queued','running') AS active, true AS valid
    FROM public.cerebro_replays r`,
  comments: `SELECT c.id, c.team_id, c.project_id, c.revision, c.author, c.created_at, c.body, c.resolved_at,
      c.created_at::text AS created_stamp, c.resolved_at::text AS resolved_stamp,
      (EXISTS (SELECT FROM public.cerebro_users u WHERE u.id = c.author)
       AND EXISTS (SELECT FROM public.cerebro_teams t WHERE t.id = c.team_id)) AS valid
    FROM public.cerebro_comments c`
};

// Keep only revision hashes and thread relationships between cursor batches. Team
// membership can change, and deleting an account can leave replies without a root.
export class CommentInventory {
  #projects = new Map();
  #threads = new Map();
  #decoder;
  constructor(decoder) { this.#decoder = decoder; }

  inspect(row) {
    requireCheck(row.valid === true && typeof row.created_stamp === 'string' &&
      (row.resolved_at === null ? row.resolved_stamp === null : typeof row.resolved_stamp === 'string'));
    const comment = openComment(this.#decoder, row);
    const { id, parentId, teamId, projectId, revision, projectHash, protocol, resolvedAt } = comment;
    const key = fingerprint([teamId, projectId]);
    const history = this.#projects.get(key) ?? new Map();
    const target = history.get(revision) ?? { hash:projectHash, protocols:new Set() };
    requireCheck(target.hash === projectHash);
    if (protocol) target.protocols.add(fingerprint(protocol));
    history.set(revision, target);
    this.#projects.set(key, history);
    // A reply can arrive first. A prospective parent must have the same scope
    // as all of its replies and must never turn out to be a reply itself.
    const root = parentId ?? id;
    const scope = fingerprint([teamId, projectId, revision, projectHash, protocol]);
    requireCheck(!this.#threads.has(root) || this.#threads.get(root) === scope);
    if (parentId !== null) {
      requireCheck(resolvedAt === null && id !== parentId && !this.#threads.has(id));
      this.#threads.set(id, null);
    }
    this.#threads.set(root, scope);
    // pg converts timestamptz to Date. Commit the exact UTC values as well so
    // sub-millisecond differences survive that conversion.
    return fingerprint([comment, row.created_stamp, row.resolved_stamp]);
  }

  // Process projects last. Only the current revision has an independently
  // available document. Never compare an older protocol to today's title.
  project(doc) {
    if (!doc.teamId) return;
    const key = fingerprint([doc.teamId, doc.id]);
    const history = this.#projects.get(key);
    if (!history) return;
    for (const revision of history.keys()) requireCheck(revision <= doc.revision);
    const current = history.get(doc.revision);
    if (current) {
      requireCheck(current.hash === fingerprint(doc.project));
      if (current.protocols.size) {
        requireCheck(Array.isArray(doc.project.protocols));
        for (const { title, version = 1 } of doc.project.protocols) {
          current.protocols.delete(fingerprint({title, version}));
        }
        requireCheck(current.protocols.size === 0);
      }
    }
    this.#projects.delete(key);
  }

  finish() { requireCheck(this.#projects.size === 0); }
}

async function inventory({ databaseUrl, key, evidenceKey }, salt) {
  requireCheck(valid(salt) && typeof databaseUrl === 'string' && databaseUrl.trim());
  // Use the established project decoder without opening a writable store or running DDL.
  const decoder = new PostgresStore(null, Buffer.from(key, 'hex'), () => {});
  const comments = new CommentInventory(decoder);
  const rows = Object.fromEntries(kinds.map(kind => [kind, null]));
  const exposure = { sessions: 0, invitations: 0, activeJobs: 0 };
  let n = 0;
  const client = await openRecoveryReader(databaseUrl);
  try {
    await client.query('SET LOCAL search_path = pg_catalog');
    await client.query('SET LOCAL row_security = off');
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    await client.query("SET LOCAL DateStyle = 'ISO, YMD'");
    const sentinel = await client.query('SELECT body FROM public.cerebro_key_check WHERE singleton');
    const marker = { userId: 'cerebro:postgres:key-check', id: 'v1' };
    requireCheck(sentinel.rowCount === 1 && isDeepStrictEqual(marker,
      decoder.open({ owner: marker.userId, id: marker.id, body: sentinel.rows[0].body })));
    exposure.sessions = Number((await client.query('SELECT count(*) AS n FROM public.cerebro_sessions')).rows[0].n);
    requireCheck(integer(exposure.sessions));
    for (const kind of [...kinds.filter(k => k !== 'projects'), 'projects']) {
      const entries = new Map();
      await client.query('DECLARE evidence_cursor NO SCROLL CURSOR FOR ' + queries[kind]);
      for (;;) {
        const batch = await client.query(kind === 'projects' ?
          'FETCH FORWARD 1 FROM evidence_cursor' : 'FETCH FORWARD 128 FROM evidence_cursor');
        if (!batch.rowCount) break;
        for (const row of batch.rows) {
          requireCheck(++n <= maxRows && typeof row.id === 'string' && row.id);
          let identity = row.id, content = row.body;
          if (kind === 'projects') {
            const doc = decoder.open(row);
            requireCheck((doc.userId ?? null) === row.user_id && (doc.teamId ?? null) === row.team_id &&
              Boolean(row.user_id) !== Boolean(row.team_id) && Number.isSafeInteger(doc.revision) && doc.revision >= 1);
            comments.project(doc);
            identity = [row.owner, row.id];
            content = fingerprint(doc);
          } else if (kind === 'comments') {
            content = comments.inspect(row);
          } else {
            requireCheck(row.valid === true && typeof content === 'string');
          }
          if (kind === 'teams') {
            requireCheck(integer(row.invitations));
            exposure.invitations += row.invitations;
          }
          if (kind === 'replays' && row.active) exposure.activeJobs++;
          const id = mac(evidenceKey, salt, kind, 'id', identity);
          requireCheck(!entries.has(id));
          entries.set(id, mac(evidenceKey, salt, kind, 'body', id, content));
        }
      }
      await client.query('CLOSE evidence_cursor');
      rows[kind] = [...entries].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
    }
    comments.finish();
    await client.query('COMMIT');
    return { rows, exposure };
  } finally {
    // Disconnecting also rolls back any incomplete read-only transaction.
    await client.end().catch(() => {});
  }
}

export async function captureInventory(config) {
  credentials(config);
  const salt = randomBytes(32).toString('hex');
  const captured = new Date().toISOString();
  const snapshot = await inventory(config, salt);
  requireCheck(!snapshot.exposure.activeJobs);
  const data = { schema, captured, salt, ...snapshot };
  const bytes = Buffer.from(JSON.stringify({ data, tag: mac(config.evidenceKey, 'document', data) }) + '\n');
  requireCheck(bytes.length <= maxReceipt);
  return { schema, bytes, digest: receiptDigest(bytes), captured, exposure: data.exposure,
    counts: Object.fromEntries(kinds.map(k => [k, data.rows[k].length])) };
}

export function authenticateInventory(bytes, digest, evidenceKey) {
  requireCheck(valid(evidenceKey) && valid(digest) && Buffer.isBuffer(bytes) && bytes.length <= maxReceipt &&
    receiptDigest(bytes) === digest);
  const { data, tag } = JSON.parse(bytes.toString('utf8'));
  requireCheck(valid(tag) && timingSafeEqual(Buffer.from(tag, 'hex'),
    Buffer.from(mac(evidenceKey, 'document', data), 'hex')));
  requireCheck(data.schema === schema && valid(data.salt) && data.exposure.activeJobs === 0 &&
    integer(data.exposure.sessions) && integer(data.exposure.invitations) &&
    new Date(data.captured).toISOString() === data.captured && isDeepStrictEqual(Object.keys(data.rows), kinds));
  let total = 0;
  for (const key of kinds) {
    const entries = data.rows[key];
    requireCheck(Array.isArray(entries) && (total += entries.length) <= maxRows);
    let previous = '';
    for (const pair of entries) {
      requireCheck(Array.isArray(pair) && pair.length === 2 && pair.every(valid) && pair[0] > previous);
      previous = pair[0];
    }
  }
  return data;
}

export async function reconcileInventory(config, bytes, digest) {
  credentials(config);
  const expected = authenticateInventory(bytes, digest, config.evidenceKey);
  const start = performance.now();
  const candidate = await inventory(config, expected.salt);
  let differences = 0;
  const groups = {};
  for (const kind of kinds) {
    const wanted = new Map(expected.rows[kind]);
    let extra = 0, changed = 0, same = 0;
    for (const [id, body] of candidate.rows[kind]) {
      if (!wanted.has(id)) extra++;
      else if (wanted.get(id) === body) same++;
      else changed++;
      wanted.delete(id);
    }
    groups[kind] = { same, changed, missing: wanted.size, extra };
    differences += changed + wanted.size + extra;
  }
  const matches = !differences && Object.values(candidate.exposure).every(n => n === 0);
  return { schema: 'cerebro-restore-comparison-v2', digest, captured: expected.captured,
    sourceExclusions: expected.exposure, restoredExposure: candidate.exposure, groups, differences, matches,
    comparisonMillis: Math.round(performance.now() - start) };
}
