// PostgreSQL storage for accounts, teams and synced projects. Same contract as SyncStore:
// read(fn) and transaction(fn) hand `fn` a plain state object. Here the state holds only the rows
// named by `scope`, and the differences are written back in one SERIALIZABLE transaction.
// The `pg` driver is loaded only when DATABASE_URL is set.
import { COMMENT_SCHEMA } from './team-comments.mjs';
import { PUBLICATION_SCHEMA, retirePublications } from './team-publications.mjs';
import { REPLAY_SCHEMA } from './replay-queue.mjs';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cerebro_key_check (
  singleton boolean PRIMARY KEY CHECK (singleton), body bytea NOT NULL);
CREATE TABLE IF NOT EXISTS cerebro_users (
  id text PRIMARY KEY, username text UNIQUE NOT NULL, oidc text UNIQUE, doc jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS cerebro_teams (
  id text PRIMARY KEY, member_ids text[] NOT NULL, invite_hashes text[] NOT NULL, doc jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS cerebro_teams_members ON cerebro_teams USING gin (member_ids);
CREATE INDEX IF NOT EXISTS cerebro_teams_invites ON cerebro_teams USING gin (invite_hashes);
CREATE TABLE IF NOT EXISTS cerebro_sessions (
  hash text PRIMARY KEY, user_id text NOT NULL REFERENCES cerebro_users ON DELETE CASCADE, expires_at bigint NOT NULL, doc jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS cerebro_sessions_user ON cerebro_sessions (user_id);
CREATE INDEX IF NOT EXISTS cerebro_sessions_expiry ON cerebro_sessions (expires_at);
CREATE TABLE IF NOT EXISTS cerebro_projects (
  owner text NOT NULL, id text NOT NULL,
  user_id text REFERENCES cerebro_users ON DELETE CASCADE, team_id text REFERENCES cerebro_teams ON DELETE CASCADE,
  body bytea NOT NULL, PRIMARY KEY (owner, id), CHECK ((user_id IS NULL) <> (team_id IS NULL)));
CREATE TABLE IF NOT EXISTS cerebro_plans (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES cerebro_users ON DELETE CASCADE, doc jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS cerebro_plans_user ON cerebro_plans (user_id);
CREATE TABLE IF NOT EXISTS cerebro_audit (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES cerebro_users ON DELETE CASCADE, at text NOT NULL, doc jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS cerebro_audit_user ON cerebro_audit (user_id, at);
`;
const AUDIT_KEPT = 1000;
const ownerOf = p => p.teamId || p.userId;

// How each part of the state maps to a table, parents first.
const TABLES = [
  ['users', 'cerebro_users', u => ({ id: u.id }), u => ({ username: u.username, oidc: u.oidc ? `${u.oidc.issuer} ${u.oidc.subject}` : null, doc: u })],
  ['teams', 'cerebro_teams', t => ({ id: t.id }), t => ({ member_ids: t.members.map(m => m.userId), invite_hashes: t.invites.map(i => i.hash), doc: t })],
  ['sessions', 'cerebro_sessions', s => ({ hash: s.hash }), s => ({ user_id: s.userId, expires_at: s.expiresAt, doc: s })],
  ['projects', 'cerebro_projects', p => ({ owner: ownerOf(p), id: p.id }), (p, seal) => ({ user_id: p.teamId ? null : p.userId, team_id: p.teamId || null, body: seal(p) })],
  ['brainvision', 'cerebro_plans', p => ({ id: p.id }), p => ({ user_id: p.userId, doc: p })],
  ['audit', 'cerebro_audit', a => ({ id: a.id }), a => ({ user_id: a.userId, at: a.at, doc: a })],
];

// An authenticated sentinel prevents two workers writing with different keys, even on an
// empty database. Its reserved, non-UUID owner can never be an account or team.
const keyCheck = { userId: 'cerebro:postgres:key-check', id: 'v1' };

async function postgresDriver() {
  try { return (await import('pg')).default; }
  catch { throw Error('DATABASE_URL needs the PostgreSQL driver. Run `npm install` once, then start again.'); }
}

// This client has no pool, migrations or schema changes. The recovery
// operator must also use an isolated database and a read-only role.
export async function openRecoveryReader(databaseUrl) {
  if (typeof databaseUrl !== 'string' || !databaseUrl.trim()) throw Error('An isolated database URL is required.');
  const pg = await postgresDriver();
  const client = new pg.Client({ connectionString:databaseUrl, connectionTimeoutMillis:10000, statement_timeout:30000 });
  try {
    await client.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    return client;
  } catch (e) {
    await client.end().catch(() => {});
    throw e;
  }
}

export class PostgresStore {
  static async connect({ databaseUrl, key, logger = () => {} }) {
    if (!/^[a-f0-9]{64}$/i.test(key || '')) throw Error('SYNC_KEY must contain exactly 64 hexadecimal characters.');
    if (typeof databaseUrl !== 'string' || !databaseUrl.trim()) throw Error('DATABASE_URL is required.');
    const pg = await postgresDriver();
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 10, connectionTimeoutMillis: 10000, statement_timeout: 15000 });
    pool.on('error', e => logger({ level: 'error', msg: 'sync-database-connection-lost', code: e.code || 'unknown' }));
    const store = new PostgresStore(pool, Buffer.from(key, 'hex'), logger);
    try { await store.migrate(); } catch (e) { await pool.end(); throw e; }
    return store;
  }
  constructor(pool, key, logger) {
    this.pool = pool; this.key = key; this.logger = logger;
    this.totalBytes = Infinity; this.accountLimit = Infinity; // the database, not one file, sets the ceiling
    this.metrics = { writes: 0, failedWrites: 0, rejectedWrites: 0, lastWriteMs: null };
  }
  async migrate() {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('cerebro-schema'))"); // several instances may start together
      await client.query(SCHEMA);
      await client.query(REPLAY_SCHEMA);
      await client.query(COMMENT_SCHEMA);
      await client.query(PUBLICATION_SCHEMA);
      const { rows } = await client.query('SELECT body FROM cerebro_key_check WHERE singleton');
      if (rows.length) {
        try {
          const check = this.open({ owner: keyCheck.userId, id: keyCheck.id, body: rows[0].body });
          if (!isDeepStrictEqual(check, keyCheck)) throw Error();
        } catch { throw Error('Cannot authenticate the PostgreSQL key check. Verify SYNC_KEY and the database backup.'); }
      } else {
        // On upgrade the pre-marker database may already contain encrypted projects.
        // Authenticate all of them in small batches before accepting this key.
        await client.query('LOCK TABLE cerebro_projects IN SHARE MODE');
        await client.query('DECLARE check_projects CURSOR FOR SELECT owner, id, body FROM cerebro_projects');
        for (;;) {
          const batch = await client.query('FETCH 8 FROM check_projects');
          if (!batch.rows.length) break;
          try { for (const row of batch.rows) this.open(row); }
          catch { throw Error('Existing project authentication failed. Verify SYNC_KEY and the database backup.'); }
        }
        await client.query('CLOSE check_projects');
        await client.query('INSERT INTO cerebro_key_check (singleton, body) VALUES (true, $1)', [this.seal(keyCheck)]);
      }
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  }
  // Project content is encrypted before it reaches the database, bound to its owner and id.
  seal = record => {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(`cerebro-project-v1 ${ownerOf(record)} ${record.id}`));
    const data = Buffer.concat([cipher.update(JSON.stringify(record)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]);
  };
  open({ owner, id, body }) {
    const cipher = createDecipheriv('aes-256-gcm', this.key, body.subarray(0, 12));
    cipher.setAAD(Buffer.from(`cerebro-project-v1 ${owner} ${id}`)); cipher.setAuthTag(body.subarray(12, 28));
    const record = JSON.parse(Buffer.concat([cipher.update(body.subarray(28)), cipher.final()]).toString());
    if (record.id !== id || ownerOf(record) !== owner) throw Error('Inconsistent encrypted project identity.');
    return record;
  }
  async load(client, scope) {
    const docs = async (sql, values) => (await client.query(sql, values)).rows.map(r => r.doc);
    const state = { version: 1, users: [], sessions: [], projects: [], audit: [], brainvision: [], teams: [] };
    if (scope.session) state.sessions = await docs('SELECT doc FROM cerebro_sessions WHERE hash = $1', [scope.session]);
    state.users = await docs('SELECT doc FROM cerebro_users WHERE id = ANY($1) OR username = $2 OR oidc = $3',
      [state.sessions.map(s => s.userId), scope.username ?? null, scope.oidc ? `${scope.oidc.issuer} ${scope.oidc.subject}` : null]);
    const ids = state.users.map(u => u.id);
    if (scope.sessions) state.sessions = await docs('SELECT doc FROM cerebro_sessions WHERE hash = $1 OR user_id = ANY($2) ORDER BY expires_at', [scope.session ?? null, ids]);
    if (scope.teams || scope.projects) {
      state.teams = await docs('SELECT doc FROM cerebro_teams WHERE member_ids && $1 OR invite_hashes @> $2', [ids, [scope.invite ?? '-']]);
      const others = state.teams.flatMap(t => t.members.map(m => m.userId)).filter(id => !ids.includes(id));
      if (others.length) state.users.push(...await docs('SELECT doc FROM cerebro_users WHERE id = ANY($1)', [others]));
    }
    if (scope.projects) {
      const owners = [...ids, ...state.teams.map(t => t.id)];
      state.projects = (await client.query('SELECT owner, id, body FROM cerebro_projects WHERE owner = ANY($1) ORDER BY owner, id', [owners])).rows.map(r => this.open(r));
    }
    if (scope.plans) state.brainvision = await docs('SELECT doc FROM cerebro_plans WHERE user_id = ANY($1) ORDER BY doc->>\'createdAt\'', [ids]);
    if (scope.audit) state.audit = await docs('SELECT doc FROM cerebro_audit WHERE user_id = ANY($1) ORDER BY at', [ids]);
    return state;
  }
  async save(client, before, after) {
    // Membership loss permanently retires the corresponding review authority,
    // even if an administrator later restores the member or role.
    const deleted = new Set(before.users.filter(u => !after.users.some(a => a.id === u.id)).map(u => u.id));
    for (const id of deleted) await retirePublications(client,this,id);
    for (const team of before.teams) {
      const next = after.teams.find(t => t.id === team.id);
      if (!next) continue; // team FK cascades
      for (const m of team.members) {
        if (m.role === 'viewer' || deleted.has(m.userId)) continue;
        if (!next.members.some(a => a.userId === m.userId && ['owner','editor'].includes(a.role)))
          await retirePublications(client,this,m.userId,team.id);
      }
    }
    const rows = new Map(TABLES.map(([kind, , key]) => [kind, {
      old: new Map(before[kind].map(v => [JSON.stringify(key(v)), v])), new: new Map((after[kind] || []).map(v => [JSON.stringify(key(v)), v])),
    }]));
    for (const [kind, table] of [...TABLES].reverse()) for (const id of rows.get(kind).old.keys()) if (!rows.get(kind).new.has(id)) {
      const where = Object.entries(JSON.parse(id));
      await client.query(`DELETE FROM ${table} WHERE ${where.map(([c], i) => `${c} = $${i + 1}`).join(' AND ')}`, where.map(([, v]) => v));
    }
    for (const [kind, table, key, columns] of TABLES) for (const [id, value] of rows.get(kind).new) {
      const old = rows.get(kind).old.get(id);
      if (old && JSON.stringify(old) === JSON.stringify(value)) continue;
      const keys = Object.keys(key(value)), row = { ...key(value), ...columns(value, this.seal) }, names = Object.keys(row);
      // A new row must not exist yet. Overwriting one we did not load would hide another person's change.
      await client.query(old
        ? `UPDATE ${table} SET ${names.map((c, i) => `${c} = $${i + 1}`).join(', ')} WHERE ${keys.map(c => `${c} = $${names.indexOf(c) + 1}`).join(' AND ')}`
        : `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
    }
    const active = [...new Set((after.audit || []).map(a => a.userId))];
    for (const user of active) await client.query('DELETE FROM cerebro_audit WHERE id IN (SELECT id FROM cerebro_audit WHERE user_id = $1 ORDER BY at DESC OFFSET $2)', [user, AUDIT_KEPT]);
  }
  async run(mode, work) {
    const client = await this.pool.connect();
    let broken;
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${mode}`);
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (e) { await client.query('ROLLBACK').catch(error => { broken = error; }); throw e; } finally { client.release(broken); }
  }
  read(fn, scope = {}) { return this.run('REPEATABLE READ READ ONLY', async client => fn(await this.load(client, scope), client)); }
  async transaction(fn, scope = {}) {
    const started = performance.now();
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await this.run('SERIALIZABLE', async client => {
          const before = await this.load(client, scope), after = structuredClone(before);
          const value = await fn(after, client);
          await this.save(client, before, after);
          return value;
        });
        this.metrics.writes++; this.metrics.lastWriteMs = performance.now() - started;
        return result;
      } catch (e) {
        // Two requests touched the same rows: PostgreSQL refused one, so run it again on fresh data.
        if (['40001', '40P01', '23505', '23503'].includes(e.code) && attempt < 8) { await new Promise(r => setTimeout(r, Math.random() * 20 * attempt)); continue; }
        if (e.status >= 400 && e.status < 500) this.metrics.rejectedWrites++;
        else { this.metrics.failedWrites++; this.logger({ level: 'error', msg: 'sync-database-write-failed', code: e.code || 'unknown' }); }
        throw e;
      }
    }
  }
  /** Import a pilot without reviving browser sessions or outstanding invitations. */
  async importState(state) {
    const users = new Set(state.users.map(u => u.id));
    const teams = (state.teams ?? []).map(team => {
      if (!Array.isArray(team.invites)) throw Error('Invalid team invites in snapshot.');
      return { ...team, invites: [] };
    });
    const teamIds = new Set(teams.map(team => team.id));
    for (const team of teams) {
      const members = new Set(team.members.map(m => m.userId));
      if (users.has(team.id) || members.size !== team.members.length || !team.members.some(m => m.role === 'owner') ||
          team.members.some(m => !users.has(m.userId) || !['owner', 'editor', 'viewer'].includes(m.role)))
        throw Error('Invalid team membership in snapshot.');
    }
    for (const p of state.projects) {
      if (Object.hasOwn(p,'releaseId')) throw Error('File snapshots cannot import team publication authority.');
      if (Boolean(p.teamId) === Boolean(p.userId) || !(p.teamId ? teamIds.has(p.teamId) : users.has(p.userId)))
        throw Error('Invalid project owner in snapshot.');
    }
    const imported = { ...state, sessions: [], teams, brainvision: state.brainvision ?? [],
      audit: state.audit.filter(a => users.has(a.userId)) };
    const empty = Object.fromEntries(TABLES.map(([kind]) => [kind, []]));
    const counts = Object.fromEntries(TABLES.map(([kind]) => [kind, imported[kind].length]));
    await this.run('SERIALIZABLE', async client => {
      // Refuse overlapping migrations and active writers. Take the lock before the first data snapshot.
      await client.query(`LOCK TABLE ${TABLES.map(([, table]) => table).join(', ')} IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const { rows } = await client.query('SELECT (SELECT count(*) FROM cerebro_users) + (SELECT count(*) FROM cerebro_teams) AS n');
      if (Number(rows[0].n)) throw Error('The database already holds accounts. Import needs an empty database.');
      await this.save(client, empty, imported);
      // Map-based writes could collapse duplicate source IDs. Check both row counts and every
      // decoded value (including encrypted projects) inside the transaction before committing.
      for (const [kind, table, key] of TABLES) {
        const expected = new Map(imported[kind].map(record => [JSON.stringify(key(record)), record]));
        const result = await client.query(`SELECT ${kind === 'projects' ? 'owner, id, body' : 'doc'} FROM ${table}`);
        if (expected.size !== counts[kind] || result.rowCount !== counts[kind]) throw Error(`Import count mismatch in ${kind}.`);
        for (const row of result.rows) {
          const value = kind === 'projects' ? this.open(row) : row.doc;
          const id = JSON.stringify(key(value));
          if (!isDeepStrictEqual(value, expected.get(id))) throw Error(`Import verification failed in ${kind}.`);
          expected.delete(id);
        }
      }
    });
    return { ...counts, revokedSessions: state.sessions.length, revokedInvites: (state.teams ?? []).reduce((n, t) => n + t.invites.length, 0),
      omittedOrphanAudit: state.audit.length - counts.audit };
  }
  async purgeExpiredSessions(now = Date.now()) { await this.pool.query('DELETE FROM cerebro_sessions WHERE expires_at <= $1', [now]); }
  health() { return { ...this.metrics, hasData: true, backup: { enabled: true, external: true, lastSuccess: null, failures: 0, intervalMs: null } }; }
  close() { return this.closing ??= this.pool.end(); }
}
