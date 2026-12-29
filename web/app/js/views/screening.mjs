import { store } from '../store.mjs';
import { $, $$, esc, icon, pageHead, notice, empty, toast, download } from '../ui.mjs';
import { prismaDiagram } from '../charts.mjs';
import { fetchAbstract } from '../sources.mjs';
import { toCSV } from '../../../lib/csv.mjs';

export const REASONS = ['Wrong population', 'Wrong intervention / exposure', 'Wrong comparator', 'Wrong outcome', 'Wrong study design', 'Not primary research', 'Duplicate', 'Other'];
const entry = (project, key) => Object.hasOwn(project.screening, key) ? project.screening[key] : undefined;
const sources = rec => Array.isArray(rec.sources) ? rec.sources : [];
const stageNames = { abstract:'Title and abstract', 'full-text':'Full text', unresolved:'Check source stage', manual:'Manual', '':'' };
// A paired record can retain evidence of a prior application even if the
// screening row lost its stage. Keep it protected without inferring a vote.
const markedPairs = p => new Set((Array.isArray(p.pairedReview) ? p.pairedReview : [])
  .filter(row => row && ['stage','firstReason','secondReason'].some(k => Object.hasOwn(row,k))).map(row => row.key));
const stageOf = (d, paired) => {
  if (d?.stage === 'abstract' || d?.stage === 'full-text') return d.stage;
  if (paired || (d && (Object.hasOwn(d,'stage') || Object.hasOwn(d,'prior')))) return 'unresolved';
  return d ? 'manual' : '';
};
const uniquePaper = (p, record, key) => typeof key === 'string' && key.trim() && key !== '__proto__' &&
  record.key === key && p.papers.includes(record) && p.papers.filter(r => r.key === key).length === 1;

// One session per mounted queue. An ID alone cannot distinguish two projects,
// or a backup restored over the original project with the very same ID.
export function createScreeningSession(workspace, mounted, readAbstract = fetchAbstract) {
  const project = workspace.project, ledger = project.screening, history = [], abstracts = new WeakMap();
  const live = () => mounted() && workspace.project === project && project.screening === ledger;
  function bind(record) {
    const { key } = record, before = entry(project, key), previous = JSON.stringify(before);
    const citation = JSON.stringify(record);
    const samePaper = () => live() && uniquePaper(project, record, key) && JSON.stringify(record) === citation;
    const stage = stageOf(before, markedPairs(project).has(key));
    const locked = !samePaper() ? 'Check for a missing or duplicate citation key before screening.' :
      stage && stage !== 'manual' ? 'A recorded review stage is protected here. Check the original review before making corrections.' : '';
    const same = expected => samePaper() && !markedPairs(project).has(key) &&
      entry(project, key) === expected && JSON.stringify(before) === previous;
    return {
      locked, stage,
      decide(decision, reason) {
        if (locked || !same(before) || !['include','exclude','maybe'].includes(decision) ||
            (decision === 'exclude' && !REASONS.includes(reason))) return false;
        const next = { decision, reason: decision === 'exclude' ? reason : null, at: new Date().toISOString() };
        const written = JSON.stringify(next);
        history.push({ key, before, unchanged: () => same(next) && JSON.stringify(next) === written });
        workspace.update(p => { p.screening[key] = next; });
        return true;
      },
      async showAbstract(target) {
        if (!target.isConnected || !live()) return;
        if (!samePaper()) { target.textContent = 'Check the citation before looking up its abstract.'; return; }
        // Keep lookups local to the queue. A late response must never replace
        // another title's abstract or silently edit a saved citation.
        let value;
        try {
          const cache = abstracts.get(record);
          value = cache?.citation === citation ? cache.value : await readAbstract(record);
        } catch {
          if (target.isConnected && samePaper()) target.textContent = 'Abstract unavailable offline. Open the source record.';
          return;
        }
        if (!target.isConnected || !samePaper()) return;
        if (value) abstracts.set(record, { citation, value });
        target.textContent = value || 'No abstract available from the source — screen on title or open the record.';
      }
    };
  }
  return {
    bind, live, project,
    get hasUndo() { return history.length > 0; },
    undo() {
      const last = history.at(-1);
      if (!last || !last.unchanged()) { history.length = 0; return false; }
      history.pop();
      workspace.update(p => {
        if (last.before === undefined) delete p.screening[last.key];
        else p.screening[last.key] = last.before;
      });
      return true;
    }
  };
}

