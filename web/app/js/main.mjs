// Cerebro OS — workspace shell: routing, navigation, projects, theme, command palette.
import { store } from './store.mjs';
import { preloadRoute } from './preload.mjs';
import { $, $$, esc, icon, toast, modal, closeModal, applyTheme, currentTheme, download } from './ui.mjs';

export const ROUTES = [
  { id: 'overview', label: 'Overview', icon: 'home', group: 'Workspace', load: () => import('./views/overview.mjs') },
  { id: 'research-labs', label: 'Research laboratories', icon: 'flask', group: 'Research', load: () => import('./views/research-labs.mjs') },
  { id: 'evidence', label: 'Evidence search', icon: 'search', group: 'Evidence', load: () => import('./views/evidence.mjs') },
  { id: 'screening', label: 'Screening', icon: 'filter', group: 'Evidence', count: p => Object.keys(p.screening).length ? `${Object.keys(p.screening).length}/${p.papers.length}` : '' , load: () => import('./views/screening.mjs') },
  { id: 'biomarker-trials', label: 'Biomarker trials', icon: 'chart', group: 'Evidence', load: async () => ({ render: (await import('./views/research-tools.mjs')).oncology }) },
  { id: 'paired-review', label: 'Paired screening', icon: 'chart', group: 'Evidence', load: () => import('./views/paired-screening.mjs') },
  { id: 'journal-club', label: 'Journal club', icon: 'chart', group: 'Evidence', load: async () => ({ render: (await import('./views/research-tools.mjs')).journal }) },
  { id: 'genes', label: 'Gene dossier', icon: 'dna', group: 'Evidence', load: () => import('./views/genes.mjs') },
  { id: 'datasets', label: 'Dataset discovery', icon: 'database', group: 'Evidence', load: () => import('./views/datasets.mjs') },
  { id: 'alteration-survival', label: 'Survival by alteration', icon: 'chart', group: 'Analyze', load: () => import('./views/alteration-survival.mjs') },
  { id: 'tmb', label: 'Tumour mutational burden', icon: 'chart', group: 'Analyze', load: () => import('./views/tmb.mjs') },
  { id: 'mutation-landscape', label: 'Mutation landscape', icon: 'chart', group: 'Analyze', load: async () => ({ render: (await import('./views/research-tools.mjs')).landscape }) },
  { id: 'benefit-intervals', label: 'Net-benefit intervals', icon: 'chart', group: 'Analyze', load: async () => ({ render: (await import('./views/research-tools.mjs')).ml }) },
  { id: 'lab', label: 'Analysis lab', icon: 'flask', group: 'Analyze', load: () => import('./views/lab.mjs') },
  { id: 'models', label: 'Pretrained models', icon: 'cube', group: 'Analyze', load: () => import('./views/models.mjs') },
  { id: 'recording-replay', label: 'Multichannel replay', icon: 'wave', group: 'Engineering', load: () => import('./views/recording-replay.mjs') },
  { id: 'phantom-replay', label: 'Head-phantom replay', icon: 'wave', group: 'Engineering', load: () => import('./views/phantom-replay.mjs') },
  { id: 'phantom-shift', label: 'Phantom transfer', icon: 'chart', group: 'Engineering', load: () => import('./views/phantom-shift.mjs') },
  { id: 'twin-registry', label: 'Twin registry', icon: 'wave', group: 'Engineering', load: () => import('./views/twin-registry.mjs') },
  { id: 'device-qualification', label: 'Device qualification', icon: 'wave', group: 'Engineering', load: () => import('./views/device-qualification.mjs') },
  { id: 'device-twin', label: 'Device twin', icon: 'wave', group: 'Engineering', load: () => import('./views/device-twin.mjs') },
  { id: 'protocols', label: 'Study protocols', icon: 'doc', group: 'Write', count: p => p.protocols.length || '', load: () => import('./views/protocols.mjs') },
  { id: 'library', label: 'Library & provenance', icon: 'library', group: 'Write', count: p => p.papers.length || '', load: () => import('./views/library.mjs') },
  { id: 'settings', label: 'Settings & policy', icon: 'settings', group: 'System', load: () => import('./views/settings.mjs') },
  { id: 'account', label: 'Account & sync', icon: 'shield', group: 'System', load: () => import('./views/account.mjs') },
];

const main = $('#main');
let renderToken = 0;

