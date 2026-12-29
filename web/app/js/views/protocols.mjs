import { store } from '../store.mjs';
import { $, $$, esc, icon, pageHead, notice, empty, toast, download, confirmDialog } from '../ui.mjs';

import { fieldsFor, TEMPLATES } from '../../../lib/protocol-fields.mjs';
import { inspectHistory, planRevision, protocolStamp, removeProtocol } from '../../../lib/protocol-history.mjs';
export { fieldsFor, TEMPLATES };
const completeness = p => { const f = fieldsFor(p); return f.filter(([k]) => String(p[k] || '').trim()).length / f.length; };

function list(main) {
  const ps = store.project.protocols;
  main.innerHTML = pageHead('Protocols', 'Give your study a clear foundation.', 'Structured protocol drafts with design-specific templates, version history and Markdown export.', `<a class="btn primary" href="#protocols/new">${icon('plus', 16)} New protocol</a> <a class="btn" href="#protocols/review/signoff">Protocol sign-off</a> <a class="btn" href="#paired-review/assignments">Assign screening</a>`)
    + notice('Drafts are saved in this browser. Saving here does not preregister a study or obtain ethics approval.')
    + (ps.length ? `<div class="grid2">${ps.map((p, i) => { const c = completeness(p); return `<article class="card"><div class="inline"><span class="tag accent">${esc(TEMPLATES[p.template]?.label || TEMPLATES.generic.label)}</span><span class="tag">v${esc(p.version || 1)}</span></div><h3 style="margin-top:10px">${esc(p.title)}</h3><p class="muted small">${esc(String(p.question || 'Research question not yet defined.').slice(0, 220))}</p><div class="completeness"><i style="width:${c * 100}%"></i></div><p class="muted small">${Math.round(c * 100)}% complete · updated ${new Date(p.updatedAt).toLocaleDateString()}</p><div class="actions"><a class="btn small" href="#protocols/${encodeURIComponent(p.id)}">Continue editing</a><a class="btn small" data-history="${i}" href="#protocols/${encodeURIComponent(p.id)}/history">Version history</a><a class="btn small" data-signoff="${i}" href="#protocols/${encodeURIComponent(p.id)}/signoff">Request review</a><button class="btn small" data-export="${i}">${icon('download', 14)} Markdown</button><button class="btn small danger" aria-label="Delete ${esc(p.title)}" data-del="${i}">${icon('trash', 14)}</button></div></article>`; }).join('')}</div>`
      : empty('Your next research question belongs here.', 'Start from a template to connect the question, outcomes, analysis plan and evidence.', '<div class="actions" style="justify-content:center"><a class="btn primary" href="#protocols/new">Create a protocol</a></div>'));
  $$('[data-export]').forEach(b => b.onclick = () => exportProtocol(ps[Number(b.dataset.export)]));
  $$('[data-del]',main).forEach(b => b.onclick = async () => {
    try {
      const draft=ps[Number(b.dataset.del)], project=store.project;
      if (project.protocols!==ps) throw Error('Reopen the current draft list.');
      const stamp=protocolStamp(project,draft.id);
      if (!await confirmDialog('Delete this protocol and its complete local version history? Existing backups and independently saved study plans will remain.', {confirmLabel:'Delete',danger:true})) return;
      if (store.project!==project || !b.isConnected) return;
      const saved=await store.update(p => removeProtocol(p,draft.id,stamp));
      if (!saved) toast('Deletion is in memory only. Export the workspace before closing.','warn');
      if (b.isConnected) list(main);
    } catch(error) { toast(error.message,'warn'); }
  });
}

export function exportProtocol(p) {
  const project = store.project, runs = project.runs.filter(r => (p.linkedRuns || []).includes(r.id));
  const missing = [...new Set(p.linkedRuns || [])].filter(id => !runs.some(r=>r.id===id));
  const text = `# ${p.title}\n\n*${TEMPLATES[p.template]?.label || TEMPLATES.generic.label} · version ${p.version || 1} · Cerebro OS*  \nUpdated: ${p.updatedAt}\n\n`
    + fieldsFor(p).slice(1).map(([k, l]) => `## ${l}\n\n${p[k] || '_Not yet specified._'}\n`).join('\n')
    + (runs.length ? `\n## Linked analyses\n\n${runs.map(r => `- ${r.tool} — ${r.at} — method ${r.methodVersion} — input SHA-256 \`${r.inputSha256}\``).join('\n')}\n` : '')
    + (missing.length ? `\n${missing.length} linked analyses unavailable in this workspace.\n` : '')
    + `\n## Evidence snapshot (included records)\n\n${(p.evidence || []).map(e => `- ${e.title}${e.doi ? ` — doi:${e.doi}` : ''}\n  ${e.url}`).join('\n') || '_None linked._'}\n\n---\nThis draft is not a preregistration or ethics approval.\n`;
  download(`${p.title.replace(/[^\w]+/g, '-').slice(0, 60) || 'protocol'}.md`, text, 'text/markdown');
}