export function decisionCsv(p) {
  const marked = markedPairs(p);
  return toCSV(['key','title','year','doi','pmid','decision','reason','decidedAt','url',
    'stage','priorDecision','priorReason','priorDecidedAt'], p.papers.map(r => {
    const d = entry(p, r.key);
    return [r.key, r.title, r.year, r.doi, r.pmid, d?.decision || 'unscreened', d?.reason, d?.at,
      r.url, stageOf(d, marked.has(r.key)), d?.prior?.decision, d?.prior?.reason, d?.prior?.at];
  }));
}

export function prismaCounts(p) {
  const marked = markedPairs(p), decisions = [], title = [], full = [];
  let unresolved = 0;
  for (const r of p.papers) {
    const d = entry(p, r.key), stage = stageOf(d, marked.has(r.key));
    if (d) decisions.push(d);
    if (stage === 'unresolved') unresolved++;
    else if (stage === 'full-text') {
      full.push(d);
      if (d.prior) title.push(d.prior);
    } else if (d) title.push(d);
  }
  const tally = entries => Object.fromEntries(['include','exclude','maybe'].map(value =>
    [value, entries.filter(d => d.decision === value).length]));
  const stages = { titleAbstract: tally(title), fullText: tally(full), missingPrior: full.filter(d => !d.prior).length, unresolved };
  const bySource = {};
  let identified = 0, duplicates = 0;
  for (const s of Object.values(p.identified || {})) { for (const [k, v] of Object.entries(s.totals || {})) { bySource[k] = (bySource[k] || 0) + v; identified += v; } duplicates += s.duplicates || 0; }
  const saved = p.papers.length;
  if (!identified) { identified = saved; }
  const excludeReasons = {};
  decisions.filter(d => d.decision === 'exclude').forEach(d => { excludeReasons[d.reason || 'No reason recorded'] = (excludeReasons[d.reason || 'No reason recorded'] || 0) + 1; });
  return { stages, identified, bySource, duplicates, notSaved: Math.max(0, identified - duplicates - saved), saved, screened: decisions.filter(d => d.decision !== 'maybe').length, excluded: decisions.filter(d => d.decision === 'exclude').length, excludeReasons, included: decisions.filter(d => d.decision === 'include').length, maybe: decisions.filter(d => d.decision === 'maybe').length, unscreened: saved - decisions.length };
}

function queue(p, filter) {
  return p.papers.filter(r => filter === 'all' || (filter === 'unscreened' ?
    !entry(p, r.key) : entry(p, r.key)?.decision === filter));
}

