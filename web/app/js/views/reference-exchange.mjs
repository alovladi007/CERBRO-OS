import {store} from '../store.mjs';
import {$,esc,pageHead,download,metric,notice} from '../ui.mjs';
import {MAX_CSL_BYTES,CSL_TYPES,previewReferences,importReferences,exportReferences}
  from '../../../lib/reference-exchange.mjs';

const statuses={ready:'New',duplicate:'Duplicate',conflict:'Conflict',unsupported:'Unsupported',invalid:'Invalid'};
const pageSize=20;
const quantity=(n,label)=>n+' '+label+(n===1?'':'s');

function receipts(project) {
  const rows=Array.isArray(project.referenceImports) ? project.referenceImports.filter(x=>
    x?.schema==='cerebro-reference-import-v1' && typeof x.fileSha256==='string' && /^[0-9a-f]{64}$/.test(x.fileSha256) &&
    typeof x.at==='string' && [x.total,x.imported,x.omittedFields].every(Number.isSafeInteger)) : [];
  return rows.length ? '<details><summary>Recent local import receipts ('+Math.min(10,rows.length)+')</summary>'+
    rows.slice(0,10).map(x=>'<p class="small">'+esc(x.at.slice(0,19).replace('T',' '))+' UTC · '+
    x.imported+' added from '+x.total+' records · '+x.omittedFields+' omitted fields in preview<br>'+
    'File SHA-256 <code class="review-digest">'+esc(x.fileSha256)+'</code></p>').join('')+'</details>' : '';
}

function record(row,selected) {
  const name='Reference '+row.index;
  return '<li class="record" style="overflow-wrap:anywhere"><div class="inline">'+
    (row.status==='ready'?'<label><input type="checkbox" data-ref="'+row.index+'" '+
    (selected.has(row.index)?'checked':'')+' aria-labelledby="ref-title-'+row.index+'"> Add</label>':'')+
    '<span class="tag">'+statuses[row.status]+'</span><span class="small muted">'+esc(row.reason)+
    (row.omitted?' · '+quantity(row.omitted,'omitted field'):'')+'</span></div>'+
    '<strong id="ref-title-'+row.index+'">'+name+(row.title?' · '+esc(row.title):'')+'</strong>'+
    (row.title?'<p class="small">'+[row.authors,row.year].filter(Boolean).map(esc).join(' · ')+
    '</p><code class="review-digest">'+esc(row.link)+'</code>':'')+'</li>';
}

