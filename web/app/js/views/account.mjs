import { publicationPanel, wirePublications } from './team-publications.mjs';
import { commentPanel, wireComments } from './team-comments.mjs';
import { replayPanel, wireReplays } from './team-replays.mjs';
import { store } from '../store.mjs';
import { syncClient } from '../sync.mjs';
import { $, esc, pageHead, notice, table, toast, download, confirmDialog, modal, closeModal } from '../ui.mjs';

const usernameField = '<label class="field">Username<input name="username" autocomplete="username" required minlength="3" maxlength="40" pattern="[a-zA-Z0-9][a-zA-Z0-9_.\\-]{2,39}"></label>';
const passwordField = (name, label, complete) => `<label class="field">${label}<input type="password" name="${name}" autocomplete="${complete}" required minlength="12" maxlength="128"></label>`;
const roleOptions = selected => ['owner', 'editor', 'viewer'].map(r => `<option value="${r}"${r === selected ? ' selected' : ''}>${{ owner: 'Owner', editor: 'Can edit', viewer: 'View only' }[r]}</option>`).join('');

// Clear these codes when the dialog closes, before a queued close event could erase a new prompt.
function secretModal(html) {
  const d = modal(html), body = $('#dialog-body', d), codes = $('.recovery-codes', body);
  const watch = new MutationObserver(() => {
    if (d.open && body.contains(codes)) return;
    watch.disconnect();
    if (body.contains(codes)) body.replaceChildren();
  });
  watch.observe(d, { attributes: true, attributeFilter: ['open'] });
  watch.observe(body, { childList: true });
}

/** Codes are shown once; the server keeps only their hashes. */
function showCodes(codes, done) {
  secretModal(`<h2>Save your recovery codes</h2><p>Each code resets your password once. They are shown only now, and nobody can look them up for you later.</p>
    <pre class="recovery-codes">${codes.map(esc).join('\n')}</pre>
    <div class="actions"><button class="btn" id="codes-download">Download codes</button><button class="btn primary" id="codes-done">I have saved them</button></div>`);
  $('#codes-download').onclick = () => download('cerebro-recovery-codes.txt', codes.join('\n') + '\n');
  $('#codes-done').onclick = () => { closeModal(); done?.(); };
}

