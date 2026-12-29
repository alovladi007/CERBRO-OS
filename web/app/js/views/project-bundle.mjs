import { $, $$, pageHead, table, metric, notice, esc, download } from '../ui.mjs';
import { attachBundleProtocol } from './bundle-protocol.mjs';
import { attachAssessment } from './bundle-assessment.mjs';
import { store } from '../store.mjs';
import { makeProjectBundle, serializeBundle, verifyProjectBundle, supportedRunLabel,
  MAX_BUNDLE_BYTES, MAX_RUNS, MAX_CITATIONS, STATEMENTS } from '../../../lib/project-bundle.mjs';

const prompts={
  limitations:['Study limitations','What is outside the evidence and why?'],
  failures:['Failed analyses','Describe failures and unresolved differences.'],
  edits:['Edits and deviations','Describe changes to the protocol or analysis.'],
  exclusions:['Exclusions','Give aggregate counts and reasons. Omit participant details.'],
  instructions:['Review instructions','Tell a reviewer how to inspect the evidence and resolve disagreements.']
};
const short=(v,n)=>typeof v==='string' ? v.slice(0,n) : '';
const clip=v=>esc(short(v,140))+(v?.length>140 ? '…' : '');
const labelForRun=run=>{
  const label=supportedRunLabel(run);
  if (!label) return '';
  const at=short(run.at,16);
  return label+' · '+at.replace('T',' ')+' · '+short(run.inputSha256,10);
};

function describeRun(run) {
  const {result,source,recipe}=run;
  if (source.kind==='aggregate') return [source.dataset+' · '+source.study,source.condition,
    Number(result.effect.toPrecision(6))+' '+result.unit+' · '+result.scope];
  if (source.kind==='published') return [source.dataset+' · '+source.study,
    recipe.model+' · '+recipe.scope+' · stage '+recipe.stage,
    result.windows.toLocaleString('en-US')+' windows · '+(result.accuracy*100).toFixed(2)+'% accuracy'];
  if (source.kind==='planning') return ['Planning only',recipe.design,
    result.mde===undefined ? 'Recruit '+result.recruitTotal.toLocaleString('en-US') : 'Detectable effect '+result.mde.toFixed(4)];
  return ['Synthetic · '+recipe.lab,'Challenge '+recipe.challenge,Object.keys(result).length+' generated metrics'];
}

function snapshot(bundle) {
  const {protocol,citations,runs}=bundle.payload;
  return '<h3>'+esc(protocol.title)+'</h3><p>'+esc(protocol.question)+'</p>'+
    '<div class="metrics">'+metric('Protocol','v'+protocol.version,esc(protocol.template))+
    metric('Citations',citations.length,'Explicitly selected')+metric('Replayed runs',runs.length,'Compared with this release')+'</div>'+
    table(['Source','Settings','Recalculated','Method version'],runs.map(run=>[
      ...describeRun(run).map(esc),esc(run.methodVersion)]))+
    '<p class="small">Bundle SHA-256</p><pre class="policy">'+bundle.sha256+'</pre>'+
    '<p class="small">Protocol SHA-256</p><pre class="policy">'+bundle.payload.protocolSha256+'</pre>';
}

function inspection(bundle) {
  const {record,citations,limitations,verification}=bundle.payload;
  return snapshot(bundle)+'<h3>Author declarations</h3>'+
    STATEMENTS.map(key=>'<h4>'+prompts[key][0]+'</h4><pre class="policy">'+esc(record[key])+'</pre>').join('')+
    '<h3>Selected citations</h3><ol>'+citations.map(c=>'<li>'+
      [c.title,c.year,c.doi,c.pmid ? 'PMID '+c.pmid : null].filter(Boolean).map(esc).join(' · ')+'</li>').join('')+'</ol>'+
    '<h3>Independent review</h3><ol>'+verification.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ol>'+
    notice(esc(limitations.join(' ')),'warn')+'<details><summary>Full verified file</summary><pre class="policy">'+
    esc(serializeBundle(bundle))+'</pre></details>';
}

function wireTables(root) {
  for (const box of $$('.table-wrap',root)) {
    box.tabIndex=0;
    box.setAttribute('role','region');
    box.setAttribute('aria-label','Replayed run results and method versions');
  }
}