export function renderReferenceExchange(main) {
  const project=store.project;
  main.innerHTML=pageHead('Project library','Exchange references',
    'Preview a CSL-JSON bibliography and add selected publications to your current project.',
    '<a class="btn" href="#library">Back to library</a>')+
    '<div id="ref-exchange" class="stack"><section class="card"><h2>Import into <span style="overflow-wrap:anywhere">'+
    esc(project.name)+'</span></h2><p>This page reads the file locally. Only selected citations enter the project. '+
    'Backups include the citations and local receipts. If you manually sync this project, its papers also sync. File fingerprints stay out of sync.</p>'+
    (store.recovery?notice('Imports are unavailable while storage is in recovery. You can still export saved citations.','warn'):'')+
    '<label class="field">CSL-JSON file<input type="file" id="ref-file" style="max-width:100%;min-width:0;width:100%" '+
    'accept=".json,.csljson,application/json,application/vnd.citationstyles.csl+json" aria-describedby="ref-help"></label>'+
    '<p class="small muted" id="ref-help">UTF-8 JSON array · up to 2 MiB and 1,000 records. '+
    'Choose a file exported as CSL-JSON. Workspace backups use a different format.</p>'+
    '<details><summary>What will transfer?</summary><p>Supported types include '+CSL_TYPES.join(', ')+
    '. A plain title and a DOI, PMID, PMCID or public HTTPS link are required. Check the links before importing.</p>'+
    '<p>Structured authors and editors, publication dates, journal or book details and identifiers transfer. '+
    'Notes, abstracts, attachments, tags and unrecognized fields are omitted. File-local IDs are replaced. '+
    'Links with query parameters or fragments need a separate usable identifier.</p>'+
    '<p>Matches use identifiers, links and normalized long titles. Existing records, searches and screening decisions stay unchanged. '+
    'Conflicts are skipped. Check them in the source file before trying again.</p></details>'+
    '<p id="ref-status" role="status"></p><p id="ref-error" role="alert" class="error"></p>'+
    '<div id="ref-preview" hidden><div id="ref-metrics" class="metrics"></div>'+
    '<p class="small" id="ref-origin"></p>'+
    '<label class="field">Show records<select id="ref-filter" aria-controls="ref-list">'+
    '<option value="all">All records</option>'+Object.entries(statuses).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+
    '</select></label><div class="actions"><button type="button" class="btn small" id="ref-all">Select all new across pages</button>'+
    '<button type="button" class="btn small" id="ref-none">Select none</button></div>'+
    '<ul id="ref-list" style="list-style:none;padding:0"></ul><div class="inline">'+
    '<button type="button" id="ref-prev" class="btn small">Previous</button><span role="status" class="small" id="ref-page"></span>'+
    '<button type="button" id="ref-next" class="btn small">Next</button></div>'+
    '<p id="ref-selected" role="status"></p><div class="actions">'+
    '<button type="button" class="btn primary" id="ref-import" disabled>Import selected</button>'+
    '<button type="button" class="btn" id="ref-clear">Discard preview</button></div></div></section>'+
    '<section class="card"><h2>Export project citations</h2><p>Download citation metadata only. '+
    'This excludes screening, notes, searches, receipt fingerprints and analysis data. '+
    'Check the file before sharing. Saved free-text author lists are preserved as single literal bylines.</p>'+
    '<div id="ref-export-description"></div><button type="button" class="btn" id="ref-export" disabled>Export CSL-JSON</button>'+
    '<p id="ref-export-status" role="status" class="small"></p><div id="ref-receipts"></div></section></div>';
  const root=$('#ref-exchange',main), el=id=>$('#ref-'+id,root);
  const active=()=>root.isConnected && store.project===project && location.hash==='#library/exchange';
  const selected=new Set();
  let ticket=0, preview=null, page=0;

  function reset() {
    ticket++;
    preview=null;
    selected.clear();
    el('file').value='';
    el('preview').hidden=true;
    for (const k of ['list','metrics','origin','page','selected','status','error']) el(k).replaceChildren();
    el('import').disabled=true;
  }
  function selection() {
    el('selected').textContent=selected.size+' of '+preview.counts.ready+' new citations selected.';
    el('import').disabled=!selected.size || !!store.recovery;
    el('none').disabled=!selected.size;
    el('all').disabled=selected.size===preview.counts.ready;
  }
  function draw() {
    const filter=el('filter').value;
    const rows=preview.rows.filter(r=>filter==='all' || r.status===filter);
    const start=page*pageSize, end=Math.min(start+pageSize,rows.length);
    el('list').innerHTML=rows.slice(start,end).map(row=>record(row,selected)).join('');
    el('page').textContent=rows.length?(start+1)+'–'+end+' of '+rows.length:'No records in this group.';
    el('prev').disabled=page===0;
    el('next').disabled=end>=rows.length;
    selection();
  }
  el('filter').onchange=()=>{page=0;draw();};
  el('prev').onclick=()=>{page--;draw();};
  el('next').onclick=()=>{page++;draw();};
  el('all').onclick=()=>{for (const row of preview.rows) if (row.status==='ready') selected.add(row.index); draw();};
  el('none').onclick=()=>{selected.clear();draw();};
  el('list').onchange=event=>{
    const box=event.target;
    if (!box.matches('input[data-ref]')) return;
    const index=Number(box.dataset.ref);
    if (box.checked) selected.add(index); else selected.delete(index);
    selection();
  };
  el('clear').onclick=()=>{reset();el('status').textContent='Preview discarded.';el('file').focus();};
  el('file').onchange=async event=>{
    const file=event.target.files[0];
    reset();
    if(!file) return;
    const id=ticket;
    try {
      if (file.size>MAX_CSL_BYTES) throw Error('Choose a file up to 2 MiB.');
      el('status').textContent='Checking citations locally…';
      const result=await previewReferences(new Uint8Array(await file.arrayBuffer()),project);
      if (!active() || id!==ticket) return;
      preview=result;
      page=0;
      el('filter').value='all';
      el('metrics').innerHTML=Object.entries(statuses).map(([k,v])=>metric(v,preview.counts[k])).join('');
      el('origin').innerHTML=quantity(preview.counts.omittedFields,'omitted field')+' across parsed citations. '+
        'File SHA-256 <code class="review-digest">'+preview.fileSha256+'</code>';
      el('preview').hidden=false;
      draw();
      el('status').textContent=quantity(preview.counts.total,'record')+' checked. Nothing has been added yet.';
    } catch(error) {
      if (!active() || id!==ticket) return;
      reset();
      el('error').textContent=error.message;
    }
  };

  function exportsPanel() {
    el('export').disabled=true;
    el('receipts').innerHTML=receipts(project);
    el('export-status').textContent='';
    try {
      const {files,counts:c}=exportReferences(project.papers);
      el('export-description').innerHTML='<p>'+c.exported+' of '+c.total+' records available · '+c.unsupported+
        ' unsupported types (including trials) · '+c.invalid+' invalid · '+c.literalBylines+
        ' literal bylines · '+c.omittedFields+' fields omitted.</p>'+
        (files.length>1?'<label class="field">Export part<select id="ref-part">'+
          files.map((f,i)=>'<option value="'+i+'">Part '+(i+1)+' of '+files.length+' · '+f.records+' citations</option>').join('')+
          '</select></label>':'');
      el('export').disabled=!files.length;
      el('export').onclick=()=>{
        if (!active()) return;
        const index=Number(el('part')?.value||0), file=files[index];
        let current;
        try {current=exportReferences(project.papers);} catch {exportsPanel();return;}
        if (current.files.length!==files.length || current.files[index]?.json!==file.json) {
          exportsPanel();
          el('export-status').textContent='Library changed. Check the refreshed counts and choose Export again.';
          return;
        }
        download('Cerebro-References'+(files.length>1?'-'+(index+1):'')+'.json',file.json,'application/vnd.citationstyles.csl+json');
        el('export-status').textContent='Prepared '+quantity(file.records,'citation')+' for download.';
      };
    } catch(error) {el('export-description').textContent=error.message;}
  }
  el('import').onclick=async()=>{
    if (!active() || !preview || !selected.size || store.recovery) return;
    let receipt;
    try {
      el('file').disabled=true;
      el('import').disabled=true;
      const saved=store.update(p=>{receipt=importReferences(p,preview,[...selected]);});
      reset();
      el('status').textContent='Saving the selected citations…';
      const persisted=await saved;
      if (!active()) return;
      exportsPanel();
      if (persisted) el('status').textContent=quantity(receipt.imported,'citation')+' added to this project. Open the library to review them.';
      else el('error').textContent='The import is in this tab only. Export a workspace backup before closing.';
    } catch(error) {
      if (!active()) return;
      reset();
      el('error').textContent=error.message;
    } finally {
      if (active()) {el('file').disabled=false;el('file').focus();}
    }
  };
  exportsPanel();
}
