import { manageComments, authoredComments } from './team-comments.mjs';
import { managePublication, myPublications, publish } from './team-publications.mjs';
import { isDeepStrictEqual } from 'node:util';
import { getMethods } from './replay-methods.mjs';
import { manageReplay } from './replay-queue.mjs';
import { buildPlan } from '../web/lib/brainvision.mjs';
import { randomBytes, randomUUID, createHash, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { SyncStore } from './sync-store.mjs';
import { createOIDC, oidcConfig } from './oidc.mjs';
import { projectForSync, SYNC_SCHEMA } from '../web/app/js/sync-project.mjs';

const scrypt = promisify(scryptCallback), hash = s => createHash('sha256').update(s).digest('hex');
export const ACCOUNT_PROJECT_BYTES = 8 * 1024 * 1024;
export const TOTAL_PROJECT_BYTES = 48 * 1024 * 1024;
const ownerOf = p => p.teamId || p.userId;
export function enforceProjectQuota(projects, record, previous, totalLimit = TOTAL_PROJECT_BYTES) {
  const size = p => Buffer.byteLength(JSON.stringify(p));
  const delta = size(record) - (previous ? size(previous) : 0);
  if (delta <= 0) return;
  const account = projects.filter(p => ownerOf(p) === ownerOf(record)).reduce((n,p) => n + size(p), 0);
  const total = projects.reduce((n,p) => n + size(p), 0);
  if (account + delta > ACCOUNT_PROJECT_BYTES || total + delta > totalLimit)
    throw fail(413, 'Project storage quota reached. Delete or reduce server copies before publishing.', 'storage_quota');
}
const MAX_BODY = 2 * 1024 * 1024 + 1024, SESSION_MS = 7 * 86400000;
const fail = (status, message, code) => Object.assign(Error(message), { status, code });
const safeUser = u => ({ id: u.id, username: u.username, createdAt: u.createdAt, signIn: u.oidc ? 'organisation' : 'password', recoveryCodes: u.recovery?.length || 0 });
const projectMeta = p => ({ id: p.id, name: p.project.name, revision: p.revision, updatedAt: p.updatedAt, bytes: Buffer.byteLength(JSON.stringify(p)), ...(p.teamId ? { teamId: p.teamId } : {}) });
const ROLES = ['owner', 'editor', 'viewer'];
const INVITE_MS = 7 * 86400000, MAX_MEMBERS = 50, MAX_OWNED_TEAMS = 5, MAX_INVITES = 20;
// 100 random bits, in letters and digits that are hard to confuse. Only hashes are stored.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newCode = () => [...randomBytes(20)].map(b => ALPHABET[b % 32]).join('').replace(/(.{5})(?=.)/g, '$1-');
const codeHash = (purpose, code) => hash(purpose + ':' + String(code).toUpperCase().replace(/[^0-9A-Z]/g, ''));
const validPassword = p => { if (typeof p !== 'string' || p.length < 12 || p.length > 128) throw fail(400, 'Password must be 12–128 characters.'); return p; };
// OWASP's 32 MiB scrypt profile; at most two derivations run concurrently.
const passwordKey = (password, salt) => scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const isLoopback = u => ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);

