import { store } from '../store.mjs';
import { syncClient } from '../sync.mjs';
import { $, esc, pageHead, notice, table, toast, download, confirmDialog } from '../ui.mjs';

export async function render(main) {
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
  const scope = notice('<strong>You choose what to publish.</strong> A project copy includes saved publications, searches, screening decisions, protocols and notes. Analysis runs, uploaded datasets, model files and API keys stay on this device. Free text is included; do not enter patient or confidential participant information.');
  if (!state.available) {
    screen.innerHTML = head + notice('Sync is not enabled on this server. Local projects and backups work as usual. To enable the pilot, follow docs/SYNC.md in the repository.') + '<a class="btn" href="#library">Open local backups</a>'; return;
  }
  if (!state.user) {
    screen.innerHTML = head + scope + `<section class="card sync-auth"><h2>Sign in to this server</h2><p class="muted">Accounts are specific to this Cerebro server. This pilot uses a username and password.</p>
      <form id="account-form"><label class="field">Username<input name="username" autocomplete="username" required minlength="3" maxlength="40" pattern="[a-zA-Z0-9][a-zA-Z0-9_.-]{2,39}"></label>
      <label class="field">Password<input type="password" name="password" autocomplete="current-password" required minlength="12" maxlength="128"><small>Use 12–128 characters. Password recovery is not available in this pilot.</small></label>
      <p id="account-feedback" role="status" aria-live="polite"></p><div class="actions"><button class="btn primary" type="submit" name="action" value="login">Sign in</button>${state.registration ? '<button class="btn" type="submit" name="action" value="register">Create account</button>' : ''}</div></form></section>`;
    $('#account-form', screen).onsubmit = async event => {
      event.preventDefault(); const form = event.currentTarget, data = new FormData(form), register = event.submitter?.value === 'register';
      const buttons = [...form.querySelectorAll('button')]; buttons.forEach(b => b.disabled = true);
      const feedback = $('#account-feedback', screen); feedback.textContent = register ? 'Creating account…' : 'Signing in…';
      try { await syncClient.authenticate(data.get('username'), data.get('password'), register); form.reset(); if (screen.isConnected) await render(main); }
      catch (error) { feedback.textContent = error.message; buttons.forEach(b => b.disabled = false); }
    }; return;
  }
  let remote, statuses, quota;
  try { [remote, statuses, quota] = await Promise.all([syncClient.list(), Promise.all(store.state.projects.map(p => syncClient.status(p))), syncClient.quota().catch(() => null)]); }
  catch (error) { screen.innerHTML = head + notice(esc(error.message), 'warn') + '<button class="btn" id="sync-retry">Retry connection</button>'; $('#sync-retry', screen).onclick = () => render(main); return; }
  if (!screen.isConnected) return;
  const projects = [...store.state.projects];
  const mib = n => (Number(n) / 1048576).toFixed(2);
  const quotaPanel = quota ? `<p><strong>${mib(quota.usedBytes)} / ${mib(quota.limitBytes)} MiB</strong> · ${esc(quota.projectCount)} / ${esc(quota.projectLimit)} projects</p><progress aria-label="Server project storage usage" value="${Math.min(quota.usedBytes, quota.limitBytes)}" max="${Number(quota.limitBytes)}"></progress><p class="muted small">Account copy usage; shared server capacity may also limit uploads.</p>` : '<p class="muted small">Quota information unavailable on this server.</p>';
  screen.innerHTML = head + scope + `<section class="card"><div class="sync-heading"><div><h2>Signed in as ${esc(state.user.username)}</h2><p class="muted small">Single-server pilot · manual sync · encrypted server storage</p></div><button class="btn" id="sign-out">Sign out</button></div>
    <h3>Server storage quota</h3>${quotaPanel}<p id="sync-feedback" role="status" aria-live="polite">No uploads happen until you choose Publish.</p></section>
    <section class="card sync-section"><h2>Projects on this device</h2><p class="muted">Publish the latest version, or create a separate server copy to preserve both versions after a conflict.</p>
      ${table(['Project', 'Status', 'Actions'], projects.map((p, i) => [`<strong>${esc(p.name)}</strong>`, esc(statuses[i]), `<button class="btn small" data-publish="${i}">Publish</button> <button class="btn small" data-new="${i}">Publish as new copy</button>`]))}</section>
    <section class="card sync-section"><div class="sync-heading"><h2>Projects on this server</h2><button class="btn small" id="refresh-sync">Refresh</button></div><p class="muted">Downloads create a new local project. Your existing work is preserved. Remove deletes only the server copy.</p>
      ${remote.length ? table(['Project', 'Revision', 'Updated', 'Size (MiB)', 'Actions'], remote.map((p, i) => [esc(p.name), p.revision, esc(new Date(p.updatedAt).toLocaleString()), Number.isFinite(p.bytes) ? mib(p.bytes) : '—', `<button class="btn small" data-copy="${i}">Download copy</button> <button class="btn small danger" data-remove="${i}">Remove</button>`])) : '<p class="muted">No server copies yet. Publish a project to get started.</p>'}</section>
    <section class="card sync-section"><h2>Account data</h2><p class="muted">Export includes server project copies and retained activity records. Deleting this account removes its server copies and sessions; local projects remain.</p>
      <div class="actions"><button class="btn" id="export-account">Export account</button><button class="btn danger" id="delete-account">Delete account</button></div></section>`;
  async function action(work, message) {
    const controls = [...screen.querySelectorAll('button')]; controls.forEach(b => b.disabled = true);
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
  screen.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => action(() => syncClient.downloadCopy(remote[Number(b.dataset.copy)].id), 'Server project downloaded as a new local copy.'));
  screen.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
    const p = remote[Number(b.dataset.remove)];
    if (await confirmDialog(`Remove the server copy of “${p.name}”? Local copies will remain.`, { confirmLabel: 'Remove server copy', danger: true })) action(() => syncClient.remove(p.id, p.revision), 'Server copy removed.');
  });
  $('#export-account', screen).onclick = () => action(async () => download('cerebro-account.json', JSON.stringify(await syncClient.exportAccount(), null, 2)), 'Account export downloaded.');
  $('#delete-account', screen).onclick = async () => {
    const username = prompt(`Type “${state.user.username}” to delete this account and all its server copies.`);
    if (username !== null) action(() => syncClient.deleteAccount(username), 'Account deleted. Local projects remain.');
  };
}