// Use project offsets as transient local selectors. No local IDs or record keys enter the file.
function choices(root,key,records,label,changed) {
  const filter=$('#pb-find-'+key,root), list=$('#pb-list-'+key,root);
  const selected=new Set();
  const labels=records.map(item=>label(item));
  function draw() {
    const q=filter.value.trim().toLowerCase();
    const matches=[];
    for (let i=0;i<labels.length;i++) {
      if (!labels[i] || selected.has(i)) continue;
      if (!q || labels[i].toLowerCase().includes(q)) matches.push(i);
    }
    const visible=[...selected,...matches.slice(0,40)];
    list.innerHTML='<p class="small muted">'+selected.size+' selected · '+matches.length+
      ' other matches'+(matches.length>40 ? ' · Showing the first 40. Refine your search to see others.' : '')+'</p>'+
      visible.map(i=>'<p><label><input type="checkbox" name="pb-'+key+'" value="'+i+'"'+
        (selected.has(i) ? ' checked' : '')+'> '+clip(labels[i])+'</label></p>').join('');
    for (const box of $$('input',list)) box.onchange=()=>{
      const index=Number(box.value);
      if (box.checked) selected.add(index);
      else selected.delete(index);
      changed();
      $('p',list).textContent=selected.size+' selected · Change the filter to refresh matches.';
    };
  }
  filter.oninput=draw;
  draw();
  return ()=>[...selected];
}

