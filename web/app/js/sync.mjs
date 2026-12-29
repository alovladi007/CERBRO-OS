import { createPublicationClient } from './publications.mjs';
import { store, newProject } from './store.mjs';
import { projectForSync, projectFingerprint, SYNC_SCHEMA } from './sync-project.mjs';

export function createSyncClient({ workspace = store, fetchImpl = (...args) => fetch(...args), baseURL = new URL('../../api/sync/', import.meta.url) } = {}) {
  const base = new URL(baseURL), state = { available: false, registration: false, user: null, csrf: null, organisation: null };
  async function request(route, method = 'GET', data) {
    const response = await fetchImpl(new URL(route, base), { method, credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', ...(data ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' && state.csrf ? { 'X-CSRF-Token': state.csrf } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}), signal: AbortSignal.timeout(15000) });
    if (!(response.headers.get('content-type') || '').includes('application/json')) throw Object.assign(Error('This host does not provide project sync.'), { status: response.status, unavailable: true });
    const body = await response.json();
    if (!response.ok) {
      if (response.status === 401) { state.user = null; state.csrf = null; }
      throw Object.assign(Error(body.error || 'Project sync failed.'), { status: response.status, code: body.code });
    }
    return body;
  }
  function requireUser() { if (!state.user) throw Error('Sign in first.'); return state.user; }
  function link(project) {
    const user = requireUser(), c = project.sync;
    return c?.origin === base.origin && c?.userId === user.id ? c : null;
  }
  return {
    state,
    ...createPublicationClient({state,request,workspace,link,requireUser}),
    async connect() {
      const result = await request('status');
      state.available = result.enabled === true && result.schema === SYNC_SCHEMA;
      state.replays = result.replays === true;
      state.comments = result.comments === true;
      state.publications = result.publications === true;
      state.registration = !!result.registration; state.organisation = result.organisation || null;
      if (!state.available) { state.user = null; state.csrf = null; return state; }
      const session = await request('session');
      state.user = session.user || null; state.csrf = session.csrf || null;
      return state;
    },
    async authenticate(username, password, register = false) {
      const session = await request(register ? 'register' : 'login', 'POST', { username, password });
      state.user = session.user; state.csrf = session.csrf; return session.recoveryCodes || null;
    },
    async recover(username, code, password) {
      const session = await request('recover', 'POST', { username, code, password });
      state.user = session.user; state.csrf = session.csrf;
    },
    organisationURL: () => new URL('oidc/start', base).href,
    async changePassword(password, newPassword) { await request('password', 'POST', { password, newPassword }); },
    async newRecoveryCodes(password) { return (await request('recovery-codes', 'POST', { password })).recoveryCodes; },
    async comments(teamId,projectId) {
      return request('comments/' + encodeURIComponent(teamId) + '/' + encodeURIComponent(projectId));
    },
    async commentAction(teamId,projectId,action,data) {
      if (!['post','resolve','reopen','remove'].includes(action)) throw Error('Invalid comment action.');
      return request('comments/' + encodeURIComponent(teamId) + '/' + encodeURIComponent(projectId) + '/' + action,'POST',data);
    },
    async replays(id) { return request('replays/' + encodeURIComponent(id)); },
    async replayAction(id, action, data) {
      if (!['request','cancel','review','remove'].includes(action)) throw Error('Invalid replay action.');
      return request('replays/' + encodeURIComponent(id) + '/' + action, 'POST', data);
    },
    async teams() { return (await request('teams')).teams; },
    async createTeam(name) { return request('teams', 'POST', { name }); },
    async joinTeam(code) { return request('teams/join', 'POST', { code }); },
    async invite(id, role) { return request(`teams/${id}/invites`, 'POST', { role }); },
    async cancelInvites(id) { return request(`teams/${id}/invites`, 'DELETE', {}); },
    async setRole(id, member, role) { return request(`teams/${id}/members/${member}`, 'PATCH', { role }); },
    async removeMember(id, member) { return request(`teams/${id}/members/${member}`, 'DELETE', {}); },
    async deleteTeam(id, confirmName) { return request(`teams/${id}`, 'DELETE', { confirmName }); },
    async logout() { await request('logout', 'POST', {}); state.user = null; state.csrf = null; },
    async list() { return (await request('projects')).projects; },
    async listBrainvision() { return (await request('brainvision')).plans; },
    async saveBrainvision({ tasks, commit }) { return request('brainvision', 'POST', { tasks, commit }); },
    async deleteBrainvision(id) { return request('brainvision/' + encodeURIComponent(id), 'DELETE'); },
    async quota() { return request('quota'); },
    async status(project) {
      const c = link(project);
      if (!c) return 'Local only';
      return c.fingerprint === await projectFingerprint(project) ? `Synced · revision ${c.revision}` : 'Local changes to publish';
    },
    async publish(project, { asNew = false, teamId } = {}) {
      const user = requireUser();
      const payload = projectForSync(project);
      let c = asNew || teamId ? null : link(project);
      if (!c) {
        c = { origin: base.origin, userId: user.id, id: crypto.randomUUID(), revision: 0, fingerprint: null, ...(teamId ? { teamId } : {}) };
        const previous = project.sync;
        project.sync = c;
        // Persist the identity before sending, so a lost response cannot silently create duplicates on retry.
        if (!await workspace.save()) { project.sync = previous; throw Error('Local storage is unavailable. Export a backup before syncing.'); }
      }
      const fingerprint = await projectFingerprint(payload);
      const result = await request('projects/' + encodeURIComponent(c.id), 'PUT', { project: payload, baseRevision: c.revision, ...(c.teamId ? { teamId: c.teamId } : {}) });
      // Only mark the snapshot actually uploaded as synced. Edits made during the request remain dirty.
      if (project.sync === c) {
        project.sync = { ...c, revision: result.revision, fingerprint };
        if (!await workspace.save()) throw Error('The server copy was saved, but local storage failed. Export a local backup; you can recover the server copy from the project list.');
      }
      return result;
    },
    async downloadCopy(id,teamId) {
      const user = requireUser();
      const result = await request('projects/' + encodeURIComponent(id) +
        (teamId ? '?teamId='+encodeURIComponent(teamId) : ''));
      if (teamId && result.teamId!==teamId) throw Error('The team copy differs. Refresh the project list.');
      const payload = projectForSync(result.project), { schema, ...fields } = payload;
      const copy = { ...newProject(), ...fields, id: crypto.randomUUID(), runs: [], sync: {
        origin: base.origin, userId: user.id, id, revision: result.revision, ...(result.teamId ? { teamId: result.teamId } : {}), fingerprint: await projectFingerprint(payload),
      } };
      if (!await workspace.update((p, state) => { state.projects.push(copy); state.activeProjectId = copy.id; })) throw Error('The downloaded copy is in memory only because local storage failed. Export a backup before closing this page.');
      return copy;
    },
    async remove(id,baseRevision,teamId) {
      return request('projects/'+encodeURIComponent(id),'DELETE',{baseRevision,...(teamId?{teamId}:{})});
    },
    async exportAccount() { return request('account/export'); },
    async deleteAccount(confirmUsername) { await request('account', 'DELETE', { confirmUsername }); state.user = null; state.csrf = null; },
  };
}
export const syncClient = createSyncClient();
