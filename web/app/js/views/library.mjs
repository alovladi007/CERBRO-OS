import { store, readableRun } from '../store.mjs';
import { $, $$, esc, icon, pageHead, notice, empty, toast, download, confirmDialog, modal } from '../ui.mjs';
import { recordHTML, wireRecords, exportDialog } from './evidence.mjs';

let exporting = false;
export async function exportWorkspace() {
  if (exporting) return;
  exporting = true;
  const {state,recovery} = store, date = new Date().toISOString().slice(0, 10);
  const unchanged = () => state === store.state && recovery === store.recovery;
  try {
    // Compact first. Size and history checks apply to exactly the bytes offered
    // for download, including every project, all settings and the export time.
    const file = new Blob([store.exportJSON()], {type:'application/json'});
    let kind = 'unverified';
    if (!recovery) {
      try {
        const {classifyWorkspaceExport} = await import('../workspace-preflight.mjs');
        kind = await classifyWorkspaceExport(file);
      } catch { /* An offline check may be unavailable. Preserve the archival path. */ }
    }
    if (!unchanged()) return toast('Workspace changed. Start the export again.', 'error');
    if (kind !== 'backup') {
      const issue = recovery ? 'Recovery mode. This captures only the current tab, which may be empty. Archive the original storage separately if available.'
        : kind === 'oversize'
        ? 'The complete compact file is '+file.size.toLocaleString()+' bytes. Restore accepts up to 100 MB.'
        : 'This file did not pass all restore checks or the checks were unavailable.';
      const ok = await confirmDialog(issue + ' Save a private archive only? It includes every project in this tab, settings and any saved API key. Do not rely on this archive for restoration or erase the original workspace.',
        {confirmLabel:'Save archive only'});
      if (!ok || !unchanged()) return;
      download('cerebro-archive-only-'+date+'.json', file);
      toast('Archive download requested. Keep the original workspace.');
      return;
    }
    download('cerebro-workspace-'+date+'.json', file);
    toast('Backup checks passed. Verify the download and keep the file private.', 'good');
  } catch {
    toast('The complete file could not be prepared. Keep this tab open and preserve the original storage.', 'error');
  } finally { exporting = false; }
}

async function restore(e) {
  const input=e.target, file=input.files[0], status=$('#restore-status');
  input.value='';
  if (!file || input.disabled) return;
  const choose=$('#restore-choose');
  input.disabled=choose.disabled=true;
  status.textContent='Checking the backup and its local histories in this browser…';
  try {
    const {preflightWorkspaceBackup}=await import('../workspace-preflight.mjs');
    if (!input.isConnected) return;
    const preview=await preflightWorkspaceBackup(file,store);
    if (!input.isConnected) return;
    status.textContent='Backup checks passed. No changes made yet.';
    const ok=await confirmDialog(`Replace this browser’s workspace with the backup (${preview.projects} project(s), ${preview.records} records)? Export the current workspace first if you need it. These checks cannot establish authorship or recover missing histories.`, {confirmLabel:'Restore backup',danger:true});
    if (!input.isConnected) return;
    if (!ok) {status.textContent='Restore cancelled. The current workspace is unchanged.';return;}
    status.textContent='Saving the restored workspace…';
    if (!await preview.apply()) {
      status.textContent='Backup could not be saved. Original storage was not replaced. Export this tab before closing.';
      toast(status.textContent,'error');
      return;
    }
    toast('Workspace restored.', 'good');
    if (input.isConnected) location.hash='overview';
  } catch (x) {
    if (input.isConnected) {
      status.textContent=x.message || 'Unable to read this backup.';
      toast(status.textContent,'error');
    }
  } finally {input.disabled=choose.disabled=false;}
}

function runRow(r, i) {
  if (!readableRun(r)) return '<tr><td colspan="5">Record '+(i+1)+' needs recovery. Export the complete workspace for inspection.</td></tr>';
  const hash = r.inputSha256 || '';
  return `<tr><td><strong>${esc(r.tool)}</strong></td><td>${new Date(r.at).toLocaleString()}</td>
    <td class="mono">${esc(r.methodVersion || 'Unspecified')}</td><td class="mono" title="${esc(hash)}">${hash ? esc(hash.slice(0,16))+'…' : 'Unavailable'}</td>
    <td><button class="btn small" data-view="${i}">View</button> <button class="btn small" data-dl="${i}" aria-label="Download run ${i+1}">${icon('download',13)}</button></td></tr>`;
}

function runsSection() {
  const runs = store.project.runs;
  return `<div class="section-head" id="runs"><h2>Analysis provenance</h2><span class="muted small">${runs.length} runs · method version, timestamp and SHA-256 of inputs</span></div>
    <div class="card">${runs.length ? `<div class="table-wrap"><table><thead><tr><th>Tool</th><th>When</th><th>Method</th><th>Input fingerprint</th><th></th></tr></thead><tbody>${runs.slice(0,200).map(runRow).join('')}</tbody></table></div>
      <div class="actions"><button class="btn small" id="dl-runs">${icon('download', 14)} Export all runs</button><button class="btn small danger" id="clear-runs">Clear history</button></div>` : '<p class="muted">No runs yet. Supported analyses are recorded here.</p>'}</div>`;
}

