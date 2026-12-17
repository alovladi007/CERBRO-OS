import { buildPlan } from '../web/lib/brainvision.mjs';
import { randomBytes, randomUUID, createHash, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { SyncStore } from './sync-store.mjs';
import { projectForSync, SYNC_SCHEMA } from '../web/app/js/sync-project.mjs';

const scrypt = promisify(scryptCallback), hash = s => createHash('sha256').update(s).digest('hex');
export const ACCOUNT_PROJECT_BYTES = 8 * 1024 * 1024;
export const TOTAL_PROJECT_BYTES = 48 * 1024 * 1024;
export function enforceProjectQuota(projects, record, previous) {
  const size = p => Buffer.byteLength(JSON.stringify(p));
  const delta = size(record) - (previous ? size(previous) : 0);
  if (delta <= 0) return;
  const account = projects.filter(p => p.userId === record.userId).reduce((n,p) => n + size(p), 0);
  const total = projects.reduce((n,p) => n + size(p), 0);
  if (account + delta > ACCOUNT_PROJECT_BYTES || total + delta > TOTAL_PROJECT_BYTES)
    throw fail(413, 'Project storage quota reached. Delete or reduce server copies before publishing.', 'storage_quota');
}
const MAX_BODY = 2 * 1024 * 1024 + 1024, SESSION_MS = 7 * 86400000;
const fail = (status, message, code) => Object.assign(Error(message), { status, code });
const safeUser = u => ({ id: u.id, username: u.username, createdAt: u.createdAt });
const projectMeta = p => ({ id: p.id, name: p.project.name, revision: p.revision, updatedAt: p.updatedAt, bytes: Buffer.byteLength(JSON.stringify(p)) });
// OWASP's 32 MiB scrypt profile; at most two derivations run concurrently.
const passwordKey = (password, salt) => scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const isLoopback = u => ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);

export function syncConfig(env = process.env) {
  if (env.SYNC_ENABLED !== '1') return null;
  if (env.WORKERS && env.WORKERS !== '1') throw Error('The sync pilot requires WORKERS=1 and a single server instance.');
  return { directory: path.resolve(env.SYNC_DATA_DIR || '.cerebro-sync'), key: env.SYNC_KEY,
    origin: env.SYNC_ORIGIN, registration: env.SYNC_REGISTRATION === '1',
    backupDirectory: env.SYNC_BACKUP_DIR,
    backupIntervalMs: env.SYNC_BACKUP_INTERVAL_MINUTES ? Number(env.SYNC_BACKUP_INTERVAL_MINUTES) * 60000 : 86400000,
    backupKeep: env.SYNC_BACKUP_KEEP ? Number(env.SYNC_BACKUP_KEEP) : 7 };
}