export function renderProjectBundle(main) {
  const project=store.project;
  const local={protocols:[...project.protocols],papers:[...project.papers],runs:[...project.runs]};
  main.innerHTML=pageHead('Library / Reproducibility','Reproducibility bundle',
    'Freeze one study protocol with selected citations and calculations. Check a file independently in a second browser profile.',
    '<a class="btn" href="#library">Back to Library</a>')+
    '<div id="pb-root" class="stack">'+
    notice('Local files only. No upload, workspace replacement or automatic screening decisions. A hash cannot authenticate authorship or prove when a study was planned.','warn')+
    '<section class="card"><h2>Verify a bundle offline</h2>'+
    '<p>This profile can be empty. Use the same release. A separately received digest can detect replacement of the entire file.</p>'+
    '<label class="field">Bundle SHA-256 from a separate channel (required for signed decisions)<input autocomplete="off" id="pb-expected" maxlength="64"></label>'+
    '<label class="field">Open an exported JSON file · up to 128 KiB<input id="pb-file" type="file" accept=".json,application/json"></label>'+
    '<p id="pb-verify-status" role="status"></p><div id="pb-comparison"></div></section>'+
    '<section id="pb-build" class="card"><h2>Choose evidence for a new bundle</h2>'+
    '<p>Only selected protocol sections, citation metadata, public or generated calculations and the declarations below enter the file. Selections and declarations on this page are temporary.</p>'+
    '<label class="field">Protocol draft<select id="pb-protocol"><option value="">Select one saved draft</option>'+
    local.protocols.map((p,i)=>'<option value="'+i+'">'+clip(p?.title || 'Untitled')+'</option>').join('')+'</select></label>'+
    '<p class="small muted">The selected draft needs a title and question. Its populated template fields will be included. This snapshot leaves your editable draft in place. <a href="#protocols">Manage protocols</a>.</p>'+
    '<div class="grid2"><div><h3>Citations · up to '+MAX_CITATIONS+'</h3>'+
    '<p>Choose saved publications or supply a DOI. Screening decisions and attached evidence are ignored.</p>'+
    '<label class="field">Filter publication titles<input id="pb-find-paper" type="search" autocomplete="off"></label>'+
    '<div id="pb-list-paper"></div><label class="field">Additional DOI (optional)<input id="pb-doi" autocomplete="off" maxlength="180" placeholder="10.…/…"></label></div>'+
    '<div><h3>Calculations · up to '+MAX_RUNS+'</h3>'+
    '<p>Choose <a href="#research-labs/reproduce">public comparisons</a>, queued <a href="#research-labs/sleep-review">sleep reviews</a>, <a href="#lab/power">power calculations</a> or <a href="#research-labs">synthetic experiments</a>. Private analyses and review decisions stay out.</p>'+
    '<label class="field">Filter supported calculations<input id="pb-find-run" type="search" autocomplete="off"></label>'+
    '<div id="pb-list-run"></div></div></div>'+
    '<h3>Complete the public study record</h3><p>Declare every category. State “None” where applicable. Exclude names, credentials, links, raw rows and sensitive details. The software cannot detect every disclosure.</p>'+
    '<div class="form-grid">'+STATEMENTS.map(key=>'<label class="field'+(key==='instructions'?' full':'')+'">'+prompts[key][0]+
      '<textarea id="pb-'+key+'" maxlength="4000" rows="3" autocomplete="off" placeholder="'+prompts[key][1]+'"></textarea></label>').join('')+'</div>'+
    '<button class="btn primary" id="pb-preview">Recalculate and preview</button><p id="pb-status" role="status"></p>'+
    '<div id="pb-preview-area" hidden><div id="pb-summary"></div><h3>Exact export contents</h3>'+
    '<pre class="policy" id="pb-json" tabindex="0" style="max-height:26rem;overflow-y:auto"></pre>'+
    '<p><label><input id="pb-consent" type="checkbox"> I reviewed the complete file, removed sensitive material and have permission to share it.</label></p>'+
    '<button class="btn primary" id="pb-export" disabled>Export reviewed JSON</button></div></section></div>';

  const root=$('#pb-root',main), el=key=>$('#pb-'+key,root);
  let draft=null, generation=0, checking=0;
  function invalidate() {
    draft=null;
    generation++;
    el('preview-area').hidden=true;
    el('export').disabled=true;
    el('consent').checked=false;
    el('preview').disabled=false;
    for (const key of ['summary','json','status']) el(key).replaceChildren();
  }
  function selectionIsCurrent() {
    return store.project===project && Object.keys(local).every(k=>
      project[k].length===local[k].length && local[k].every((value,i)=>project[k][i]===value));
  }
  const papers=choices(root,'paper',local.papers,r=>short(r?.title,800),invalidate);
  const runs=choices(root,'run',local.runs,labelForRun,invalidate);
  el('protocol').onchange=invalidate;
  for (const key of ['doi',...STATEMENTS]) el(key).oninput=invalidate;
  el('preview').onclick=async()=>{
    invalidate();
    const id=generation;
    el('preview').disabled=true;
    el('status').textContent='Checking selections and replaying saved calculations…';
    try {
      if (!selectionIsCurrent()) throw Error('The project changed. Reopen this page and select the current records.');
      const choice={protocol:el('protocol').value==='' ? -1 : Number(el('protocol').value),
        papers:papers(),doi:el('doi').value,runs:runs(),
        record:Object.fromEntries(STATEMENTS.map(k=>[k,el(k).value]))};
      const bundle=await makeProjectBundle(local,choice);
      if (id!==generation || !root.isConnected) return;
      if (!selectionIsCurrent()) throw Error('The project changed. Reopen this page before exporting.');
      const json=serializeBundle(bundle);
      el('json').textContent=json;
      el('summary').innerHTML=snapshot(bundle);
      wireTables(el('summary'));
      el('preview-area').hidden=false;
      el('status').textContent='Preview ready. Check the entire file before sharing.';
      draft=json;
    } catch (error) {
      if (id===generation) el('status').textContent=error.message;
    } finally {
      if (id===generation) el('preview').disabled=false;
    }
  };
  el('consent').onchange=()=>{el('export').disabled=!(draft && el('consent').checked);};
  el('export').onclick=()=>{
    if (!draft || !el('consent').checked || el('export').disabled) return;
    if (!selectionIsCurrent()) {
      invalidate();
      el('status').textContent='The project changed. Reopen the page to make a new preview.';
      return;
    }
    download('cerebro-project-bundle.json',draft);
  };

  function resetCheck() {
    checking++;
    el('comparison').replaceChildren();
    el('verify-status').textContent='';
  }
  el('expected').oninput=resetCheck;
  el('file').onchange=async()=>{
    resetCheck();
    const file=el('file').files[0], expected=el('expected').value.trim(), id=checking;
    el('file').value='';
    if (!file) return;
    el('verify-status').textContent='Checking file integrity and replaying each run…';
    try {
      if (!file.size || file.size>MAX_BUNDLE_BYTES) throw Error('Choose a nonempty file up to 128 KiB.');
      const verified=await verifyProjectBundle(new Uint8Array(await file.arrayBuffer()),expected);
      if (id!==checking || !root.isConnected) return;
      el('comparison').innerHTML=inspection(verified);
      wireTables(el('comparison'));
      attachBundleProtocol(el('comparison'),verified,expected);
      attachAssessment(el('comparison'),verified,expected,describeRun);
      el('verify-status').textContent='All selected calculations reproduced ('+verified.payload.runs.length+'). '+
        (expected ? 'The separate SHA-256 matches.' : 'No separate SHA-256 supplied. Authorship remains unverified.');
    } catch (error) {
      if (id!==checking || !root.isConnected) return;
      el('comparison').replaceChildren();
      el('verify-status').textContent=error.message || 'Unable to verify this bundle.';
    }
  };
}