export async function resolve([name]=[]) {
  if (name==='exchange') return {render:(await import('./reference-exchange.mjs')).renderReferenceExchange};
  if (name==='monitor') return {render:(await import('./search-monitor.mjs')).renderSearchMonitor};
  if (name==='notebook') return {render:(await import('./research-notebook.mjs')).renderResearchNotebook};
  return name==='bundle' ? {render:(await import('./project-bundle.mjs')).renderProjectBundle} : {render};
}

export function render(main, { params }) {
  const p = store.project;
  main.innerHTML = pageHead('Library', 'Keep the evidence in view.', 'Saved records, analysis provenance and portable backups for this project.', `<a class="btn primary" href="#library/bundle">Review bundle</a> <button class="btn" id="exp">${icon('download', 15)} Export workspace</button><button class="btn" type="button" id="restore-choose" aria-describedby="restore-status">${icon('upload', 15)} Restore backup</button><input type="file" id="restore" accept="application/json,.json" aria-describedby="restore-status" hidden>`)
    + '<div id="restore-status" class="small" role="status"></div>'
    + '<p class="muted small">Workspace files include every project, local notes, settings and any saved API key. Keep them private. Restore accepts files up to 100 MB.</p>'
    + '<nav class="actions" aria-label="Project tools" style="margin-bottom:16px">'+
      '<a class="btn" href="#library/exchange">Import or export citations</a>'+
      '<a class="btn" href="#library/monitor">Check saved searches</a>'+
      '<a class="btn" href="#library/notebook">Research notebook</a>'+
      '<a class="btn" href="#protocols">Protocol versions</a>'+
      '<a class="btn" href="#library/runs">Run history</a></nav>'
    + notice(store.recovery ? 'This session is not saving. Export the current tab before closing.' : `Saved in this browser (${esc(store.backend)}). Export a backup to move between devices — the file also restores AXON v0.1 exports.`,store.recovery ? 'warn' : '')
    + `<div class="section-head"><h2>Saved records <span class="muted">(${p.papers.length})</span></h2><div class="inline"><input id="lib-q" placeholder="Filter saved records…" aria-label="Filter saved records" style="width:220px"><button class="btn small" id="exp-refs">${icon('download', 14)} Export references</button></div></div>
      <section class="card" id="lib-list"></section>` + runsSection();
  const draw = () => {
    const q = ($('#lib-q').value || '').toLowerCase(), list = p.papers.filter(r => !q || JSON.stringify([r.title, r.authors, r.journal, r.doi]).toLowerCase().includes(q));
    $('#lib-list').innerHTML = list.length ? list.map((r, i) => recordHTML(r, i, { saved: true, showSave: false })).join('') : empty(p.papers.length ? 'No records match.' : 'Your reading collection is ready to grow.', p.papers.length ? '' : '<a href="#evidence">Find publications and trials in Evidence search →</a>');
    wireRecords($('#lib-list'), list);
    $$('[data-remove]').forEach(b => b.onclick = () => { store.update(pr => { pr.papers = pr.papers.filter(x => x.key !== b.dataset.remove); delete pr.screening[b.dataset.remove]; }); draw(); toast('Record removed.'); });
  };
  $('#lib-q').oninput = draw;
  draw();
  $('#exp').onclick = exportWorkspace;
  $('#restore-choose').onclick = () => $('#restore').click();
  $('#restore').onchange = restore;
  $('#exp-refs').onclick = () => p.papers.length ? exportDialog(p.papers, 'cerebro-references') : toast('Save some records first.');
  $$('[data-view]').forEach(b => b.onclick = () => modal(`<h2>${esc(p.runs[Number(b.dataset.view)].tool)}</h2><pre class="policy" style="max-height:60vh">${esc(JSON.stringify(p.runs[Number(b.dataset.view)], null, 2))}</pre>`, { wide: true }));
  $$('[data-dl]').forEach(b => b.onclick = () => {
    const i = Number(b.dataset.dl), r = p.runs[i];
    const name = r.id ? r.tool+'-'+r.id.slice(0,8) : 'legacy-run-'+(i+1);
    download('cerebro-'+name+'.json', JSON.stringify(r, null, 2));
  });
  $('#dl-runs')?.addEventListener('click', () => download('cerebro-provenance.json', JSON.stringify({ project: p.name, exportedAt: new Date().toISOString(), runs: p.runs }, null, 2)));
  $('#clear-runs')?.addEventListener('click', async () => { if (await confirmDialog('Clear all analysis history for this project?', { confirmLabel: 'Clear', danger: true })) { store.update(pr => { pr.runs = []; }); render(main, { params }); } });
  if (params[0] === 'runs') setTimeout(() => $('#runs')?.scrollIntoView({ behavior: 'smooth' }), 50);
}