export function createSyncAPI(config, { webRoot, limiterFactory, now = Date.now } = {}) {
  if (!config) return null;
  let origin;
  try { origin = new URL(config.origin); } catch { throw Error('Set SYNC_ORIGIN to the exact public origin, e.g. https://research.example.org or http://127.0.0.1:4700.'); }
  if (origin.origin !== config.origin || origin.username || origin.password || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && isLoopback(origin)))) throw Error('SYNC_ORIGIN must be an HTTPS origin (HTTP is allowed on loopback only).');
  const secure = origin.protocol === 'https:', cookieName = secure ? '__Host-cerebro-session' : 'cerebro-session';
  const db = new SyncStore({ ...config, webRoot, logger: config.logger });
  const authLimits = limiterFactory({ perMinute: 5, maxBuckets: 10000 });
  let authBusy = 0;
  const cookie = token => `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? SESSION_MS / 1000 : 0}${secure ? '; Secure' : ''}`;
  function tokenOf(req) {
    const values = String(req.headers.cookie || '').split(';').map(v => v.trim()).filter(v => v.startsWith(cookieName + '='));
    return values.length === 1 ? values[0].slice(cookieName.length + 1) : '';
  }
  function session(state, req) {
    const token = tokenOf(req);
    const s = /^[a-f0-9]{64}$/.test(token) && state.sessions.find(s => s.hash === hash(token) && s.expiresAt > now());
    const user = s && state.users.find(u => u.id === s.userId);
    if (!user) throw fail(401, 'Sign in to continue.', 'unauthenticated');
    return { user, session: s };
  }
  function audit(state, userId, action, projectId) {
    state.audit.push({ id: randomUUID(), userId, action, at: new Date(now()).toISOString(), ...(projectId ? { projectId } : {}) });
    state.audit = state.audit.slice(-1000);
  }
  function addSession(state, req, res, user) {
    const token = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex');
    state.sessions = state.sessions.filter(s => s.expiresAt > now() && s.hash !== hash(tokenOf(req)));
    const older = state.sessions.filter(s => s.userId === user.id).slice(-19);
    state.sessions = state.sessions.filter(s => s.userId !== user.id).concat(older);
    state.sessions.push({ hash: hash(token), userId: user.id, csrf, expiresAt: now() + SESSION_MS });
    // Header is sent only after the durable transaction succeeds.
    return { body: { user: safeUser(user), csrf }, cookie: cookie(token) };
  }
  async function body(req) {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw fail(415, 'Use application/json.');
    if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') throw fail(415, 'Compressed request bodies are not supported.');
    if (Number(req.headers['content-length']) > MAX_BODY) throw fail(413, 'Request is too large.');
    let size = 0; const chunks = [];
    for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw fail(413, 'Request is too large.'); chunks.push(chunk); }
    try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(); return value; }
    catch { throw fail(400, 'Expected a JSON object.'); }
  }
  async function handle(req, res, urlPath, ip, sendJSON) {
    if (!urlPath.startsWith('/api/sync/')) return false;
    const reply = (status, value, extra = {}) => sendJSON(req, res, status, value, { Vary: 'Cookie', ...extra });
    try {
      // Fixed origin + Host validation protects loopback deployments against DNS rebinding.
      if (req.headers.host !== origin.host || (req.headers.origin && req.headers.origin !== origin.origin)) throw fail(403, 'Origin is not permitted.');
      if (req.headers['sec-fetch-site'] === 'cross-site') throw fail(403, 'Cross-site request refused.');
      const write = !['GET', 'HEAD'].includes(req.method);
      if (write && req.headers.origin !== origin.origin) throw fail(403, 'A matching Origin header is required.');
      if (urlPath === '/api/sync/status' && req.method === 'GET') { reply(200, { enabled: true, registration: !!config.registration, mode: 'single-server-pilot', schema: SYNC_SCHEMA }); return true; }
      if (urlPath === '/api/sync/session' && req.method === 'GET') {
        const value = await db.read(state => { try { const a = session(state, req); return { user: safeUser(a.user), csrf: a.session.csrf }; } catch { return { user: null }; } });
        reply(200, value); return true;
      }
      if (['/api/sync/register', '/api/sync/login'].includes(urlPath) && req.method === 'POST') {
        const limit = authLimits.take(ip, now());
        if (!limit.ok) { reply(429, { error: 'Too many sign-in attempts. Try again later.' }, { 'Retry-After': String(limit.retryAfter) }); return true; }
        const data = await body(req), username = typeof data.username === 'string' ? data.username.trim().toLowerCase() : '';
        if (!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(username)) throw fail(400, 'Use 3–40 letters, numbers, dots, underscores or hyphens for your username.');
        if (typeof data.password !== 'string' || data.password.length < 12 || data.password.length > 128) throw fail(400, 'Password must be 12–128 characters.');
        const register = urlPath.endsWith('/register');
        if (register && !config.registration) throw fail(403, 'Account registration is closed.');
        if (authBusy >= 2) throw fail(503, 'Sign-in is busy. Try again shortly.');
        authBusy++;
        try {
          const existing = await db.read(state => state.users.find(u => u.username === username));
          const salt = register ? randomBytes(16).toString('hex') : existing?.salt || 'cerebro-unknown-user';
          const derived = await passwordKey(data.password, salt);
          if (!register && (!existing || !timingSafeEqual(derived, Buffer.from(existing.passwordHash, 'hex')))) throw fail(401, 'Username or password is incorrect.');
          const result = await db.transaction(state => {
            let user = state.users.find(u => u.username === username);
            if (register) {
              if (user) throw fail(409, 'This username is unavailable.');
              if (state.users.length >= 1000) throw fail(503, 'The pilot account limit has been reached.');
              user = { id: randomUUID(), username, salt, passwordHash: derived.toString('hex'), createdAt: new Date(now()).toISOString() };
              state.users.push(user);
            } else if (!user || user.id !== existing.id) throw fail(401, 'Account no longer exists.');
            audit(state, user.id, register ? 'account.created' : 'session.created');
            return addSession(state, req, res, user);
          });
          reply(register ? 201 : 200, result.body, { 'Set-Cookie': result.cookie });
        } finally { authBusy--; }
        return true;
      }
      const auth = await db.read(state => session(state, req));
      if (write && req.headers['x-csrf-token'] !== auth.session.csrf) throw fail(403, 'Refresh this page before making changes.', 'csrf');
      if (urlPath === '/api/sync/logout' && req.method === 'POST') {
        await db.transaction(state => { session(state, req); state.sessions = state.sessions.filter(s => s.hash !== auth.session.hash); audit(state, auth.user.id, 'session.deleted'); });
        reply(200, { ok: true }, { 'Set-Cookie': cookie('') }); return true;
      }
      // Persist only a canonical comparison. No filenames, notes, approvals or measurements.
      const plans = (state, user) => (state.brainvision || []).filter(p => p.userId === user.id)
        .map(({ id, createdAt, plan }) => ({ id, createdAt, plan }));
      if (urlPath === '/api/sync/brainvision' && req.method === 'GET') {
        reply(200, { plans: await db.read(state => plans(state, session(state, req).user)) });
        return true;
      }
      if (urlPath === '/api/sync/brainvision' && req.method === 'POST') {
        const data = await body(req), plan = buildPlan(data);
        if (!plan || Object.keys(data).length !== 2) throw fail(400, 'Expected a supported task pair and pinned commit.');
        reply(200, await db.transaction(state => {
          const { user } = session(state, req);
          const previous = plans(state, user).find(p => p.plan.commit === plan.commit &&
            p.plan.tasks.every((task, i) => task === plan.tasks[i]));
          if (previous) return previous;
          const record = { id: randomUUID(), createdAt: new Date(now()).toISOString(), plan };
          (state.brainvision ??= []).push({ userId: user.id, ...record });
          audit(state, user.id, 'brainvision.saved', record.id);
          return record;
        }));
        return true;
      }
      const planId = urlPath.match(/^\/api\/sync\/brainvision\/([0-9a-f-]{36})$/)?.[1];
      if (planId && req.method === 'DELETE') {
        await db.transaction(state => {
          const { user } = session(state, req);
          const index = (state.brainvision || []).findIndex(p => p.id === planId && p.userId === user.id);
          if (index < 0) throw fail(404, 'Study plan not found.');
          state.brainvision.splice(index, 1);
          audit(state, user.id, 'brainvision.deleted', planId);
        });
        reply(200, { ok: true });
        return true;
      }
      if (urlPath === '/api/sync/quota' && req.method === 'GET') {
        reply(200, await db.read(state => {
          const { user } = session(state, req), own = state.projects.filter(p => p.userId === user.id);
          return { usedBytes: own.reduce((n,p) => n + projectMeta(p).bytes, 0), limitBytes: ACCOUNT_PROJECT_BYTES, projectCount: own.length, projectLimit: 100 };
        })); return true;
      }
      if (urlPath === '/api/sync/projects' && req.method === 'GET') {
        reply(200, await db.read(state => ({ projects: state.projects.filter(p => p.userId === session(state, req).user.id).map(projectMeta) }))); return true;
      }
      const match = /^\/api\/sync\/projects\/([a-zA-Z0-9_-]{1,80})$/.exec(urlPath);
      if (match) {
        const id = match[1];
        if (req.method === 'GET') {
          const record = await db.read(state => state.projects.find(p => p.id === id && p.userId === session(state, req).user.id));
          if (!record) throw fail(404, 'Project not found.');
          reply(200, { ...projectMeta(record), project: record.project }); return true;
        }
        if (req.method === 'PUT' || req.method === 'DELETE') {
          const data = await body(req);
          if (!Number.isSafeInteger(data.baseRevision) || data.baseRevision < 0) throw fail(400, 'A nonnegative baseRevision is required.');
          let project;
          if (req.method === 'PUT') {
            if (data.project?.schema !== SYNC_SCHEMA) throw fail(400, 'Unsupported project sync schema.');
            try { project = projectForSync(data.project); } catch (e) { throw fail(400, e.message); }
            if (Object.keys(data.project).some(k => !(k in project))) throw fail(400, 'Unsupported project fields; analysis runs and settings must stay local.');
          }
          const result = await db.transaction(state => {
            const { user } = session(state, req);
            const index = state.projects.findIndex(p => p.id === id && p.userId === user.id), previous = state.projects[index];
            if (!previous && (data.baseRevision !== 0 || req.method === 'DELETE')) throw fail(409, 'The server copy was removed. Publish as a new copy.', 'conflict');
            if (previous && previous.revision !== data.baseRevision) throw fail(409, 'The server copy changed on another device. Download a copy before publishing again.', 'conflict');
            if (req.method === 'DELETE') { state.projects.splice(index, 1); audit(state, user.id, 'project.deleted', id); return { ok: true }; }
            if (!previous && state.projects.filter(p => p.userId === user.id).length >= 100) throw fail(409, 'The pilot allows 100 projects per account.');
            const record = { id, userId: user.id, project, revision: (previous?.revision || 0) + 1, updatedAt: new Date(now()).toISOString() };
            enforceProjectQuota(state.projects, record, previous);
            if (previous) state.projects[index] = record; else state.projects.push(record);
            audit(state, user.id, 'project.saved', id);
            return projectMeta(record);
          });
          reply(200, result); return true;
        }
      }
      if (urlPath === '/api/sync/account/export' && req.method === 'GET') {
        reply(200, await db.read(state => { const { user } = session(state, req); return { schema: 'cerebro-account-export-v1', exportedAt: new Date(now()).toISOString(), user: safeUser(user), brainvision: plans(state, user), projects: state.projects.filter(p => p.userId === user.id).map(p => ({ ...projectMeta(p), project: p.project })), audit: state.audit.filter(a => a.userId === user.id) }; }), { 'Content-Disposition': 'attachment; filename="cerebro-account.json"' }); return true;
      }
      if (urlPath === '/api/sync/account' && req.method === 'DELETE') {
        const data = await body(req);
        if (data.confirmUsername !== auth.user.username) throw fail(400, 'Type your username to confirm deletion.');
        await db.transaction(state => { const { user } = session(state, req); for (const k of ['sessions', 'projects', 'audit', 'brainvision']) state[k] = (state[k] || []).filter(v => v.userId !== user.id); state.users = state.users.filter(u => u.id !== user.id); });
        reply(200, { ok: true }, { 'Set-Cookie': cookie('') }); return true;
      }
      throw fail(404, 'Sync endpoint not found.');
    } catch (e) {
      reply(e.status || 500, { error: e.status ? e.message : 'Sync could not save this request. Your local workspace is unchanged.', ...(e.code ? { code: e.code } : {}) });
    }
    return true;
  }
  return { handle, health: () => db.health(), async close() { authLimits.stop(); await db.close(); } };
}