function drawQueue(ui) {
  const {session, box} = ui;
  if (!session.live()) return;
  const p = session.project, list = queue(p, ui.filter);
  const c = prismaCounts(p), total = p.papers.length || 1;
  $('#progress').innerHTML = `<i class="inc" style="width:${c.included / total * 100}%"></i><i class="exc" style="width:${c.excluded / total * 100}%"></i><i class="may" style="width:${c.maybe / total * 100}%"></i>`;
  $('#progress-label').textContent = `${c.included + c.excluded + c.maybe} of ${p.papers.length} screened · ${c.included} included · ${c.excluded} excluded · ${c.maybe} maybe`;
  if (ui.index >= list.length) ui.index = Math.max(0, list.length - 1);
  const rec = list[ui.index];
  const undo = '<button class="btn small ghost" id="undo"'+(session.hasUndo ? '' : ' disabled')+'>Undo <kbd>U</kbd></button>';
  function wireUndo() {
    $('#undo', box).onclick = () => {
      if (!session.live()) return;
      toast(session.undo() ? 'Last decision undone.' : 'Records changed. Previous decisions were left intact.');
      drawQueue(ui);
    };
  }
  if (!rec) {
    box.innerHTML = empty(ui.filter === 'unscreened' ? 'Screening complete for this queue.' : 'No records in this view.',
      ui.filter === 'unscreened' ? 'Review “Maybe” records or open the PRISMA diagram.' : 'Change the filter above.') + undo;
    wireUndo();
    return;
  }
  const cur = entry(p, rec.key), card = session.bind(rec);
  box.innerHTML = `<article class="card screen-card">
    <div class="inline"><span class="tag">${ui.index + 1} / ${list.length}</span>${sources(rec).map(s => `<span class="tag accent">${esc(s)}</span>`).join('')}${rec.type === 'trial' ? '<span class="tag cyan">Clinical trial</span>' : ''}<span class="tag">${esc(rec.year || '')}</span>${cur ? `<span class="tag ${cur.decision === 'include' ? 'good' : cur.decision === 'exclude' ? 'bad' : 'warn'}">Current: ${esc(cur.decision)}${cur.reason ? ' · ' + esc(cur.reason) : ''}</span>` : ''}</div>
    <h2>${esc(rec.title)}</h2>
    <div class="muted small">${esc(rec.authors || '')}${rec.journal ? ` · <em>${esc(rec.journal)}</em>` : ''} · <a href="${esc(rec.url)}" target="_blank" rel="noopener noreferrer">Open source record ${icon('external', 12)}</a></div>
    <div class="abstract" id="abs">${rec.abstract ? esc(rec.abstract) : '<span class="muted">Loading abstract…</span>'}</div>
    ${card.locked ? `<p id="screening-stage" class="method-note"><strong>${stageNames[card.stage]}</strong>
      ${cur?.prior ? ' · Prior decision '+esc(cur.prior.decision)+'. ' : ''}${esc(card.locked)}</p>` : `<div class="decisions">
      <button class="btn include" data-d="include">${icon('check', 15)} Include <kbd>I</kbd></button>
      <button class="btn maybe" data-d="maybe">Maybe <kbd>M</kbd></button>
      <select id="reason" aria-label="Exclusion reason" style="width:auto">${REASONS.map(r => `<option ${cur?.reason === r ? 'selected' : ''}>${r}</option>`).join('')}</select>
      <button class="btn exclude" data-d="exclude">${icon('x', 15)} Exclude <kbd>E</kbd></button>
    </div>`}
    <div class="inline small muted"><button class="btn small ghost" id="prev">← Previous <kbd>K</kbd></button><button class="btn small ghost" id="next">Next <kbd>J</kbd> →</button>${undo}${card.locked ? '' : '<span>Number keys 1–8 choose an exclusion reason.</span>'}</div>
  </article>`;
  const article = $('.screen-card', box);
  if (!rec.abstract) void card.showAbstract($('#abs', article));
  $$('[data-d]', article).forEach(b => b.onclick = () => {
    if (!article.isConnected || !session.live()) return;
    if (!card.decide(b.dataset.d, $('#reason', article).value)) toast('This record changed. Check the current decision.');
    else if (ui.filter === 'all') ui.index++;
    drawQueue(ui);
  });
  $('#prev', article).onclick = () => { ui.index = Math.max(0, ui.index - 1); drawQueue(ui); };
  $('#next', article).onclick = () => { ui.index = Math.min(list.length - 1, ui.index + 1); drawQueue(ui); };
  wireUndo();
}