export async function render(main, { params: [outcome] = [] } = {}) {
  const screen = document.createElement('div'); main.replaceChildren(screen);
  screen.innerHTML = pageHead('Workspace', 'Account & project sync.', 'Keep a server copy of selected research projects and bring it to another device.') + '<p role="status">Checking this server…</p>';
  let state;
  try { state = await syncClient.connect(); }
  catch (error) {
    if (!screen.isConnected) return;
    screen.innerHTML = pageHead('Workspace', 'Account & project sync.', 'Your browser workspace remains available.')
      + notice(error.unavailable ? 'This is a static site. Project sync requires the Cerebro Node server with sync enabled. Use Library & provenance to export a backup for another device.' : `Cannot connect to project sync: ${esc(error.message)} You can continue working locally.`, 'warn')
      + '<p><a class="btn" href="#library">Open local backups</a> <button class="btn" id="sync-retry">Retry connection</button></p>';
    $('#sync-retry', screen).onclick = () => render(main); return;
  }
  if (!screen.isConnected) return;
  const head = pageHead('Workspace', 'Account & project sync.', 'Optional sync for research projects. Your browser remains the working copy.');
  const scope = notice('<strong>You choose what to publish.</strong> A project copy includes saved publications, searches, screening decisions, protocols and notes. Only the current protocol is published. Earlier versions, change notes, the research notebook, saved-search notifications, analysis runs, uploaded datasets, model files and API keys stay on this device. Free text is included; do not enter patient or confidential participant information.');
  if (!state.available) {
    screen.innerHTML = head + notice('Sync is not enabled on this server. Local projects and backups work as usual. To enable the pilot, follow docs/SYNC.md in the repository.') + '<a class="btn" href="#library">Open local backups</a>'; return;
  }
  if (!state.user) {
    const refused = outcome === 'closed' ? 'This server is not accepting new accounts. Ask its administrator for access.' : outcome === 'failed' ? 'Sign-in through your organisation did not finish. Try again.' : '';
    screen.innerHTML = head + scope + (refused ? notice(refused, 'warn') : '') + `<section class="card sync-auth"><h2>Sign in to this server</h2><p class="muted">Accounts are specific to this Cerebro server.</p>
      ${state.organisation ? `<p><a class="btn primary" href="${esc(syncClient.organisationURL())}">Sign in with ${esc(state.organisation)}</a></p><p class="muted small">Or use a password for this server.</p>` : ''}
      <form id="account-form">${usernameField}
      <label class="field">Password<input type="password" name="password" autocomplete="current-password" required minlength="12" maxlength="128"><small>Use 12–128 characters.</small></label>
      <p class="feedback" role="status" aria-live="polite"></p><div class="actions"><button class="btn primary" type="submit" name="action" value="login">Sign in</button>${state.registration ? '<button class="btn" type="submit" name="action" value="register">Create account</button>' : ''}</div></form>
      <details class="account-more"><summary>Forgot your password?</summary><form id="recover-form"><p class="muted">Use one of the recovery codes you saved when you created the account. Resetting signs out all your devices.</p>${usernameField}
      <label class="field">Recovery code<input name="code" autocomplete="off" spellcheck="false" required maxlength="40"></label>${passwordField('password', 'New password', 'new-password')}
      <p class="feedback" role="status" aria-live="polite"></p><button class="btn" type="submit">Reset password</button></form></details></section>`;
    const wire = (selector, busy, work) => { $(selector, screen).onsubmit = async event => {
      event.preventDefault(); const form = event.currentTarget, data = new FormData(form), register = event.submitter?.value === 'register';
      const buttons = [...form.querySelectorAll('button')], feedback = $('.feedback', form); buttons.forEach(b => b.disabled = true); feedback.textContent = register ? 'Creating account…' : busy;
      try { const codes = await work(data, register); form.reset(); if (codes) showCodes(codes); if (screen.isConnected) await render(main); }
      catch (error) { feedback.textContent = error.message; buttons.forEach(b => b.disabled = false); }
    }; };
    wire('#account-form', 'Signing in…', (data, register) => syncClient.authenticate(data.get('username'), data.get('password'), register));
    wire('#recover-form', 'Resetting password…', data => syncClient.recover(data.get('username'), data.get('code'), data.get('password')));
    return;
  }
  let remote, statuses, quota, teams;
  try { [remote, statuses, quota, teams] = await Promise.all([syncClient.list(), Promise.all(store.state.projects.map(p => syncClient.status(p))), syncClient.quota().catch(() => null), syncClient.teams()]); }
  catch (error) { screen.innerHTML = head + notice(esc(error.message), 'warn') + '<button class="btn" id="sync-retry">Retry connection</button>'; $('#sync-retry', screen).onclick = () => render(main); return; }
  if (!screen.isConnected) return;
  const projects = [...store.state.projects];
  const writable = teams.filter(t => t.role !== 'viewer'), teamName = id => teams.find(t => t.id === id)?.name;
  const mib = n => (Number(n) / 1048576).toFixed(2);
  const quotaPanel = quota ? `<p><strong>${mib(quota.usedBytes)} / ${mib(quota.limitBytes)} MiB</strong> · ${esc(quota.projectCount)} / ${esc(quota.projectLimit)} projects</p><progress aria-label="Server project storage usage" value="${Math.min(quota.usedBytes, quota.limitBytes)}" max="${Number(quota.limitBytes)}"></progress><p class="muted small">Account copy usage; shared server capacity may also limit uploads.</p>` : '<p class="muted small">Quota information unavailable on this server.</p>';
  screen.innerHTML = head + scope + `<section class="card"><div class="sync-heading"><div><h2>Signed in as ${esc(state.user.username)}</h2><p class="muted small">Manual sync · encrypted server storage</p></div><button class="btn" id="sign-out">Sign out</button></div>
    <h3>Server storage quota</h3>${quotaPanel}<p id="sync-feedback" role="status" aria-live="polite">No uploads happen until you choose Publish.</p></section>
    <section class="card sync-section"><h2>Projects on this device</h2><p class="muted">Publish the latest version, or create a separate server copy to preserve both versions after a conflict.</p>
      ${table(['Project', 'Status', 'Actions'], projects.map((p, i) => [`<strong>${esc(p.name)}</strong>`, esc(statuses[i]), `<button class="btn small" data-publish="${i}">Publish</button> <button class="btn small" data-new="${i}">Publish as new copy</button>${writable.length ? ` <button class="btn small" data-share="${i}">Publish to a team</button>` : ''}`]))}</section>
    <section class="card sync-section"><div class="sync-heading"><h2>Projects on this server</h2><button class="btn small" id="refresh-sync">Refresh</button></div><p class="muted">Downloads create a new local project. Your existing work is preserved. Remove deletes only the server copy.</p>
      ${remote.length ? table(['Project', 'Belongs to', 'Revision', 'Updated', 'Size (MiB)', 'Actions'], remote.map((p, i) => [esc(p.name), esc(p.teamId ? teamName(p.teamId) || 'Team' : 'You'), p.revision, esc(new Date(p.updatedAt).toLocaleString()), Number.isFinite(p.bytes) ? mib(p.bytes) : '—', `<button class="btn small" data-copy="${i}">Download copy</button>${!p.teamId || writable.some(t => t.id === p.teamId) ? ` <button class="btn small danger" data-remove="${i}">Remove</button>` : ''}`])) : '<p class="muted">No server copies yet. Publish a project to get started.</p>'}</section>
    <section class="card sync-section"><h2>Teams</h2><p class="muted">Members see every project published to the team. Editors can also publish and remove them; owners manage people.</p>
      ${teams.map((t, i) => `<div class="team"><h3>${esc(t.name)}</h3>${table(['Member', 'Role', 'Actions'], t.members.map(m => [esc(m.username) + (m.id === state.user.id ? ' (you)' : ''),
        t.role === 'owner' ? `<select aria-label="Role for ${esc(m.username)}" data-role="${i}" data-member="${esc(m.id)}">${roleOptions(m.role)}</select>` : esc({ owner: 'Owner', editor: 'Can edit', viewer: 'View only' }[m.role]),
        t.role === 'owner' || m.id === state.user.id ? `<button class="btn small danger" data-leave="${i}" data-member="${esc(m.id)}">${m.id === state.user.id ? 'Leave' : 'Remove'}</button>` : '']))}
        ${t.role === 'owner' ? `<div class="actions"><label>Invite as <select data-invite-role="${i}">${roleOptions('editor')}</select></label><button class="btn small" data-invite="${i}">Create invitation code</button>${t.openInvites ? `<button class="btn small" data-cancel="${i}">Cancel ${t.openInvites} open invitation${t.openInvites === 1 ? '' : 's'}</button>` : ''}<button class="btn small danger" data-delete-team="${i}">Delete team</button></div>` : ''}</div>`).join('')}
      <div class="team-forms"><form id="team-create"><label class="field">New team name<input name="name" required maxlength="80"></label><button class="btn" type="submit">Create team</button></form>
      <form id="team-join"><label class="field">Invitation code<input name="code" autocomplete="off" spellcheck="false" required maxlength="40"></label><button class="btn" type="submit">Join team</button></form></div></section>
    ${state.publications && teams.length ? publicationPanel(teams) : ''}
    ${state.comments && teams.length ? commentPanel(teams,remote) : ''}
    ${state.replays && teams.length ? replayPanel(teams) : ''}
    ${state.user.signIn === 'password' ? `<section class="card sync-section"><h2>Password and recovery</h2><p>${state.user.recoveryCodes ? `You have ${state.user.recoveryCodes} unused recovery code${state.user.recoveryCodes === 1 ? '' : 's'}.` : '<strong>You have no recovery codes.</strong> Without one, a forgotten password cannot be reset.'}</p>
      <div class="team-forms"><form id="password-form">${passwordField('password', 'Current password', 'current-password')}${passwordField('newPassword', 'New password', 'new-password')}<button class="btn" type="submit">Change password</button></form>
      <form id="codes-form">${passwordField('password', 'Current password', 'current-password')}<p class="muted small">New codes replace all earlier ones.</p><button class="btn" type="submit">Create new recovery codes</button></form></div></section>` : ''}
    <section class="card sync-section"><h2>Account data</h2><p class="muted">Export includes server project copies and retained activity records. Deleting this account removes its server copies and sessions; local projects remain.</p>
      <div class="actions"><button class="btn" id="export-account">Export account</button><button class="btn danger" id="delete-account">Delete account</button></div></section>`;
  if (state.publications && teams.length) wirePublications(screen,teams,projects,remote,syncClient,action);
  if (state.comments) wireComments(screen,teams,remote,syncClient);
  wireReplays(screen, teams, remote, syncClient);
  async function action(work, message) {
    const controls = [...screen.querySelectorAll('button:not(:disabled)')]; controls.forEach(b => b.disabled = true);
    const feedback = $('#sync-feedback', screen); feedback.textContent = 'Working…';
    try { await work(); toast(message, 'good'); if (screen.isConnected) await render(main); }
    catch (error) { feedback.textContent = error.code === 'conflict' ? `${error.message} Refresh the server list, then download a copy to compare. Your local changes were kept.` : error.message; feedback.setAttribute('role', 'alert'); controls.forEach(b => b.disabled = false); }
  }
  $('#refresh-sync', screen).onclick = () => render(main);
  $('#sign-out', screen).onclick = () => action(() => syncClient.logout(), 'Signed out. Local projects remain on this device.');
  screen.querySelectorAll('[data-publish]').forEach(b => b.onclick = () => action(() => syncClient.publish(projects[Number(b.dataset.publish)]), 'Project published.'));
  screen.querySelectorAll('[data-new]').forEach(b => b.onclick = async () => {
    if (await confirmDialog('Publish this project as a separate server copy?', { confirmLabel: 'Publish new copy' })) action(() => syncClient.publish(projects[Number(b.dataset.new)], { asNew: true }), 'New server copy published.');
  });
  screen.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => action(() => syncClient.downloadCopy(remote[Number(b.dataset.copy)].id,remote[Number(b.dataset.copy)].teamId), 'Server project downloaded as a new local copy.'));
  screen.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
    const p = remote[Number(b.dataset.remove)];
    if (await confirmDialog(`Remove the server copy of “${p.name}”? Local copies will remain.`, { confirmLabel: 'Remove server copy', danger: true })) action(() => syncClient.remove(p.id, p.revision, p.teamId), 'Server copy removed.');
  });
  const pick = (selector, fn) => screen.querySelectorAll(selector).forEach(el => { el[el.tagName === 'SELECT' ? 'onchange' : 'onclick'] = () => fn(teams[Number(Object.values(el.dataset)[0])], el); });
  const submit = (selector, work, message) => { const form = $(selector, screen); if (form) form.onsubmit = event => { event.preventDefault(); const data = new FormData(form); action(() => work(data), message); }; };
  submit('#team-create', data => syncClient.createTeam(data.get('name')), 'Team created.');
  submit('#team-join', data => syncClient.joinTeam(data.get('code')), 'You joined the team.');
  submit('#password-form', data => syncClient.changePassword(data.get('password'), data.get('newPassword')), 'Password changed. Other devices were signed out.');
  submit('#codes-form', async data => showCodes(await syncClient.newRecoveryCodes(data.get('password'))), 'Recovery codes replaced.');
  pick('select[data-role]', (t, el) => action(() => syncClient.setRole(t.id, el.dataset.member, el.value), 'Role changed.').then(() => { if (el.isConnected) el.value = t.members.find(m => m.id === el.dataset.member).role; }));
  pick('[data-leave]', async (t, el) => { const me = el.dataset.member === state.user.id; if (await confirmDialog(me ? `Leave “${t.name}”? You will lose access to its projects.` : `Remove this member from “${t.name}”?`, { confirmLabel: me ? 'Leave team' : 'Remove member', danger: true })) action(() => syncClient.removeMember(t.id, el.dataset.member), me ? 'You left the team.' : 'Member removed.'); });
  pick('[data-cancel]', t => action(() => syncClient.cancelInvites(t.id), 'Invitations cancelled.'));
  pick('[data-invite]', (t, el) => { const role = screen.querySelector(`[data-invite-role="${el.dataset.invite}"]`).value; action(async () => {
    const invite = await syncClient.invite(t.id, role);
    secretModal(`<h2>Invitation to ${esc(t.name)}</h2><p>Send this code privately to one person. It works once, until ${esc(new Date(invite.expiresAt).toLocaleDateString())}.</p><pre class="recovery-codes">${esc(invite.code)}</pre><button class="btn primary" id="invite-done">Done</button>`);
    $('#invite-done').onclick = closeModal;
  }, 'Invitation created.'); });
  pick('[data-delete-team]', t => { const confirmName = prompt(`Type “${t.name}” to delete this team and every project published to it.`); if (confirmName !== null) action(() => syncClient.deleteTeam(t.id, confirmName), 'Team deleted.'); });
  screen.querySelectorAll('[data-share]').forEach(b => b.onclick = () => {
    modal(`<h2>Publish to a team</h2><p>Every member will be able to read this project. Later uses of Publish update the team copy.</p><label class="field">Team<select id="share-team">${writable.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label><div class="actions"><button class="btn" id="share-cancel">Cancel</button><button class="btn primary" id="share-go">Publish</button></div>`);
    $('#share-cancel').onclick = closeModal;
    $('#share-go').onclick = () => { const teamId = $('#share-team').value; closeModal(); action(() => syncClient.publish(projects[Number(b.dataset.share)], { teamId }), 'Project published to the team.'); };
  });
  $('#export-account', screen).onclick = () => action(async () => download('cerebro-account.json', JSON.stringify(await syncClient.exportAccount(), null, 2)), 'Account export downloaded.');
  $('#delete-account', screen).onclick = async () => {
    const username = prompt(`Type “${state.user.username}” to delete this account and all its server copies.`);
    if (username !== null) action(() => syncClient.deleteAccount(username), 'Account deleted. Local projects remain.');
  };
}
