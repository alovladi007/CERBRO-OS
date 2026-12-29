import { store } from '../store.mjs';
import { $, esc, pageHead, notice, empty, toast, table, confirmDialog, icon } from '../ui.mjs';
import { SOURCES, searchEuropePMC, searchPubMed, searchTrials } from '../sources.mjs';
import {
  MAX_MONITORS, MAX_NOTICES, SEARCH_PAGE_LIMIT, SEARCH_PAGE_SIZE, MonitorError,
  acknowledgeMonitoring, clearMonitoring, readMonitoring, refreshMonitoring,
  searchSpec, sourceRecordURL, unreadNotices,
} from '../../../lib/search-monitor.mjs';

const clients = {europepmc:searchEuropePMC,pubmed:searchPubMed,ctgov:searchTrials};
const date = value => new Date(value).toLocaleString();
const descriptions = {
  complete: 'Complete response',
  window: 'Page limit reached',
  empty: 'Empty response, unconfirmed',
  unavailable: 'Source unavailable',
  'missing-page': 'Later page unavailable',
  'unstable-total': 'Total changed between pages',
  incomplete: 'Missing rows or pagination gap',
  duplicates: 'Repeated identifiers',
  invalid: 'Invalid source response',
};
const kinds = {new:'New in complete results',entered:'New to the observed window',changed:'Metadata changed',
  withdrawn:'Trial marked withdrawn',absent:'No longer returned'};
const usable = source => ['complete','window'].includes(source.status);

function summary(watch) {
  if (!watch) return empty('No local comparison yet.', 'The first successful check creates a reference for each source.');
  const warnings = watch.sources.filter(s => !usable(s));
  const capped = watch.sources.filter(s => s.status === 'window');
  const rows = watch.sources.map(s => {
    const previous = s.window || s.complete;
    return [SOURCES[s.source].label,descriptions[s.status],s.pages,
      s.total === null ? '—' : s.seen + ' / ' + s.total.toLocaleString(),
      previous ? esc(date(previous.at)) : 'None',s.complete ? esc(date(s.complete.at)) : 'None'];
  });
  return '<p class="small muted">Last check ' + esc(date(watch.at)) + '. Counts are source records before merging.</p>' +
    table(['Source','Response','Pages received','Unique rows / total','Latest reference','Last complete'],rows,{numeric:[2,3]})
      .replace('<div class="table-wrap">','<div class="table-wrap" tabindex="0" role="region" aria-label="Source coverage">') +
    (warnings.length ? notice('No comparison for ' + warnings.map(s => SOURCES[s.source].label).join(', ') +
      '. Any earlier reference is retained. Retry later or inspect the source directly.','warn') : '') +
    (capped.length ? notice('The page limit was reached. A record can enter this window because its rank changed. No absence is inferred from a limited window.','warn') : '');
}

function item(n, project) {
  const link = sourceRecordURL(n.source,n.key);
  const paper = project.papers.some(p => p.key === n.key);
  const status = n.status && n.status !== n.previousStatus && n.previousStatus ?
    esc(n.previousStatus.replaceAll('_',' ')) + ' → ' + esc(n.status.replaceAll('_',' ')) : esc(n.status.replaceAll('_',' '));
  return '<article class="record" data-monitor-kind="' + n.kind + '">' +
    '<div class="row"><span class="tag ' + (n.kind === 'withdrawn' || n.kind === 'absent' ? 'warn' : 'accent') + '">' +
    kinds[n.kind] + '</span>' + (n.unread ? '<span class="tag good">Unread</span>' : '') +
    '<span class="tag">' + SOURCES[n.source].label + '</span>' +
    (paper ? '<a class="tag" href="#library">In library</a>' : '') + '</div>' +
    '<h3 style="overflow-wrap:anywhere"><a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">' +
    esc(n.title || n.key) + ' ' + icon('external',12) + '</a></h3>' +
    '<p class="small muted" style="overflow-wrap:anywhere">' + esc(n.key) + (n.year ? ' · ' + esc(n.year) : '') +
    ' · ' + esc(date(n.at)) + (status ? ' · ' + status : '') + '</p>' +
    (n.kind === 'absent' ? '<p class="small">Previously in this source’s complete response. Check the source for its current status.</p>' : '') +
    '</article>';
}

function currentSearches(project) {
  const list = [];
  const counts = new Map();
  for (const search of project.searches) counts.set(search?.id,(counts.get(search?.id) ?? 0)+1);
  for (const search of project.searches) {
    if (counts.get(search?.id) !== 1) continue;
    try { list.push(searchSpec(search)); } catch { /* Untrusted imported searches cannot trigger a request. */ }
  }
  return list;
}