function renderNav() {
  const p = store.project, current = (location.hash.slice(1) || 'overview').split('/')[0];
  let group = '';
  $('#nav').innerHTML = ROUTES.map(r => {
    const g = r.group !== group ? `<div class="group">${r.group}</div>` : '';
    group = r.group;
    const c = r.count ? r.count(p) : '';
    return `${g}<a href="#${r.id}" data-nav="${r.id}"${r.id === current ? ' class="active" aria-current="page"' : ''}>${icon(r.icon)}<span>${r.label}</span>${c ? `<span class="count">${c}</span>` : ''}</a>`;
  }).join('');
  $('#project-select').innerHTML = store.state.projects.map(x => `<option value="${esc(x.id)}"${x.id === p.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  $('#crumb-project').textContent = p.name;
  const pill = $('#storage-pill');
  pill.classList.toggle('memory', store.backend === 'memory');
  pill.querySelector('span').textContent = store.backend === 'memory' ? 'Not persisted — export a backup' : store.dirty ? 'Saving locally…' : `Saved locally · ${store.backend}`;
}

function themeIcon() { $('#theme-toggle').innerHTML = icon(currentTheme() === 'dark' ? 'sun' : 'moon'); }

export async function render() {
  const [id, ...rest] = (location.hash.slice(1) || 'overview').split('/');
  const route = ROUTES.find(r => r.id === id) || ROUTES[0];
  const token = ++renderToken;
  preloadRoute(location.hash);
  $('#crumb').textContent = route.label;
  document.title = `${route.label} · Cerebro OS`;
  renderNav();
  closeNav();
  // On a slow first load, do not leave the previous page under the new title.
  const pending = setTimeout(() => {
    if (token === renderToken) main.innerHTML = `<p class="muted" role="status">Loading ${esc(route.label)}…</p>`;
  }, 150);
  try {
    const params = rest.map(decodeURIComponent);
    const mod = await route.load();
    const view = mod.resolve ? await mod.resolve(params) : mod;
    clearTimeout(pending);
    if (token !== renderToken) return;
    await view.render(main, { params, rerender: render });
  } catch (e) {
    clearTimeout(pending);
    console.error(e);
    if (token !== renderToken) return;
    main.innerHTML = `<div class="notice warn">${icon('info', 16)}<div>This view failed to load: ${esc(e.message)}. Try reloading the page.</div></div>`;
  }
  if (!location.hash.includes('/')) window.scrollTo(0, 0);
}

// ---------- mobile navigation ----------
function openNav() { $('#sidebar').classList.add('open'); $('#scrim').hidden = false; $('#open-nav').setAttribute('aria-expanded', 'true'); }
function closeNav() { $('#sidebar').classList.remove('open'); $('#scrim').hidden = true; $('#open-nav')?.setAttribute('aria-expanded', 'false'); }
$('#open-nav').onclick = openNav;
$('#close-nav').onclick = closeNav;
$('#scrim').onclick = closeNav;

// ---------- projects ----------
$('#project-select').onchange = e => { store.switchProject(e.target.value); toast(`Switched to “${store.project.name}”`); render(); };
export function promptNewProject() {
  const d = modal(`<h2>New project</h2><p class="muted">Projects keep searches, screening decisions, protocols and analysis history separate.</p><form id="np-form"><label class="field">Project name<input name="name" required maxlength="80" placeholder="e.g. Tau PET and cognitive decline"></label><div class="actions"><button class="btn primary">Create project</button></div></form>`);
  $('#np-form', d).onsubmit = e => { e.preventDefault(); const name = new FormData(e.target).get('name').trim(); if (!name) return; store.createProject(name); closeModal(); toast(`Project “${name}” created`, 'good'); location.hash = 'overview'; render(); };
  setTimeout(() => $('input', d).focus(), 30);
}
$('#new-project').onclick = promptNewProject;

// ---------- theme ----------
$('#theme-toggle').onclick = () => { applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'); themeIcon(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeIcon);

// ---------- dialog ----------
$('#dialog-close').onclick = closeModal;
$('#dialog').addEventListener('click', e => { if (e.target === e.currentTarget) closeModal(); });

// ---------- command palette ----------
function commands() {
  const nav = ROUTES.map(r => ({ label: `Go to ${r.label}`, hint: r.group, icon: r.icon, run: () => { location.hash = r.id; } }));
  const lab = [['cohort', 'Cohort explorer'], ['stats', 'Hypothesis tests'], ['regression', 'Regression'], ['survival', 'Survival analysis'], ['signal', 'Signal studio'], ['meta', 'Meta-analysis'], ['power', 'Power & sample size']]
    .map(([id, l]) => ({ label: `Open ${l}`, hint: 'Analysis lab', icon: 'flask', run: () => { location.hash = `lab/${id}`; } }));
  const projects = store.state.projects.filter(p => p.id !== store.project.id).map(p => ({ label: `Switch to project: ${p.name}`, hint: 'Project', icon: 'folder', run: () => { store.switchProject(p.id); render(); } }));
  const actions = [
    { label: 'New project…', hint: 'Action', icon: 'plus', run: promptNewProject },
    { label: 'New study protocol', hint: 'Action', icon: 'doc', run: () => { location.hash = 'protocols/new'; } },
    { label: 'Export workspace backup', hint: 'Action', icon: 'download', run: () => import('./views/library.mjs').then(m => m.exportWorkspace()) },
    { label: 'Toggle light / dark theme', hint: 'Action', icon: 'moon', run: () => $('#theme-toggle').click() },
  ];
  return [...nav, ...lab, ...actions, ...projects];
}
let paletteItems = [], paletteIndex = 0;
function drawPalette() {
  const q = $('#palette-input').value.toLowerCase().trim();
  paletteItems = commands().filter(c => !q || q.split(/\s+/).every(w => c.label.toLowerCase().includes(w) || c.hint.toLowerCase().includes(w))).slice(0, 14);
  paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
  $('#palette-list').innerHTML = paletteItems.length ? paletteItems.map((c, i) => `<li role="option" data-i="${i}" aria-selected="${i === paletteIndex}">${icon(c.icon, 16)}<span>${esc(c.label)}</span><small>${esc(c.hint)}</small></li>`).join('') : '<li class="muted">No matching commands</li>';
  $$('#palette-list li[data-i]').forEach(li => { li.onclick = () => runPalette(Number(li.dataset.i)); });
}
function runPalette(i) { const c = paletteItems[i]; if (!c) return; $('#palette').close(); c.run(); }
export function openPalette() { const p = $('#palette'); $('#palette-input').value = ''; paletteIndex = 0; drawPalette(); p.showModal(); $('#palette-input').focus(); }
$('#open-palette').onclick = openPalette;
$('#palette-input').oninput = () => { paletteIndex = 0; drawPalette(); };
$('#palette-input').onkeydown = e => {
  if (e.key === 'ArrowDown') { paletteIndex = (paletteIndex + 1) % Math.max(1, paletteItems.length); drawPalette(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { paletteIndex = (paletteIndex - 1 + paletteItems.length) % Math.max(1, paletteItems.length); drawPalette(); e.preventDefault(); }
  else if (e.key === 'Enter') { runPalette(paletteIndex); e.preventDefault(); }
};
$('#palette').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#palette').open ? $('#palette').close() : openPalette(); }
  if (e.key === 'Escape') closeNav();
});

// ---------- boot ----------
window.addEventListener('hashchange', render);
// The hash is the router, so the skip link must move focus without navigating to "#main".
$('.skip').addEventListener('click', e => { e.preventDefault(); main.focus(); main.scrollIntoView(); });
store.subscribe(() => { renderNav(); renderRecovery(); });
themeIcon();
function renderRecovery() {
  const existing = document.querySelector('#workspace-recovery');
  if (!store.recovery) { existing?.remove(); return; }
  if (existing) return;
  const banner = document.createElement('div');
  banner.id = 'workspace-recovery';
  banner.setAttribute('role', 'alert');
  banner.className = 'notice warn';
  const content = document.createElement('div'), actions = document.createElement('div');
  content.textContent = 'Workspace is not saving. ' + store.recovery.reason +
    ' Original storage is protected. These private archives can include API keys and may be damaged or exceed the 100 MB restore limit. Keep the originals.';
  actions.className = 'actions';
  function archive(id, label, read) {
    const button = document.createElement('button');
    button.id = id; button.className = 'btn'; button.textContent = label;
    button.onclick = () => {
      try {
        const text = read();
        if (typeof text !== 'string') throw Error();
        download('cerebro-'+id+'.json', text);
      } catch { toast('Archive unavailable. Keep this tab open and preserve the original storage.', 'error'); }
    };
    actions.append(button);
  }
  // Lazy serialization keeps recovery controls available even when damaged
  // storage cannot be converted to JSON or an offline view fails to load.
  if (store.recovery.raw !== undefined)
    archive('archive-original','Archive original storage',() => store.exportRecovery());
  archive('archive-tab','Archive current tab',() => store.exportJSON());
  content.append(actions); banner.append(content); main.before(banner);
}
const { migrated } = await store.load();
renderRecovery();
if (migrated) toast('Your AXON v0.1 workspace was imported into Cerebro OS.', 'good');
const { setNcbiKey } = await import('./sources.mjs');
setNcbiKey(store.state.settings.ncbiKey);
// A restore or reset can replace settings without reloading this page.
store.subscribe(() => setNcbiKey(store.state.settings.ncbiKey));
render();

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(new URL('../../sw.js', import.meta.url)).catch(() => { /* offline support optional */ });
}
