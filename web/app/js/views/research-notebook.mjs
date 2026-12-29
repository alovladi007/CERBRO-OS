import { store } from '../store.mjs';
import { $, $$, esc, icon, pageHead, notice, download, confirmDialog, toast } from '../ui.mjs';
import { NOTE_FIELDS, EXPORT_FIELDS, MAX_NOTEBOOK_RUNS, hashNotebookFile, verifyNotebook,
  notebookChoices, prepareNotebookEntry, notebookLinks, notebookChanges, notebookMarkdown,
} from '../../../lib/research-notebook.mjs';

const statusText = {
  matched:'Matches saved source', changed:'Source has changed', missing:'Source removed',
  ambiguous:'Duplicate source ID', invalid:'Cannot verify source', oversize:'Source over 1 MiB',
};
const fileRoles = {data:'Data',figure:'Figure'};
const when = iso => esc(iso.slice(0,19).replace('T',' ')+' UTC');
const today = () => {
  const now = new Date();
  return new Date(+now - now.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
const localText = value => '<p class="review-text">'+esc(value)+'</p>';
const digest = value => '<code>'+esc(value)+'</code>';
const filePicker = (id,caption) => '<label class="field">'+caption+
  '<input id="'+id+'" type="file" style="max-width:100%;min-width:0;width:100%"></label>';

// File handles, bytes and filenames are never placed in the project.
function wireFile(input, output, onDigest, pending=()=>{}) {
  input.onchange = async()=>{
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    input.disabled = true;
    output.textContent = 'Computing SHA-256 on this device…';
    pending(true);
    try {
      const value = await hashNotebookFile(file);
      if (input.isConnected) output.textContent = onDigest(value);
    } catch (error) { output.textContent = error.message; }
    finally { input.disabled = false; pending(false); }
  };
}

function artifactFields(role, saved) {
  const key = 'notebook-'+role;
  return '<div style="min-width:0"><h3>'+fileRoles[role]+'</h3>'+
    '<label class="field">Local alias<input id="'+key+'-label" maxlength="120" value="'+esc(saved?.label)+
    '" placeholder="Short nonidentifying label"></label>'+
    '<label class="field">SHA-256<input class="mono" id="'+key+'-sha256" maxlength="64" value="'+
    esc(saved?.sha256)+'" placeholder="64 hexadecimal digits"></label>'+
    filePicker('notebook-file-'+role,'Or calculate from a file')+
    '<p class="small muted" id="'+key+'-status" role="status"></p></div>';
}

function runOptions(form, rows, initial) {
  const host = $('#notebook-runs',form), search = $('#notebook-find-run',form);
  const selected = new Set(rows.filter(r=>initial.some(link=>link.id===r.id)).map(r=>r.id));
  function draw() {
    const filter = search.value.trim().toLowerCase();
    const rest = rows.filter(r=>!selected.has(r.id) && r.label.toLowerCase().includes(filter));
    const visible = [...rows.filter(r=>selected.has(r.id)),...rest.slice(0,25)];
    host.innerHTML = '<p class="small muted" id="notebook-selected" aria-live="polite"></p>'+
      visible.map(r=>'<p><label class="check"><input name="notebook-run" type="checkbox" value="'+esc(r.id)+
        '"'+(selected.has(r.id)?' checked':'')+'><span class="review-text">'+esc(r.label)+'</span></label></p>').join('')+
      (rest.length>25?'<p class="small muted">Showing the first 25 other matches. Refine the search to see more.</p>':'');
    const update = ()=>{
      $('#notebook-selected',form).textContent = selected.size+' of '+MAX_NOTEBOOK_RUNS+' possible links selected';
      for (const box of $$('input',host)) box.disabled = !box.checked && selected.size >= MAX_NOTEBOOK_RUNS;
    };
    for (const box of $$('input',host)) box.onchange = ()=>{
      if (box.checked) selected.add(box.value);
      else selected.delete(box.value);
      update();
    };
    update();
  }
  search.oninput = draw;
  draw();
  return ()=>[...selected];
}

function editor(prior, choices, missing, drift) {
  const n = prior?.note;
  const source = prior?.links;
  return '<form class="card" autocomplete="off" id="notebook-form">'+
    '<div class="eyebrow">'+(prior?'Revision '+(prior.revision+1)+' · original retained':'New experiment')+'</div>'+
    '<h2 id="notebook-editor-title">'+(prior?'Append a correction':'Record an experiment')+'</h2>'+
    '<p class="muted small">Enter research notes without identifying details. Save before leaving this page.</p>'+
    '<label class="field">Experiment title<input id="notebook-title" maxlength="160" required value="'+esc(n?.title)+'"></label>'+
    '<label class="field">Experiment date<input type="date" style="color-scheme:light dark;min-width:0;max-width:100%;padding:8px" id="notebook-date" required value="'+
      esc(n?.date || today())+'"></label>'+
    '<div class="form-grid">'+
    '<label class="field">Question<textarea id="notebook-question" maxlength="1500">'+esc(n?.question)+'</textarea></label>'+
    '<label class="field">Procedure<textarea id="notebook-procedure" maxlength="4000">'+esc(n?.procedure)+'</textarea></label></div>'+
    '<label class="field">Observations<textarea id="notebook-observations" required maxlength="6000" placeholder="Include failures, exclusions and what you actually observed.">'+
      esc(n?.observations)+'</textarea></label>'+
    '<label class="field">Next steps<textarea id="notebook-nextSteps" maxlength="1500">'+esc(n?.nextSteps)+'</textarea></label>'+
    '<hr class="divider"><h3>Connect local sources</h3>'+
    '<p class="small muted">Optional. Each link records the current version or fingerprint when saved.</p>'+
    (drift?notice('Earlier links changed or became unavailable. Review selections below. Prior revisions keep the original references.','warn'):'')+
    '<label class="field">Protocol<select id="notebook-protocol"><option value="">No protocol</option>'+
    choices.protocols.map(row=>'<option value="'+esc(row.id)+'"'+(row.id === source?.protocol?.id?' selected':'')+'>'+
      esc(row.label)+'</option>').join('')+'</select></label>'+
    (choices.runs.length?'<label class="field">Find an analysis run<input type="search" id="notebook-find-run" placeholder="Tool, date or fingerprint"></label><div id="notebook-runs"></div>':
      '<p class="small muted">No current analysis runs available to link.</p>')+
    (missing?'<p class="small muted">'+missing+' unsupported or ambiguous project sources omitted.</p>':'')+
    '<details id="notebook-artifacts"'+(source?.data || source?.figure?' open':'')+'>'+
    '<summary>Data and figure fingerprints</summary><p class="muted small">Use a local alias and digest for each item. For files up to 8 MiB, calculate it here. Only the alias and SHA-256 are saved.</p>'+
    '<div class="grid2">'+artifactFields('data',source?.data)+artifactFields('figure',source?.figure)+'</div></details>'+
    (prior?'<hr class="divider"><label class="field">Reason for correction<textarea id="notebook-reason" maxlength="600" required></textarea></label>':'')+
    (drift?'<label class="check"><input type="checkbox" id="notebook-confirm-links" required>I reviewed the changed or missing links for this revision.</label>':'')+
    '<p id="notebook-error" role="alert" class="review-text"></p>'+
    '<div class="actions"><button class="btn primary" id="notebook-save">'+icon('check',15)+
    (prior?'Save correction':'Save entry')+'</button><button id="notebook-cancel" type="button" class="btn">Cancel</button></div></form>';
}

function showLinks(rows,project) {
  return rows.map(({ref,kind,status})=>{
    const matched = status==='matched', accessible = matched || status==='changed';
    const protocol = kind==='protocol';
    const title = protocol ? 'Protocol · v'+ref.version : esc(ref.tool)+' · '+esc(ref.methodVersion);
    const href = protocol ? '#protocols/'+encodeURIComponent(ref.id) : '#library/runs';
    return '<article class="verdict"><div class="inline"><strong class="review-text">'+title+'</strong>'+
      '<span class="tag '+(matched?'good':'')+'">'+statusText[status]+'</span></div>'+
      (protocol && matched ? localText(project.protocols.find(p=>p?.id===ref.id)?.title) : '')+
      (!protocol?'<p class="small muted">'+when(ref.at)+(ref.inputOmitted?' · Raw input omitted':'')+'</p>':'')+
      '<details><summary>Recorded fingerprints</summary><p class="small">Stored source · '+digest(ref.sha256)+'</p>'+
      (!protocol?'<p class="small">Input · '+digest(ref.inputSha256)+'</p><p class="small">Result summary · '+
        digest(ref.resultSha256)+'</p>':'')+'</details>'+
      (accessible?'<div class="actions"><a class="btn small" href="'+esc(href)+'">'+
        (protocol?'Open current protocol':'Open run history')+'</a></div>':'')+'</article>';
  }).join('');
}

function exportPanel(record) {
  const enabled = key=>key==='reason' ? record.reason : key==='fingerprints'
    ? record.links.runs.length || record.links.protocol || record.links.data || record.links.figure : record.note[key];
  return '<section class="card" id="notebook-markdown"><h2>Share an excerpt</h2>'+
    '<p class="small muted">Only the checked fields of this revision enter the Markdown. Fingerprints can identify a source. Review the exact text for sensitive details before downloading.</p>'+
    '<div class="chips">'+Object.entries(EXPORT_FIELDS).filter(([k])=>enabled(k)).map(([key,label])=>
      '<label class="chip"><input type="checkbox" name="notebook-include" value="'+key+'">'+esc(label)+'</label>').join('')+
    '</div><pre class="policy" id="notebook-preview" tabindex="0" aria-label="Exact Markdown preview"></pre>'+
    '<p role="alert" id="notebook-export-error"></p>'+
    '<label class="check"><input id="notebook-approve" type="checkbox">I reviewed this excerpt and can share these fields.</label>'+
    '<div class="actions"><button class="btn primary" id="notebook-export" disabled>'+icon('download',15)+
    'Download Markdown</button></div></section>';
}

function wireExport(panel,record,project,head) {
  const host = $('#notebook-markdown',panel);
  const output = $('#notebook-preview',host), approve = $('#notebook-approve',host);
  const button = $('#notebook-export',host), error = $('#notebook-export-error',host);
  const fields = ()=>$$('[name="notebook-include"]:checked',host).map(box=>box.value);
  function refresh() {
    approve.checked = false;
    button.disabled = true;
    error.textContent = '';
    output.textContent = '';
    try { output.textContent = notebookMarkdown(record,fields()); }
    catch (e) { error.textContent = e.message; }
    approve.disabled = !output.textContent || !fields().length;
  }
  for (const box of $$('[name="notebook-include"]',host)) box.onchange = refresh;
  approve.onchange = ()=>{ button.disabled = !approve.checked || approve.disabled; };
  button.onclick = async()=>{
    const selected = fields(), expected = output.textContent;
    button.disabled = true;
    try {
      const current = await verifyNotebook(project);
      if (!host.isConnected || store.project !== project || !approve.checked) return;
      if (current.head !== head || !selected.length || notebookMarkdown(record,selected)!==expected ||
          output.textContent !== expected) throw Error('The notebook or preview changed. Reopen this revision.');
      download('experiment-note.md',expected,'text/markdown;charset=utf-8');
    } catch (e) { error.textContent = e.message; }
    finally { approve.checked=false; button.disabled=true; }
  };
  refresh();
}

export async function renderResearchNotebook(main) {
  const project = store.project;
  main.innerHTML = pageHead('Library / Local research','Research notebook',
    'Record an experiment, connect its sources and preserve each correction.',
    '<a class="btn" href="#library">Library</a><button id="notebook-new" class="btn primary" disabled>'+
      icon('plus',15)+'New entry</button>')+
    '<div id="notebook-root" style="overflow-wrap:anywhere"><p role="status">Checking local history…</p></div>';
  const root = $('#notebook-root',main);
  const active = ()=>root.isConnected && store.project===project;
  let book;
  try { book = await verifyNotebook(project); }
  catch {
    if (active()) root.innerHTML = '<div id="notebook-locked" role="alert">'+
      notice('Notebook verification failed. Editing and export are locked. Keep a whole-workspace backup and compare with a known good copy before restoring.','warn')+'</div>';
    return;
  }
  if (!active()) return;
  root.innerHTML = notice('Local to this project. The whole workspace backup contains every revision. Manual sync and external review bundles omit the notebook.')+
    '<div class="split">'+
    '<aside class="card" style="min-width:0"><h2>Experiment index</h2><p id="notebook-status" role="status" class="small muted"></p>'+
    '<label class="field">Filter current entries<input type="search" id="notebook-filter" placeholder="Title or date"></label>'+
    '<nav id="notebook-history" style="max-height:390px;overflow-y:auto" aria-label="Saved experiments"></nav>'+
    '<hr class="divider"><details><summary>How changes are checked</summary>'+
    '<p class="small muted">Each local save joins a chain of SHA-256 fingerprints. Compare the latest digest with a separate trusted copy to spot rollback. Browser storage and its clock cannot establish authorship, priority or registration.</p>'+
    '<p id="notebook-head" class="small"></p></details>'+
    '<div class="actions"><a class="btn small" href="#protocols">Protocols</a>'+
    '<a class="btn small" href="#library/runs">Run history</a></div></aside>'+
    '<div id="notebook-pane" class="stack" style="min-width:0;grid-template-columns:minmax(0,1fr)"></div></div>';
  const pane = $('#notebook-pane',root), index = $('#notebook-history',root);
  const newButton = $('#notebook-new',main), search = $('#notebook-filter',root);
  let current=null, dirty=false, saving=false, ticket=0, shown=16;
  const latest = ()=>[...new Map(book.records.map(r=>[r.entry,r])).values()].sort((a,b)=>b.sequence-a.sequence);
  const leave = async()=> !saving && (!dirty || await confirmDialog('Discard unsaved notebook text?', {confirmLabel:'Discard',danger:true})) && active();
  function drawIndex() {
    const entries = latest(), query = search.value.trim().toLowerCase();
    const results = entries.filter(r=>(r.note.title+' '+r.note.date).toLowerCase().includes(query));
    $('#notebook-status',root).textContent = entries.length+' experiment'+(entries.length===1?'':'s')+
      ' · '+book.records.length+' saved revision'+(book.records.length===1?'':'s');
    $('#notebook-head',root).textContent = book.head || 'No entries yet.';
    index.innerHTML = results.slice(0,shown).map(r=>'<p><button class="btn" data-notebook-entry="'+r.entry+
      '" style="white-space:normal;text-align:left;width:100%;display:block;overflow-wrap:anywhere"'+
      (current===r.entry?' aria-current="true"':'')+'><span class="small muted">'+esc(r.note.date)+
      ' · revision '+r.revision+'</span><br><strong>'+esc(r.note.title)+'</strong></button></p>').join('')+
      (results.length>shown?'<button class="btn small" id="notebook-more">Show more</button>':'')+
      (!results.length?'<p class="small muted">'+(entries.length?'No matching experiments.':'Your first save will appear here.')+'</p>':'');
    for (const b of $$('[data-notebook-entry]',index)) b.onclick = async()=>{
      const row = entries.find(r=>r.entry===Number(b.dataset.notebookEntry));
      if (await leave()) await show(row,true);
    };
    $('#notebook-more',root)?.addEventListener('click',()=>{ shown+=16; drawIndex(); });
  }
  async function edit(prior=null,focus=true) {
    const id = ++ticket;
    const rows = prior ? await notebookLinks(project,prior) : [];
    if (id!==ticket || !active()) return;
    current=prior?.entry ?? null;
    dirty=false;
    drawIndex();
    const choices=notebookChoices(project);
    const missing=project.runs.length+project.protocols.length-choices.runs.length-choices.protocols.length;
    const drift=rows.some(r=>r.status!=='matched');
    pane.innerHTML = editor(prior,choices,missing,drift);
    const form = $('#notebook-form',pane), save = $('#notebook-save',form);
    const error = $('#notebook-error',form);
    const input = key=>$('#notebook-'+key,form);
    const runIds = choices.runs.length ? runOptions(form,choices.runs,prior?.links.runs || []) : ()=>[];
    let computing=0;
    form.oninput = e=>{ if (e.target.id!=='notebook-find-run') dirty=true; };
    for (const role of Object.keys(fileRoles)) {
      const field = input(role+'-sha256');
      wireFile(input('file-'+role),input(role+'-status'),value=>{
        field.value=value;
        dirty=true;
        return 'Fingerprint ready. The file and its name were discarded.';
      },busy=>{
        if (busy) field.value='';
        field.disabled=busy;
        computing+=busy?1:-1;
        save.disabled=computing>0 || saving;
      });
    }
    input('cancel').onclick = async()=>{
      if (!await leave()) return;
      const row = prior || latest()[0];
      if (row) await show(row,true);
      else await edit();
    };
    form.onsubmit = async e=>{
      e.preventDefault();
      if (saving || computing || !active() || ticket!==id) return;
      const draft = Object.fromEntries(Object.keys(NOTE_FIELDS).map(k=>[k,input(k).value]));
      for (const role of Object.keys(fileRoles))
        draft[role]={label:input(role+'-label').value,sha256:input(role+'-sha256').value};
      draft.reason=input('reason')?.value;
      draft.protocolId=input('protocol').value;
      draft.runIds=runIds();
      error.textContent='';
      saving=true;
      form.inert=true;
      save.disabled=true;
      try {
        const next = await prepareNotebookEntry(project,draft,{head:book.head,entry:current});
        if (!active() || id!==ticket) return;
        const saved = await store.update(next.apply);
        if (!active() || id!==ticket) return;
        book = await verifyNotebook(project);
        if (!active() || id!==ticket) return;
        dirty=false;
        search.value='';
        shown=16;
        await show(book.records.at(-1),true);
        toast(saved?'Revision saved in this browser.':'Memory only. Export a whole workspace backup before closing.',saved?'good':'error');
      } catch (err) { error.textContent=err.message; }
      finally { saving=false; form.inert=false; save.disabled=false; }
    };
    if (focus) input('title').focus();
  }
  async function show(record,focus=false) {
    const id=++ticket;
    const rows=await notebookLinks(project,record);
    if (!active() || ticket!==id) return;
    current=record.entry;
    dirty=false;
    drawIndex();
    const history=book.records.filter(r=>r.entry===current).reverse();
    const prior=history.find(r=>r.revision===record.revision-1);
    const changed=notebookChanges(prior,record);
    const files=Object.entries(fileRoles).filter(([role])=>record.links[role]);
    const latestRevision=record===history[0];
    pane.innerHTML='<section class="card" id="notebook-detail">'+
      '<label class="field">Revision history<select id="notebook-revision">'+history.map(row=>
        '<option value="'+row.revision+'"'+(row===record?' selected':'')+'>Revision '+row.revision+
        ' · '+when(row.savedAt)+'</option>').join('')+'</select></label>'+
      '<div class="eyebrow">'+esc(record.note.date)+' · '+(latestRevision?'Current revision':'Earlier revision')+'</div>'+
      '<h2 id="notebook-heading" tabindex="-1" class="review-text">'+esc(record.note.title)+'</h2>'+
      (prior?'<div class="verdict"><strong>Correction</strong>'+localText(record.reason)+
        '<p class="muted small">Changed fields · '+esc(changed.join(', '))+'</p></div>':'')+
      Object.entries(NOTE_FIELDS).filter(([k])=>!['title','date'].includes(k) && record.note[k]).map(([k,label])=>
        '<hr class="divider"><h3>'+label+'</h3>'+localText(record.note[k])).join('')+
      '<hr class="divider"><h3>Source checks</h3><div id="notebook-links">'+showLinks(rows,project)+
      files.map(([role,label])=>'<article class="verdict"><strong>'+label+' · '+esc(record.links[role].label)+
        '</strong><p>'+digest(record.links[role].sha256)+'</p>'+filePicker('notebook-verify-'+role,'Compare a file up to 8 MiB')+
        '<p class="small" id="notebook-verify-'+role+'-status" role="status">File not checked in this session.</p></article>').join('')+
      (!rows.length && !files.length?'<p class="small muted">No sources recorded for this revision.</p>':'')+
      '</div><p class="small muted">A source match checks the saved record. It cannot verify omitted data or reproduce a calculation.</p>'+
      '<details><summary>Revision fingerprint</summary><p>'+digest(record.sha256)+'</p></details>'+
      '<div class="actions">'+(latestRevision?'<button id="notebook-amend" class="btn">Append correction</button>':
        '<button class="btn" id="notebook-current">Return to current revision</button>')+
      '</div></section>'+exportPanel(record);
    $('#notebook-revision',pane).onchange = async e=>{
      await show(history.find(row=>row.revision===Number(e.target.value)));
      $('#notebook-revision',pane)?.focus();
    };
    $('#notebook-amend',pane)?.addEventListener('click',()=>edit(record));
    $('#notebook-current',pane)?.addEventListener('click',()=>show(history[0],true));
    for (const [role] of files) {
      wireFile($('#notebook-verify-'+role,pane),$('#notebook-verify-'+role+'-status',pane),
        value=>value===record.links[role].sha256?'File fingerprint matches.':'Different file fingerprint.');
    }
    wireExport(pane,record,project,book.head);
    if (focus) $('#notebook-heading',pane).focus();
  }
  search.oninput=()=>{ shown=16; drawIndex(); };
  newButton.disabled=false;
  newButton.onclick=async()=>{ if (await leave()) await edit(); };
  if (book.records.length) await show(book.records.at(-1));
  else await edit(null,false);
}