function edit(main, id) {
  const existing = store.project.protocols.find(p => p.id === id), p = existing ? { ...existing } : { id: crypto.randomUUID(), template: 'generic' };
  if (id && !existing) {
    main.innerHTML=pageHead('Study protocols','Draft unavailable','This draft is no longer in the current project.','<a class="btn" href="#protocols">All protocols</a>');
    return;
  }
  const project=store.project, stamp=protocolStamp(project,p.id);
  let note='';
  const draw = () => {
    const selected = new Set(Array.isArray(p.linkedRuns)?p.linkedRuns:[]);
    const known = new Set(project.runs.map(r=>r.id));
    const missing = [...selected].filter(id=>!known.has(id)).map((id,i) =>
      `<label class="chip"><input type="checkbox" name="run" value="${esc(id)}" checked> Unavailable analysis ${i+1} · keep link</label>`).join('');
    const included = store.project.papers.filter(r => store.project.screening[r.key]?.decision === 'include');
    main.innerHTML = pageHead('Protocols', existing ? 'Continue your protocol.' : 'Start with a research question.', 'Make each assumption explicit. Fields save as a draft when you press Save.', '<a class="btn" href="#protocols">← All protocols</a>')
      + `<form id="pf" class="card"><div class="form-grid"><label class="field">Template<select name="template" id="tpl">${Object.entries(TEMPLATES).map(([k, t]) => `<option value="${k}" ${p.template === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label><div class="field">Completeness<div class="completeness"><i style="width:${completeness(p) * 100}%"></i></div><small>${Math.round(completeness(p) * 100)}% of sections drafted</small></div>
        ${fieldsFor(p).map(([k, l, ph], i) => `<label class="field ${i < 3 || ['analysis', 'reproducibility', 'governance'].includes(k) ? 'full' : ''}">${l}${k === 'title' ? `<input name="${k}" value="${esc(p[k] || '')}" placeholder="${esc(ph)}" maxlength="240" required>` : `<textarea name="${k}" placeholder="${esc(ph)}" maxlength="20000">${esc(p[k] || '')}</textarea>`}</label>`).join('')}
        <div class="field full">Link analysis runs<div class="chips">${missing + store.project.runs.filter((r,i)=>i<20 || selected.has(r.id)).map(r => `<label class="chip"><input type="checkbox" name="run" value="${esc(r.id)}" ${selected.has(r.id) ? 'checked' : ''}> ${esc(r.tool)} · ${new Date(r.at).toLocaleDateString()}</label>`).join('') || '<span class="muted">No analysis runs yet — results from the lab can be linked here.</span>'}</div></div></div>
        <label class="field local-only">Local change note (optional)<input id="protocol-reason" maxlength="1000" value="${esc(note)}"></label>
        <p class="small muted local-only">Saving records this version and note in local history. Full workspace backups include them. A manual team publication includes the current draft, citations and selected run IDs. Analysis results stay here.</p>
        <p id="protocol-status" role="status"></p>
        ${notice(`The ${included.length} record(s) marked <strong>Include</strong> in screening are attached as the evidence snapshot when you save.`)}
        <div class="actions"><button class="btn primary">${icon('check', 16)} Save draft</button><button class="btn" type="button" id="md">${icon('download', 16)} Export Markdown</button><button class="btn" type="button" id="print">Print / PDF</button></div></form>`;
    const form=$('#pf',main), status=$('#protocol-status',main);
    $('#tpl',main).onchange = () => {
      const fd=new FormData(form);
      Object.assign(p, Object.fromEntries([...fd].filter(([k])=>k!=='run')));
      p.linkedRuns=fd.getAll('run');
      note=$('#protocol-reason',main).value;
      draw();
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (form.getAttribute('aria-busy')==='true') return;
      const fd=new FormData(form);
      const fields=Object.fromEntries([...fd].filter(([k])=>k!=='run'));
      fields.title=fields.title.trim();
      const reason=$('#protocol-reason',main).value;
      const controls=[...form.elements];
      form.setAttribute('aria-busy','true');
      controls.forEach(el=>{el.disabled=true;});
      try {
        if (project!==store.project || stamp!==protocolStamp(project,p.id))
          throw Error('The workspace changed. Reopen this draft to continue.');
        const history=await inspectHistory(project,p.id);
        const change=await planRevision(history,{fields,reason,linkedRuns:fd.getAll('run'),
          evidence:included.map(({title,url,doi})=>({title,url,doi}))});
        if (!form.isConnected) return;
        const saved=await store.update(change.apply);
        if (!saved) {
          status.textContent='The current version is in memory only. Export this workspace before closing the tab.';
          return;
        }
        if (project===store.project && form.isConnected) {
          toast('Protocol saved (version '+change.version+').','good');
          location.hash='protocols';
        }
      } catch (error) {
        status.textContent=error.message;
        form.removeAttribute('aria-busy');
        controls.forEach(el=>{el.disabled=false;});
      }
    };
    $('#md',main).onclick = () => {
      const fd=new FormData(form);
      exportProtocol({...p,...Object.fromEntries(fd),linkedRuns:fd.getAll('run'),updatedAt:new Date().toISOString()});
    };
    $('#print').onclick = () => window.print();
  };
  draw();
}

export async function resolve([id,action]=[]) {
  if (id && action==='signoff') {
    const {renderSignoff}=await import('./protocol-signoff.mjs');
    return {render:main=>renderSignoff(main,id)};
  }
  if (id && action==='history') {
    const {renderProtocolHistory}=await import('./protocol-history.mjs');
    return {render:main=>renderProtocolHistory(main,id)};
  }
  return {render};
}

export function render(main, { params }) {
  if (params[0] === 'new') edit(main, null);
  else if (params[0]) edit(main, params[0]);
  else list(main);
}