export function renderSearchMonitor(main) {
  const project = store.project;
  main.innerHTML = pageHead('Library / Evidence', 'Saved search monitor',
    'Review what changed in the sources behind a saved search. Checks start only when you choose Refresh.',
    '<a class="btn" href="#evidence">Evidence search</a> <a class="btn" href="#library">Library</a>') +
    '<div id="monitor-review" class="stack" style="grid-template-columns:minmax(0,1fr)">' +
    '<section class="card"><h2>Choose a saved search</h2><div id="monitor-empty"></div>' +
    '<div id="monitor-controls"><label class="field" style="grid-template-columns:minmax(0,1fr)">Saved search' +
    '<select id="monitor-search"></select></label><p id="monitor-query" style="overflow-wrap:anywhere"></p>' +
    '<p id="monitor-definition" class="small muted"></p><p>Refresh sends the saved query and filters to the listed sources. Keep private information out of searches. ' +
    'No automatic checks, email or device notifications.</p>' +
    '<div class="actions"><button id="monitor-refresh" class="btn primary">Refresh</button>' +
    '<button id="monitor-cancel" class="btn" disabled>Stop refresh</button>' +
    '<button id="monitor-clear" class="btn danger" disabled>Clear comparison</button></div></div>' +
    '<p role="status" id="monitor-status"></p><div id="monitor-cleanup"></div>' +
    '<details><summary>Comparison limits and privacy</summary><p>This browser keeps up to ' + MAX_MONITORS +
    ' comparisons per project and ' + MAX_NOTICES + ' recent notices per search. A full workspace backup includes this local history. ' +
    'Manual project sync excludes it. Saved queries themselves follow the project’s usual sync settings.</p>' +
    '<p>Each check asks for up to ' + SEARCH_PAGE_LIMIT + ' pages of ' + SEARCH_PAGE_SIZE + ' rows per selected source. ' +
    'The first usable response for each source sets its reference. Changes are compared by source identifier, so one publication can appear in several sources. ' +
    'Only two complete responses can support a no-longer-returned notice. Empty, failed or inconsistent pages cannot.</p>' +
    '<p>Only a registry status change to WITHDRAWN is labeled as a trial withdrawal. A missing record does not establish retraction or withdrawal. ' +
    'This view never changes your library, screening decisions or PRISMA counts.</p></details></section>' +
    '<section class="card" id="monitor-sources"><h2>Source coverage</h2><div id="monitor-coverage"></div></section>' +
    '<section class="card" id="monitor-inbox"><h2>Local notifications</h2>' +
    '<div class="actions"><label class="field">Show notices<select id="monitor-filter">' +
    '<option value="all">All recent</option><option value="unread">Unread only</option></select></label>' +
    '<button class="btn" id="monitor-ack" disabled>Mark all read</button></div>' +
    '<p id="monitor-count"></p><div id="monitor-notifications"></div>' +
    '<div class="actions" id="monitor-more-box"><button class="btn" id="monitor-more">Show more</button></div></section></div>';
  const root = $('#monitor-review',main), get = name => $('#monitor-'+name,root);
  const select = get('search'), refresh = get('refresh'), cancel = get('cancel'), status = get('status');
  const choices = currentSearches(project);
  let token = 0, pending = false, visible = 20;
  const active = () => root.isConnected && store.project === project && location.hash === '#library/monitor';
  const selected = () => choices.find(item => item.id === select.value);
  // One validation per redraw. The comparison operations check the live history again before every write.
  let displayed;
  const watch = () => displayed.watches.find(w => w.id === select.value);
  const show = (id,enabled) => { get(id).hidden = !enabled; };

  function busy(value, stopping = false) {
    pending = value;
    select.disabled = refresh.disabled = value;
    cancel.disabled = !stopping;
    get('clear').disabled = value || !watch();
    get('ack').disabled = value || !unreadNotices(watch());
    const cleanup = get('cleanup').querySelector('button');
    if (cleanup) cleanup.disabled = value;
  }

  function inbox() {
    const w = watch(), unread = unreadNotices(w);
    const notices = (w?.notices ?? []).filter(n => get('filter').value === 'all' || n.unread);
    get('count').textContent = unread + ' unread · ' + notices.length + ' matching recent notices.' +
      (w?.olderUnread ? ' ' + w.olderUnread + ' older unread details exceeded the local history limit.' : '');
    get('notifications').innerHTML = notices.length ? notices.slice(0,visible).map(n => item(n,project)).join('') :
      empty('No matching notifications.', 'Changes appear here after a comparison.');
    get('more-box').style.display = notices.length > visible ? '' : 'none';
    get('ack').disabled = pending || !unread;
  }

  function draw(message = '') {
    const spec = selected();
    const state = readMonitoring(project);
    displayed = state;
    const count = state.watches.reduce((sum,w) => sum+unreadNotices(w),0);
    const selectedId = spec?.id;
    select.innerHTML = choices.map((s,i) => {
      const n = unreadNotices(state.watches.find(w => w.id === s.id));
      return '<option value="' + esc(s.id) + '">' + (i+1) + '. ' + esc(s.query.slice(0,110)) +
        (n ? ' · ' + n + ' unread' : '') + '</option>';
    }).join('');
    if (selectedId) select.value = selectedId;
    const current = selected();
    show('controls',!!current);
    show('sources',!!current);
    show('inbox',!!current);
    get('empty').innerHTML = current ? '' :
      empty('No supported searches saved.', '<a href="#evidence">Run a search in Evidence to start monitoring.</a>');
    if (current) {
      const {since,openOnly,sort} = current.opts;
      get('query').textContent = current.query;
      get('definition').textContent = current.sources.map(key => SOURCES[key].label).join(', ') +
        ' · ' + (since ? 'Since '+since : 'Any year') + ' · ' + (sort === 'date' ? 'Newest first' : 'Relevance') +
        (openOnly ? ' · Free full text for literature sources' : '');
      get('coverage').innerHTML = summary(watch());
      inbox();
    }
    status.textContent = message || (current ? count + ' unread across this project. Choose Refresh to check this search.' : '');
    const available = new Set(choices.map(s => s.id));
    const orphaned = state.watches.filter(w => !available.has(w.id));
    get('cleanup').innerHTML = (choices.length < project.searches.length ?
      notice('Some saved searches use unsupported settings or duplicate identifiers. Review them in Evidence.','warn') : '') +
      (orphaned.length ? '<p>' + orphaned.length + ' comparison histories have no matching supported search.</p>' +
        '<button class="btn" id="monitor-orphans">Remove unmatched histories</button>' : '');
    if (orphaned.length) get('orphans').onclick = async () => {
      if (pending || !await confirmDialog('Delete unmatched local comparison histories?',{confirmLabel:'Remove',danger:true})) return;
      if (active() && !pending && project.searchMonitoring === state) {
        await persist({...state,watches:state.watches.filter(w => available.has(w.id))},'Unmatched histories removed.');
      }
    };
    busy(false);
  }

  async function persist(next,message) {
    if (!active()) return;
    busy(true);
    const saved = await store.update(p => { p.searchMonitoring = next; });
    if (!active()) return;
    visible = 20;
    draw(message + (saved ? '' : ' In memory only. Back up this workspace before closing.'));
  }

  select.onchange = () => { visible = 20; get('filter').value = 'all'; draw(); };
  get('filter').onchange = () => { visible = 20; inbox(); };
  get('more').onclick = () => { visible += 20; inbox(); };
  get('ack').onclick = () => persist(acknowledgeMonitoring(project,select.value),'Notifications marked as read.');
  get('clear').onclick = async () => {
    const id = select.value, before = project.searchMonitoring;
    if (!await confirmDialog('Remove this local reference and all its notices? The saved search and library stay intact.',
      {confirmLabel:'Clear comparison',danger:true})) return;
    if (active() && !pending && before === project.searchMonitoring) {
      await persist(clearMonitoring(project,id),'Comparison cleared. The next successful check starts a new reference.');
    }
  };
  cancel.onclick = () => {
    token++;
    busy(false);
    status.textContent = 'Results discarded. A request already in progress may finish.';
  };
  refresh.onclick = async () => {
    if (pending || !active() || !selected()) return;
    const currentToken = ++token, id = select.value;
    const live = currentSearches(project).find(s => s.id === id);
    if (JSON.stringify(live) !== JSON.stringify(selected())) {
      status.textContent = 'The saved search changed. Reopen this page to review the new settings.';
      return;
    }
    const current = () => active() && currentToken === token && select.value === id;
    busy(true,true);
    status.textContent = 'Preparing the saved search…';
    try {
      const result = await refreshMonitoring(project,id,clients,{active:current,progress:(source,page) => {
        status.textContent = 'Checking ' + SOURCES[source].label + ' · page ' + page + ' of up to ' + SEARCH_PAGE_LIMIT;
      }});
      if (!current()) return;
      const ok = result.watch.sources.filter(usable).length;
      const message = ok + ' of ' + result.watch.sources.length + ' sources supplied usable results. ' +
        result.added + ' new notifications. ' + unreadNotices(result.watch) + ' unread for this search.';
      await persist(result.state,message);
      if (current() && result.added) toast(result.added + ' saved search updates. Review local notifications.');
    } catch (error) {
      if (!current()) return;
      busy(false);
      status.textContent = error instanceof MonitorError ? error.message : 'Refresh failed. Review the saved search and retry.';
    }
  };
  try { draw(); }
  catch {
    root.innerHTML = '<section class="card">' + notice('The stored comparison history could not be read. It has been left intact.','warn') +
      '<button class="btn danger" id="monitor-reset">Clear unreadable history</button></section>';
    get('reset').onclick = async () => {
      if (!await confirmDialog('Remove all local monitor data from this project? This cannot be undone.',
        {confirmLabel:'Clear monitor data',danger:true}) || !active()) return;
      const saved = await store.update(p => { delete p.searchMonitoring; });
      if (active()) {
        renderSearchMonitor(main);
        if (!saved) toast('Change held in memory only. Back up this workspace.','error');
      }
    };
  }
}