function drawTable(ui) {
  const p = ui.session.project, list = queue(p, ui.filter), box = ui.box, marked = markedPairs(p);
  box.innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>Record</th><th>Year</th><th>Source</th><th>Stage</th><th>Decision</th><th>Reason</th></tr></thead><tbody>${list.map(r => { const d = entry(p, r.key); return `<tr><td class="wrap"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a></td><td>${esc(r.year || '')}</td><td>${esc(sources(r).join(', '))}</td><td>${stageNames[stageOf(d, marked.has(r.key))]}</td><td>${d ? `<span class="tag ${d.decision === 'include' ? 'good' : d.decision === 'exclude' ? 'bad' : 'warn'}">${esc(d.decision)}</span>` : '<span class="tag">unscreened</span>'}</td><td>${esc(d?.reason || '')}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No records in this view.');
}

function drawPrisma(ui) {
  const {session, box} = ui, c = prismaCounts(session.project);
  box.innerHTML = `<div class="card">${prismaDiagram(c)}<p class="method-note">The diagram uses the latest decision per citation. The JSON also separates title/abstract and full-text decisions. “Records identified” sums hit counts reported by each source for every search in this project; overlapping searches can double count. “Not saved to project” covers records you did not retrieve for screening. Full-text assessment and reports-sought stages should be added when you export for publication.</p><div class="actions"><button class="btn" id="prisma-svg">${icon('download', 14)} Download SVG</button><button class="btn" id="prisma-json">${icon('download', 14)} Counts (JSON)</button></div></div>`;
  $('#prisma-svg').onclick = () => { if (!session.live()) return; const svg = $('svg', box).cloneNode(true); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.insertAdjacentHTML('afterbegin', `<style>${[...document.styleSheets].flatMap(s => { try { return [...s.cssRules].map(r => r.cssText).filter(t => t.startsWith('.chart')); } catch { return []; } }).join('\n').replace(/var\(--[\w-]+\)/g, m => getComputedStyle(document.documentElement).getPropertyValue(m.slice(4, -1)).trim())}</style>`); download('prisma-2020-flow.svg', svg.outerHTML, 'image/svg+xml'); };
  $('#prisma-json').onclick = () => session.live() && download('prisma-counts.json', JSON.stringify({ generatedAt: new Date().toISOString(), project: session.project.name, ...c }, null, 2));
}

function draw(ui) {
  if (!ui.session.live()) return;
  $$('[data-mode]').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === ui.mode));
  $('#filter-row').hidden = ui.mode === 'prisma';
  ({ queue: drawQueue, table: drawTable, prisma: drawPrisma })[ui.mode](ui);
}

let disconnect;
export function render(main) {
  disconnect?.();
  const p = store.project;
  main.innerHTML = pageHead('Systematic review', 'Screen with confidence.', 'Title/abstract screening with recorded reasons, keyboard shortcuts and a live PRISMA 2020 flow diagram.', `<a class="btn" href="#paired-review/assignments">Independent assignments</a> <button class="btn" id="export-decisions">${icon('download', 15)} Export decisions</button>`)
    + (p.papers.length ? '' : notice('No records saved in this project yet. Run a search in <a href="#evidence">Evidence search</a> and save records to screen them here.'))
    + `<div class="tabs" role="tablist">${[['queue', 'Screening queue'], ['table', 'All decisions'], ['prisma', 'PRISMA 2020 diagram']].map(([k, l]) => `<button class="tab" role="tab" data-mode="${k}">${l}</button>`).join('')}</div>
      <div id="filter-row" class="filters"><label>Show <select id="filter">${[['unscreened', 'Unscreened'], ['maybe', 'Maybe'], ['include', 'Included'], ['exclude', 'Excluded'], ['all', 'All records']].map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label><span class="muted small" id="progress-label"></span></div>
      <div class="progress" id="progress" style="margin-bottom:16px"></div>
      <div id="screen-body"></div>`;
  const box = $('#screen-body', main);
  let active = true;
  const session = createScreeningSession(store, () => active && box.isConnected && location.hash.split('/')[0] === '#screening');
  const ui = { box, session, mode: 'queue', index: 0, filter: 'unscreened' };
  $$('[data-mode]').forEach(b => b.onclick = () => { ui.mode = b.dataset.mode; draw(ui); });
  $('#filter').onchange = e => { ui.filter = e.target.value; ui.index = 0; draw(ui); };
  $('#export-decisions').onclick = () => {
    if (session.live()) download('screening-decisions.csv', decisionCsv(p), 'text/csv');
  };
  const keyHandler = e => {
    if (!session.live()) { leave(); return; }
    if (ui.mode !== 'queue' || e.target.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (e.repeat && ['i','m','e','u'].includes(k)) return;
    if (/^[1-8]$/.test(k)) { const sel = $('#reason'); if (sel) sel.selectedIndex = Number(k) - 1; return; }
    const map = { i: 'include', e: 'exclude', m: 'maybe' };
    if (map[k]) { $(`[data-d="${map[k]}"]`)?.click(); e.preventDefault(); }
    else if (k === 'j' || k === 'arrowright') $('#next')?.click();
    else if (k === 'k' || k === 'arrowleft') $('#prev')?.click();
    else if (k === 'u') $('#undo')?.click();
  };
  function leave() {
    active = false;
    document.removeEventListener('keydown', keyHandler);
    window.removeEventListener('hashchange', leave);
    if (disconnect === leave) disconnect = undefined;
  }
  disconnect = leave;
  window.addEventListener('hashchange', leave);
  document.addEventListener('keydown', keyHandler);
  draw(ui);
}