export function syncConfig(env = process.env) {
  if (env.SYNC_ENABLED !== '1') return null;
  if (!env.DATABASE_URL && env.WORKERS && env.WORKERS !== '1') throw Error('File storage requires WORKERS=1 and a single server instance. Set DATABASE_URL to run more.');
  return { databaseUrl: env.DATABASE_URL || null, oidc: oidcConfig(env), directory: path.resolve(env.SYNC_DATA_DIR || '.cerebro-sync'), key: env.SYNC_KEY,
    origin: env.SYNC_ORIGIN, registration: env.SYNC_REGISTRATION === '1',
    replayMethods: env.REPLAY_METHODS,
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
  if (config.databaseUrl && !config.store) throw Error('Connect the PostgreSQL store before starting the API.');
  const comments = Boolean(config.databaseUrl && config.store?.pool);
  const replayMethods = getMethods(config.replayMethods);
  if (replayMethods.length && (!config.databaseUrl || !config.store?.pool)) throw Error('REPLAY_METHODS requires PostgreSQL storage.');
  const db = config.store ?? new SyncStore({ ...config, webRoot, logger: config.logger });
  const oidc = config.oidc ? createOIDC(config.oidc, { origin: origin.origin, key: config.key, now, fetchImpl: config.fetchImpl }) : null;
  const flowCookie = secure ? '__Host-cerebro-signin' : 'cerebro-signin';
  const purge = db.purgeExpiredSessions ? setInterval(() => db.purgeExpiredSessions(now()).catch(() => {}), 3600000) : null;
  purge?.unref();
  const authLimits = limiterFactory({ perMinute: 5, maxBuckets: 10000 });
  const nameLimits = limiterFactory({ perMinute: 20, maxBuckets: 10000 });
  // Two password checks run at a time (32 MiB each); short bursts wait instead of failing.
  let running = 0; const waiting = [];
  async function derive(password, salt) {
    if (running >= 2) {
      if (waiting.length >= 32) throw fail(503, 'Sign-in is busy. Try again shortly.');
      await new Promise(resolve => waiting.push(resolve)); // the finishing check hands over its slot
    } else running++;
    try { return await passwordKey(password, salt); }
    finally { const next = waiting.shift(); if (next) next(); else running--; }
  }
  const matches = async (user, password) => {
    const derived = await derive(password, user?.salt || 'cerebro-unknown-user');
    return Boolean(user?.passwordHash) && timingSafeEqual(derived, Buffer.from(user.passwordHash, 'hex'));
  };
  const newPassword = async password => { const salt = randomBytes(16).toString('hex'); return { salt, passwordHash: (await derive(password, salt)).toString('hex') }; };
  const newRecovery = userId => { const codes = Array.from({ length: 8 }, newCode); return { codes, hashes: codes.map(c => codeHash(userId, c)) }; };
  const cookie = token => `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? SESSION_MS / 1000 : 0}${secure ? '; Secure' : ''}`;
  function readCookie(req, name) {
    const values = String(req.headers.cookie || '').split(';').map(v => v.trim()).filter(v => v.startsWith(name + '='));
    return values.length === 1 ? values[0].slice(name.length + 1) : '';
  }
  const tokenOf = req => readCookie(req, cookieName);
  function session(state, req) {
    const token = tokenOf(req);
    const s = /^[a-f0-9]{64}$/.test(token) && state.sessions.find(s => s.hash === hash(token) && s.expiresAt > now());
    const user = s && state.users.find(u => u.id === s.userId);
    if (!user) throw fail(401, 'Sign in to continue.', 'unauthenticated');
    return { user, session: s };
  }
  function audit(state, userId, action, projectId, release) {
    const publication = release ? { teamId:release.teamId, releaseId:release.id, revision:release.revision,
      projectHash:release.projectHash, ...(release.decision ? {verdict:release.decision.verdict} : {}) } : {};
    state.audit.push({ id: randomUUID(), userId, action, at: new Date(now()).toISOString(), ...(projectId ? { projectId } : {}), ...publication });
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
  // Teams. A team project belongs to the team, not to whoever published it, so it outlives any one account.
  const roleIn = (team, user) => team.members.find(m => m.userId === user.id)?.role;
  const teamsOf = (state, user) => (state.teams || []).filter(t => roleIn(t, user));
  function team(state, user, id, needsOwner) {
    const found = teamsOf(state, user).find(t => t.id === id);
    if (!found) throw fail(404, 'Team not found.');
    if (needsOwner && roleIn(found, user) !== 'owner') throw fail(403, 'Only a team owner can do this.');
    return found;
  }
  const teamView = (state, t, user) => ({ id: t.id, name: t.name, role: roleIn(t, user), createdAt: t.createdAt,
    members: t.members.map(m => ({ id: m.userId, username: state.users.find(u => u.id === m.userId)?.username || 'unknown', role: m.role })),
    ...(roleIn(t, user) === 'owner' ? { openInvites: t.invites.filter(i => i.expiresAt > now()).length } : {}) });
  const keepAnOwner = t => { if (!t.members.some(m => m.role === 'owner')) throw fail(409, 'A team needs at least one owner. Make another member an owner first.'); };
  /** Finds a project the user may see: their own first, then their teams'. */
  function findProject(state, user, id, teamId) {
    const shared = teamsOf(state, user).filter(t => !teamId || t.id === teamId);
    const record = (!teamId && state.projects.find(p => p.id === id && p.userId === user.id)) || state.projects.find(p => p.id === id && shared.some(t => t.id === p.teamId));
    return record || undefined;
  }
  function mayWrite(state, user, teamId) {
    if (teamId && !['owner', 'editor'].includes(roleIn(team(state, user, teamId), user))) throw fail(403, 'Your role in this team is view only.');
  }
  async function teams(req, urlPath, scope, reply) {
    const route = urlPath.slice('/api/sync/teams'.length).split('/').slice(1), at = { ...scope, teams: true };
    const [id, part, member] = route;
    if (req.method === 'GET' && !route.length) return reply(200, await db.read(state => { const { user } = session(state, req); return { teams: teamsOf(state, user).map(t => teamView(state, t, user)) }; }, at));
    const data = await body(req);
    const change = (fn, status = 200, extra = {}) => db.transaction(state => fn(state, session(state, req).user), { ...at, ...extra }).then(value => reply(status, value));
    if (req.method === 'POST' && !route.length) {
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      if (!name || name.length > 80) throw fail(400, 'Team name must be 1–80 characters.');
      return change((state, user) => {
        if (teamsOf(state, user).filter(t => roleIn(t, user) === 'owner').length >= MAX_OWNED_TEAMS) throw fail(409, `An account can own up to ${MAX_OWNED_TEAMS} teams.`);
        const created = { id: randomUUID(), name, createdAt: new Date(now()).toISOString(), members: [{ userId: user.id, role: 'owner' }], invites: [] };
        (state.teams ??= []).push(created); audit(state, user.id, 'team.created');
        return teamView(state, created, user);
      }, 201);
    }
    if (req.method === 'POST' && id === 'join' && route.length === 1) {
      const invite = codeHash('invite', data.code);
      return change((state, user) => {
        const joined = (state.teams || []).find(t => t.invites.some(i => i.hash === invite && i.expiresAt > now()));
        if (!joined) throw fail(404, 'This invitation is not valid. It may have been used or have expired.');
        if (roleIn(joined, user)) throw fail(409, 'You are already in this team.');
        if (joined.members.length >= MAX_MEMBERS) throw fail(409, `A team can have up to ${MAX_MEMBERS} members.`);
        joined.members.push({ userId: user.id, role: joined.invites.find(i => i.hash === invite).role });
        joined.invites = joined.invites.filter(i => i.hash !== invite); audit(state, user.id, 'team.joined');
        return teamView(state, joined, user);
      }, 200, { invite });
    }
    if (part === 'invites' && route.length === 2 && req.method === 'POST') {
      if (!ROLES.includes(data.role)) throw fail(400, 'Choose owner, editor or viewer.');
      const code = newCode(), expiresAt = now() + INVITE_MS;
      return change((state, user) => {
        const t = team(state, user, id, true);
        t.invites = t.invites.filter(i => i.expiresAt > now());
        if (t.invites.length >= MAX_INVITES) throw fail(409, 'Too many open invitations. Cancel them or wait for some to be used.');
        t.invites.push({ hash: codeHash('invite', code), role: data.role, expiresAt }); audit(state, user.id, 'team.invited');
        return { code, role: data.role, expiresAt: new Date(expiresAt).toISOString() };
      }, 201);
    }
    if (part === 'invites' && route.length === 2 && req.method === 'DELETE') return change((state, user) => { team(state, user, id, true).invites = []; return { ok: true }; });
    if (part === 'members' && route.length === 3 && ['PATCH', 'DELETE'].includes(req.method)) return change((state, user) => {
      const t = team(state, user, id, req.method === 'PATCH' || member !== user.id), found = t.members.find(m => m.userId === member);
      if (!found) throw fail(404, 'Member not found.');
      if (req.method === 'PATCH') { if (!ROLES.includes(data.role)) throw fail(400, 'Choose owner, editor or viewer.'); found.role = data.role; }
      else t.members = t.members.filter(m => m !== found);
      keepAnOwner(t); audit(state, user.id, req.method === 'PATCH' ? 'team.role-changed' : 'team.member-removed');
      return { ok: true };
    });
    if (id && route.length === 1 && req.method === 'DELETE') return change((state, user) => {
      const t = team(state, user, id, true);
      if (data.confirmName !== t.name) throw fail(400, 'Type the team name to confirm deletion.');
      state.teams = state.teams.filter(x => x !== t); state.projects = state.projects.filter(p => p.teamId !== id); audit(state, user.id, 'team.deleted');
      return { ok: true };
    });
    throw fail(404, 'Sync endpoint not found.');
  }
  async function signInWithProvider(req, res, urlPath, query, sendJSON) {
    const clear = `${flowCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
    const redirect = (location, cookies) => { sendJSON(req, res, 303, {}, { Location: location, 'Set-Cookie': cookies, Vary: 'Cookie' }); };
    try {
      if (urlPath.endsWith('/start')) {
        const flow = await oidc.start();
        return redirect(flow.location, [`${flowCookie}=${flow.cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`]);
      }
      const identity = await oidc.finish(new URLSearchParams(query), readCookie(req, flowCookie)), key = { issuer: oidc.issuer, subject: identity.subject };
      const base = identity.name.split('@')[0].toLowerCase().replace(/[^a-z0-9_.-]/g, '').replace(/^[^a-z0-9]+/, '').slice(0, 30) || 'member';
      const username = `${base.padEnd(3, '0')}-${hash(key.issuer + ' ' + key.subject).slice(0, 8)}`; // never collides with, or takes over, a password account
      const result = await db.transaction(state => {
        let user = state.users.find(u => u.oidc?.issuer === key.issuer && u.oidc.subject === key.subject);
        if (!user) {
          if (!config.registration) throw fail(403, 'closed');
          if (state.users.length >= (db.accountLimit ?? 1000) || state.users.some(u => u.username === username)) throw fail(503, 'unavailable');
          user = { id: randomUUID(), username, oidc: key, createdAt: new Date(now()).toISOString() };
          state.users.push(user); audit(state, user.id, 'account.created');
        } else audit(state, user.id, 'session.created');
        return addSession(state, req, res, user);
      }, { session: hash(tokenOf(req)), oidc: key, username, sessions: true });
      redirect('/app/#account', [result.cookie, clear]);
    } catch (e) {
      config.logger?.({ level: 'warn', msg: 'organisation-sign-in-failed', error: String(e.message).slice(0, 200) });
      redirect(e.message === 'closed' ? '/app/#account/closed' : '/app/#account/failed', [clear]);
    }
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
  async function handle(req, res, urlPath, ip, sendJSON, query = '') {
    if (!urlPath.startsWith('/api/sync/')) return false;
    const reply = (status, value, extra = {}) => sendJSON(req, res, status, value, { Vary: 'Cookie', ...extra });
    try {
      // Fixed origin + Host validation protects loopback deployments against DNS rebinding.
      if (req.headers.host !== origin.host || (req.headers.origin && req.headers.origin !== origin.origin)) throw fail(403, 'Origin is not permitted.');
      const scope = { session: hash(tokenOf(req)) };
      // The provider sends people back here from its own site; the sealed cookie and state protect this step.
      if (oidc && req.method === 'GET' && ['/api/sync/oidc/start', '/api/sync/oidc/callback'].includes(urlPath)) {
        if (!authLimits.take('oidc ' + ip, now()).ok) throw fail(429, 'Too many sign-in attempts. Try again later.');
        await signInWithProvider(req, res, urlPath, query, sendJSON); return true;
      }
      if (req.headers['sec-fetch-site'] === 'cross-site') throw fail(403, 'Cross-site request refused.');
      const write = !['GET', 'HEAD'].includes(req.method);
      if (write && req.headers.origin !== origin.origin) throw fail(403, 'A matching Origin header is required.');
      if (urlPath === '/api/sync/status' && req.method === 'GET') { reply(200, { enabled: true, registration: !!config.registration, mode: config.store ? 'database' : 'single-server-pilot', organisation: oidc?.label || null, ...(replayMethods.length ? { replays: true } : {}), ...(comments ? { comments: true, publications:true } : {}), schema: SYNC_SCHEMA }); return true; }
      if (urlPath === '/api/sync/session' && req.method === 'GET') {
        const value = await db.read(state => { try { const a = session(state, req); return { user: safeUser(a.user), csrf: a.session.csrf }; } catch { return { user: null }; } }, scope);
        reply(200, value); return true;
      }
      if (['/api/sync/register', '/api/sync/login', '/api/sync/recover'].includes(urlPath) && req.method === 'POST') {
        const limit = authLimits.take(ip, now());
        const slowDown = after => { reply(429, { error: 'Too many sign-in attempts. Try again later.' }, { 'Retry-After': String(after) }); return true; };
        if (!limit.ok) return slowDown(limit.retryAfter);
        const data = await body(req), username = typeof data.username === 'string' ? data.username.trim().toLowerCase() : '';
        if (!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(username)) throw fail(400, 'Use 3–40 letters, numbers, dots, underscores or hyphens for your username.');
        validPassword(data.password);
        const register = urlPath.endsWith('/register'), recover = urlPath.endsWith('/recover');
        if (register && !config.registration) throw fail(403, 'Account registration is closed.');
        const named = nameLimits.take(username, now()); // one account, many addresses
        if (!named.ok) return slowDown(named.retryAfter);
        const at = { ...scope, username, sessions: true };
        const existing = await db.read(state => state.users.find(u => u.username === username), at);
        if (!register && !recover && !await matches(existing, data.password)) throw fail(401, 'Username or password is incorrect.');
        const secret = register || recover ? await newPassword(data.password) : null;
        const result = await db.transaction(state => {
          let user = state.users.find(u => u.username === username), codes;
          if (register) {
            if (user) throw fail(409, 'This username is unavailable.');
            if (state.users.length >= (db.accountLimit ?? 1000)) throw fail(503, 'The pilot account limit has been reached.');
            const id = randomUUID(), recovery = newRecovery(id); codes = recovery.codes;
            user = { id, username, ...secret, recovery: recovery.hashes, createdAt: new Date(now()).toISOString() };
            state.users.push(user);
          } else if (recover) {
            const used = user && codeHash(user.id, data.code);
            if (!user?.passwordHash || !user.recovery?.includes(used)) throw fail(401, 'Username or recovery code is incorrect.');
            user.recovery = user.recovery.filter(h => h !== used); Object.assign(user, secret);
            state.sessions = state.sessions.filter(s => s.userId !== user.id);
          } else if (!user || user.id !== existing.id || user.passwordHash !== existing.passwordHash) throw fail(401, 'Username or password is incorrect.');
          audit(state, user.id, register ? 'account.created' : recover ? 'account.recovered' : 'session.created');
          const added = addSession(state, req, res, user);
          return codes ? { ...added, body: { ...added.body, recoveryCodes: codes } } : added;
        }, at);
        reply(register ? 201 : 200, result.body, { 'Set-Cookie': result.cookie });
        return true;
      }
      const auth = await db.read(state => session(state, req), scope);
      if (write && req.headers['x-csrf-token'] !== auth.session.csrf) throw fail(403, 'Refresh this page before making changes.', 'csrf');
      if (urlPath === '/api/sync/logout' && req.method === 'POST') {
        await db.transaction(state => { session(state, req); state.sessions = state.sessions.filter(s => s.hash !== auth.session.hash); audit(state, auth.user.id, 'session.deleted'); }, scope);
        reply(200, { ok: true }, { 'Set-Cookie': cookie('') }); return true;
      }
      if (['/api/sync/password', '/api/sync/recovery-codes'].includes(urlPath) && req.method === 'POST') {
        const limit = authLimits.take(ip, now());
        if (!limit.ok) throw fail(429, 'Too many attempts. Try again later.');
        const data = await body(req), change = urlPath.endsWith('/password');
        if (auth.user.oidc) throw fail(409, 'Your organisation manages this sign-in.');
        if (change) validPassword(data.newPassword);
        if (!await matches(auth.user, validPassword(data.password))) throw fail(403, 'Your current password is incorrect.');
        const secret = change ? await newPassword(data.newPassword) : null, recovery = change ? null : newRecovery(auth.user.id);
        const result = await db.transaction(state => {
          const { user, session: current } = session(state, req);
          if (user.passwordHash !== auth.user.passwordHash) throw fail(409, 'Your password was just changed elsewhere. Sign in again.');
          if (change) { Object.assign(user, secret); state.sessions = state.sessions.filter(s => s.userId !== user.id || s === current); }
          else user.recovery = recovery.hashes;
          audit(state, user.id, change ? 'password.changed' : 'recovery-codes.created');
          return { user: safeUser(user), ...(recovery ? { recoveryCodes: recovery.codes } : {}) };
        }, { ...scope, sessions: true });
        reply(200, result); return true;
      }
      const discussion = urlPath.match(/^\/api\/sync\/comments\/([a-f0-9-]{36})\/([a-zA-Z0-9_-]{1,80})(?:\/(post|resolve|reopen|remove))?$/);
      if (discussion && comments) {
        const [,teamId,projectId,action='list'] = discussion;
        if (req.method !== (action === 'list' ? 'GET' : 'POST')) throw fail(405, 'Invalid method.');
        const data = write ? await body(req) : {};
        const change = (state, client) => {
          const { user } = session(state, req);
          return manageComments(client, { store:db, user, users:state.users, team:team(state,user,teamId),
            project:findProject(state,user,projectId,teamId), action, data, now,
            record:(event,id)=>audit(state,user.id,event,id) });
        };
        const at = { ...scope, projects:true };
        reply(200, await (write ? db.transaction(change,at) : db.read(change,at)));
        return true;
      }
      const replay = urlPath.match(/^\/api\/sync\/replays\/([a-f0-9-]{36})(?:\/(request|cancel|review|remove))?$/);
      if (replay && replayMethods.length) {
        const [,teamId,action = 'list'] = replay;
        if (req.method !== (action === 'list' ? 'GET' : 'POST')) throw fail(405, 'Invalid method.');
        const data = write ? await body(req) : {};
        const change = (state, client) => {
          const { user } = session(state, req);
          return manageReplay(client, { action, data, methods: replayMethods, user,
            team: team(state, user, teamId), projects: state.projects,
            record: (event, id) => audit(state, user.id, event, id) });
        };
        const at = { ...scope, projects: true };
        reply(200, await (write ? db.transaction(change, at) : db.read(change, at)));
        return true;
      }
      if (urlPath === '/api/sync/teams' || urlPath.startsWith('/api/sync/teams/')) { await teams(req, urlPath, scope, reply); return true; }
      // Persist only a canonical comparison. No filenames, notes, approvals or measurements.
      const plans = (state, user) => (state.brainvision || []).filter(p => p.userId === user.id)
        .map(({ id, createdAt, plan }) => ({ id, createdAt, plan }));
      if (urlPath === '/api/sync/brainvision' && req.method === 'GET') {
        reply(200, { plans: await db.read(state => plans(state, session(state, req).user), { ...scope, plans: true }) });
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
        }, { ...scope, plans: true }));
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
        }, { ...scope, plans: true });
        reply(200, { ok: true });
        return true;
      }
      if (urlPath === '/api/sync/quota' && req.method === 'GET') {
        reply(200, await db.read(state => {
          const { user } = session(state, req), own = state.projects.filter(p => p.userId === user.id);
          return { usedBytes: own.reduce((n,p) => n + projectMeta(p).bytes, 0), limitBytes: ACCOUNT_PROJECT_BYTES, projectCount: own.length, projectLimit: 100 };
        }, { ...scope, projects: true })); return true;
      }
      if (urlPath === '/api/sync/projects' && req.method === 'GET') {
        reply(200, await db.read(state => {
          const { user } = session(state, req), shared = new Set(teamsOf(state, user).map(t => t.id));
          return { projects: state.projects.filter(p => p.userId === user.id || shared.has(p.teamId)).map(projectMeta) };
        }, { ...scope, projects: true })); return true;
      }
      const publications = comments && /^\/api\/sync\/publications\/([a-f0-9-]{36})\/([a-zA-Z0-9_-]{1,80})(?:\/([a-f0-9-]{36})(?:\/(decide|remove))?)?$/.exec(urlPath);
      if (publications) {
        const [,teamId,projectId,releaseId,action] = publications;
        if (req.method !== (action ? 'POST' : 'GET')) throw fail(405,'Invalid method.');
        const data = write ? await body(req) : {};
        const work = (state,client) => {
          const {user} = session(state,req);
          return managePublication(client,{store:db,team:team(state,user,teamId),
            record:findProject(state,user,projectId,teamId),user,users:state.users,releaseId,action,data,now,
            audit:(event,item) => audit(state,user.id,event,projectId,item)});
        };
        const at = {...scope,projects:true};
        reply(200,await (write ? db.transaction(work,at) : db.read(work,at)));
        return true;
      }
      const special = comments && /^\/api\/sync\/publications\/([a-f0-9-]{36})\/([a-zA-Z0-9_-]{1,80})\/publish$/.exec(urlPath);
      const match = /^\/api\/sync\/projects\/([a-zA-Z0-9_-]{1,80})$/.exec(urlPath);
      if (match || special) {
        const id = special ? special[2] : match[1];
        if (special && req.method !== 'POST') throw fail(405,'Invalid method.');
        if (req.method === 'GET') {
          const ids = new URLSearchParams(query).getAll('teamId');
          if (ids.length > 1 || (ids.length && !ids[0])) throw fail(400,'Select exactly one team.');
          const record = await db.read(state => findProject(state, session(state, req).user, id, ids[0]), { ...scope, projects: true });
          if (!record) throw fail(404, 'Project not found.');
          reply(200, { ...projectMeta(record), project: projectForSync(record.project) }); return true;
        }
        if (special || req.method === 'PUT' || req.method === 'DELETE') {
          const data = await body(req);
          if (special) {
            if (Object.keys(data).length !== 3 || !['baseRevision','project','reviewerId'].every(k => Object.hasOwn(data,k)))
              throw fail(400,'Supply a base revision, a project and a reviewer.');
            data.teamId = special[1];
          }
          if (!Number.isSafeInteger(data.baseRevision) || data.baseRevision < 0) throw fail(400, 'A nonnegative baseRevision is required.');
          if (data.teamId !== undefined && (typeof data.teamId !== 'string' || !data.teamId)) throw fail(400, 'Invalid team.');
          let project;
          if (special || req.method === 'PUT') {
            if (data.project?.schema !== SYNC_SCHEMA) throw fail(400, 'Unsupported project sync schema.');
            try { project = projectForSync(data.project); } catch (e) { throw fail(400, e.message); }
            if (Object.keys(data.project).some(k => !(k in project))) throw fail(400, 'Unsupported project fields; analysis runs and settings must stay local.');
            if (special && !isDeepStrictEqual(data.project,project)) throw fail(400,'Review only the exact project sync fields.');
          }
          const result = await db.transaction(async (state,client) => {
            const { user } = session(state, req);
            const previous = findProject(state, user, id, data.teamId), index = state.projects.indexOf(previous);
            const teamId = previous ? previous.teamId : data.teamId;
            mayWrite(state, user, teamId);
            if (!previous && (data.baseRevision !== 0 || req.method === 'DELETE')) throw fail(409, 'The server copy was removed. Publish as a new copy.', 'conflict');
            if (previous && previous.revision !== data.baseRevision) throw fail(409, 'The server copy changed on another device. Download a copy before publishing again.', 'conflict');
            if (req.method === 'DELETE') { state.projects.splice(index, 1); audit(state, user.id, 'project.deleted', id); return { ok: true }; }
            if (!previous && state.projects.filter(p => ownerOf(p) === (teamId || user.id)).length >= 100) throw fail(409, 'An account or team can hold up to 100 projects.');
            const record = { id, ...(teamId ? { teamId } : { userId: user.id }), project, revision: (previous?.revision || 0) + 1, updatedAt: new Date(now()).toISOString() };
            enforceProjectQuota(state.projects, record, previous, db.totalBytes);
            if (previous) state.projects[index] = record; else state.projects.push(record);
            if (special) {
              const release = await publish(client,{store:db,team:team(state,user,teamId),record,user,reviewerId:data.reviewerId});
              audit(state,user.id,'publication.created',id,release);
              return {...projectMeta(record),releaseId:release.id,projectHash:release.projectHash};
            }
            audit(state, user.id, 'project.saved', id);
            return projectMeta(record);
          }, { ...scope, projects: true });
          reply(200, result); return true;
        }
      }
      if (urlPath === '/api/sync/account/export' && req.method === 'GET') {
        const exported = await db.read(async (state,client) => {
          const { user } = session(state,req);
          return { schema:'cerebro-account-export-v1', exportedAt:new Date(now()).toISOString(), user:safeUser(user),
            brainvision:plans(state,user),
            projects:state.projects.filter(p=>p.userId===user.id).map(p=>({...projectMeta(p), project:projectForSync(p.project)})),
            teams:teamsOf(state,user).map(t=>({id:t.id,name:t.name,role:roleIn(t,user)})),
            ...(comments ? {comments:await authoredComments(client,db,user), publications:await myPublications(client,db,user)} : {}),
            audit:state.audit.filter(a=>a.userId===user.id) };
        }, { ...scope, projects:true, plans:true, audit:true });
        reply(200,exported,{ 'Content-Disposition':'attachment; filename="cerebro-account.json"' }); return true;
      }
      if (urlPath === '/api/sync/account' && req.method === 'DELETE') {
        const data = await body(req);
        if (data.confirmUsername !== auth.user.username) throw fail(400, 'Type your username to confirm deletion.');
        await db.transaction(state => { const { user } = session(state, req);
          for (const t of teamsOf(state, user)) {
            t.members = t.members.filter(m => m.userId !== user.id);
            if (t.members.length) { keepAnOwner(t); continue; }
            state.teams = state.teams.filter(x => x !== t); state.projects = state.projects.filter(p => p.teamId !== t.id);
          }
          for (const k of ['sessions', 'projects', 'audit', 'brainvision']) state[k] = (state[k] || []).filter(v => v.userId !== user.id); state.users = state.users.filter(u => u.id !== user.id); }, { ...scope, projects: true, sessions: true });
        reply(200, { ok: true }, { 'Set-Cookie': cookie('') }); return true;
      }
      throw fail(404, 'Sync endpoint not found.');
    } catch (e) {
      reply(e.status || 500, { error: e.status ? e.message : 'Sync could not save this request. Your local workspace is unchanged.', ...(e.code ? { code: e.code } : {}) });
    }
    return true;
  }
  return { handle, health: () => db.health(), async close() { clearInterval(purge); authLimits.stop(); nameLimits.stop(); await db.close(); } };
}
