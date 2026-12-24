// PostgreSQL storage for accounts, teams and synced projects. Same contract as SyncStore:
// read(fn) and transaction(fn) hand `fn` a plain state object. Here the state holds only the rows
// named by `scope`, and the differences are written back in one SERIALIZABLE transaction.
// The `pg` driver is loaded only when DATABASE_URL is set.
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const SCHEMA = `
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

export class PostgresStore {
  static async connect({ databaseUrl, key, logger = () => {} }) {
    if (!/^[a-f0-9]{64}$/i.test(key || '')) throw Error('SYNC_KEY must contain exactly 64 hexadecimal characters.');
    let pg;
    try { pg = (await import('pg')).default; }
    catch { throw Error('DATABASE_URL needs the PostgreSQL driver. Run `npm install` once, then start again.'); }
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
    return JSON.parse(Buffer.concat([cipher.update(body.subarray(28)), cipher.final()]).toString());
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
  read(fn, scope = {}) { return this.run('REPEATABLE READ READ ONLY', async client => fn(await this.load(client, scope))); }
  async transaction(fn, scope = {}) {
    const started = performance.now();
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await this.run('SERIALIZABLE', async client => {
          const before = await this.load(client, scope), after = structuredClone(before);
          const value = await fn(after);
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
  /** Move a decoded single-file snapshot into an empty database. */
  async importState(state) {
    await this.run('SERIALIZABLE', async client => {
      const { rows } = await client.query('SELECT (SELECT count(*) FROM cerebro_users) + (SELECT count(*) FROM cerebro_teams) AS n');
      if (Number(rows[0].n)) throw Error('The database already holds accounts. Import needs an empty database.');
      const users = new Set(state.users.map(u => u.id));
      const empty = Object.fromEntries(TABLES.map(([kind]) => [kind, []]));
      await this.save(client, empty, { ...state, audit: state.audit.filter(a => users.has(a.userId)) });
    });
  }
  async purgeExpiredSessions(now = Date.now()) { await this.pool.query('DELETE FROM cerebro_sessions WHERE expires_at <= $1', [now]); }
  health() { return { ...this.metrics, hasData: true, backup: { enabled: true, external: true, lastSuccess: null, failures: 0, intervalMs: null } }; }
  close() { return this.closing ??= this.pool.end(); }
}
