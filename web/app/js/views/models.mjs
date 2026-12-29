import {store} from '../store.mjs';
import { $, $$, esc, icon, pageHead, notice, table, fmt, logRun, download, toast } from '../ui.mjs';
import { installationRecord } from '../../../lib/models/installation.mjs';
import { modelCall, getRegistry, handoff } from '../models.mjs';
import { sha256 } from '../../../lib/science.mjs';
import { toCSV } from '../../../lib/csv.mjs';

const ui = { status: {}, loaded: {}, text: null, strategy: 'first', minScore: 0.5, hidden: new Set(), last: null };
const mb = b => `${(b / 1e6).toFixed(1)} MB`;
// Entity types → five chart colours, grouped by meaning so the highlight is readable.
const FAMILY = [
  [/Disease|Sign_symptom|Outcome|Severity/, 1], [/Medication|Dosage|Administration|Therapeutic/, 2], [/Diagnostic|Lab_value|Clinical_event/, 3],
  [/Biological_structure|Area|Shape|Texture|Color|Mass|Volume|Height|Weight|Distance/, 4],
];
const fam = t => (FAMILY.find(([re]) => re.test(t))?.[1] ?? 5);

function modelCard(m, st) {
  const cacheLabels={verified:'Complete local copy verified',partial:'Partial local copy',empty:'No local model files',
    unknown:'Local availability unknown',rejected:'Cached bytes rejected'};
  const fileLabels={cached:'Local copy verified',hosted:'Server responded, contents unchecked',
    missing:'Absent on server',unavailable:'Availability unknown',rejected:'Local check failed','wrong-size':'Unexpected server size'};
  const status=st ? cacheLabels[st.cache] : 'Checking local files…';
  const active=ui.loaded[m.id];
  const summary='<div class="metrics" data-installation="'+esc(st?.cache||'checking')+'">'+
    '<div class="metric"><span>Local storage</span><strong>'+esc(st?st.verified+' of '+st.count:'…')+'</strong><small>'+esc(status)+'</small></div>'+
    '<div class="metric"><span>Runtime</span><strong>'+(active?'Loaded':'Inactive')+'</strong><small>'+(active?'All loaded files passed verification':'Catalog entry only until loaded')+'</small></div></div>';
  const files = m.files.map(f => '<li><strong>'+esc(f.name)+'</strong> · '+mb(f.bytes)+' · '+esc(fileLabels[st?.files?.[f.name]] || 'Checking…')+
    '<br><code class="review-digest">'+esc(f.sha256)+'</code></li>').join('');
  return `<section class="card" id="card-${m.id}"><div class="eyebrow">${esc(m.task)} · ${esc(m.version)}</div><h2>${esc(m.title)}</h2><p>${esc(m.summary)}</p>${summary}
    <div class="chips"><span class="chip">${esc(m.license)}</span><span class="chip">${m.commercialUse ? 'Registry permits commercial use' : 'Non-commercial licence'}</span><span class="chip">${esc(m.runtime)}</span></div>
    <dl class="kv prose"><dt>Architecture</dt><dd>${esc(m.architecture)}</dd><dt>Source</dt><dd><a href="${esc(m.source.url)}" target="_blank" rel="noopener noreferrer">${esc(m.source.repo)}</a> at <span class="mono">${esc(m.source.revision.slice(0, 7))}</span> (base model ${esc(m.source.baseModel)})</dd>
      <dt>Reported training exposure</dt><dd>${esc(m.trainingData)}</dd><dt>Test overlap</dt><dd>Overlap between pretraining material and a new document is unknown. Keep independent evaluation sources separate.</dd><dt>Evaluation</dt><dd>${esc(m.evaluatedOn)}</dd><dt>Intended use</dt><dd>${esc(m.intendedUse)}</dd><dt>Citation</dt><dd>${esc(m.citation)}</dd></dl>
    <details><summary class="small">Limitations (${m.limitations.length})</summary><ul class="small">${m.limitations.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>
    <h3>File checks</h3><p class="small muted">A catalog entry describes a model. Only a verified local copy can be reused from the model cache. The browser may evict stored files. For offline use, first let the app finish installing and run the model online once. Model checks do not validate the accuracy of extracted entities.</p><ul class="file-list small">${files}</ul>
    <div class="actions" id="load-${m.id}">${ui.loaded[m.id] ? `${icon('check', 14)} Loaded and verified (${Object.entries(ui.loaded[m.id].sources).map(([k, v]) => `${esc(k)} from ${esc(v)}`).join('; ')})` : `<button class="btn primary" data-load="${m.id}">${icon('cube', 16)} Load model</button>`}</div>
    <div class="actions"><button type="button" class="btn small" data-inspect="${m.id}">Check files again</button>
      <button type="button" class="btn small" data-inventory="${m.id}" ${st?'':'disabled'}>Export model inventory</button></div>
    <div class="error" id="err-${m.id}" role="alert"></div></section>`;
}

function pickFile(m) {
  const f = m.files.find(x => x.name.endsWith('.onnx'));
  return `${notice(`The model weights are not hosted on this site. Download <a href="${esc(m.source.url)}/blob/${esc(m.source.revision)}/${esc(f.sourcePath)}" target="_blank" rel="noopener noreferrer">${esc(f.sourcePath)}</a> (${mb(f.bytes)}) from the model's source, then choose it below. Cerebro OS checks its SHA-256 before using it and keeps a verified copy in this browser. Site operators can host the weights with <span class="mono">npm run fetch:models</span>.`)}
    <label class="btn small" for="pick-${m.id}">${icon('upload', 14)} Choose ${esc(f.sourcePath.split('/').pop())}</label><input type="file" id="pick-${m.id}" accept=".onnx" hidden>`;
}

function nerPanel(m) {
  const text = ui.text ?? handoff.text ?? m.example;
  handoff.text = null; ui.text = text;
  return `<section class="card" id="run-${m.id}"><h2>Tag entities</h2><p class="muted small">Paste a case report, abstract or methods section. Text stays in this browser. Long texts are split into windows of up to ${m.tokenizer.maxLength} tokens at word boundaries.</p>
    <label class="field">Text<textarea id="ner-text" rows="7">${esc(text)}</textarea></label>
    <div class="form-grid"><label class="field">Output<select id="ner-strategy"><option value="first" ${ui.strategy === 'first' ? 'selected' : ''}>Whole words (label of the first word piece)</option><option value="simple" ${ui.strategy === 'simple' ? 'selected' : ''}>Word pieces (as tokenised)</option></select></label>
      <label class="field">Minimum score<input id="ner-min" type="number" min="0" max="1" step="0.05" value="${ui.minScore}"></label></div>
    <button class="btn primary" id="ner-go" style="width:100%">Tag entities</button><div class="error" id="ner-err" role="alert"></div><div id="ner-out"></div></section>`;
}

function renderEntities(out, text, res, m) {
  const ents = res.entities.filter(e => e.score >= ui.minScore), types = [...new Set(ents.map(e => e.entity))].sort();
  const shown = ents.filter(e => !ui.hidden.has(e.entity));
  let html = '', at = 0;
  for (const e of shown) { if (e.start < at) continue; html += esc(text.slice(at, e.start)) + `<mark class="ent e${fam(e.entity)}" title="${esc(e.entity)} · ${e.score.toFixed(2)}">${esc(text.slice(e.start, e.end))}<small>${esc(e.entity.replace(/_/g, ' '))}</small></mark>`; at = e.end; }
  html += esc(text.slice(at));
  out.innerHTML = `<div class="eyebrow" style="margin-top:16px">${ents.length} entities · ${res.tokens} tokens in ${res.windows} window${res.windows === 1 ? '' : 's'} · ${res.ms} ms</div>
    <div class="chips">${types.map(t => `<label class="chip"><input type="checkbox" data-type="${esc(t)}" ${ui.hidden.has(t) ? '' : 'checked'}> <i class="sw f${fam(t)}"></i>${esc(t.replace(/_/g, ' '))} (${ents.filter(e => e.entity === t).length})</label>`).join('')}</div>
    <div class="ner-text">${html.replace(/\n/g, '<br>')}</div>
    <details><summary class="small">Entity table</summary>${table(['Type', 'Text', 'Score', 'Start', 'End'], shown.map(e => [esc(e.entity), esc(e.text), fmt(e.score), e.start, e.end]), { numeric: [2, 3, 4] })}</details>
    <p class="method-note">${esc(m.title)} (${esc(m.source.repo)} at ${esc(m.source.revision.slice(0, 7))}; ${esc(m.license)}) on ONNX Runtime Web. Tokenizer, model outputs and grouping are checked against Hugging Face tokenizers, onnxruntime and the transformers pipeline. Candidate entities for a human to check: the model's accuracy has not been measured here.</p>
    <div class="actions"><button class="btn small" id="ner-csv">${icon('download', 14)} Entities (CSV)</button><button class="btn small" id="ner-json">${icon('download', 14)} Run record</button><span class="muted small mono">sha256 ${ui.last.run.inputSha256.slice(0, 16)}…</span></div>`;
  $$('[data-type]', out).forEach(c => c.onchange = () => { c.checked ? ui.hidden.delete(c.dataset.type) : ui.hidden.add(c.dataset.type); renderEntities(out, text, res, m); });
  $('#ner-csv').onclick = () => download('cerebro-entities.csv', toCSV(['type', 'text', 'score', 'start', 'end'], ents.map(e => [e.entity, e.text, e.score.toFixed(4), e.start, e.end])), 'text/csv');
  $('#ner-json').onclick = () => download('cerebro-ner-run.json', JSON.stringify({...ui.last.run, exportedEntities: ui.last.res.entities}, null, 2));
}

function wireNer(m) {
  $('#ner-go').onclick = async () => {
    const err = $('#ner-err'), out = $('#ner-out'), btn = $('#ner-go'), projectId=store.project.id; err.textContent = '';
    try {
      const text = $('#ner-text').value; ui.text = text; ui.strategy = $('#ner-strategy').value; ui.minScore = Math.max(0, Math.min(1, Number($('#ner-min').value) || 0));
      if (!text.trim()) throw Error('Paste some text first.');
      if (text.length > 200000) throw Error('Text is longer than 200,000 characters; split it first.');
      btn.disabled = true; btn.textContent = 'Running…';
      const strategy=ui.strategy;
      const res = await modelCall('run', { model: m.id, text, strategy });
      const weights = m.files.find(f => f.name.endsWith('.onnx')).sha256;
      const run = await logRun('model-inference', { model: m.id, version: m.version, weightsSha256: weights, runtime: m.runtime, strategy, textSha256: await sha256(text), characters: text.length },
        { entities: res.entities.length, byType: Object.fromEntries([...new Set(res.entities.map(e => e.entity))].map(t => [t, res.entities.filter(e => e.entity === t).length])), tokens: res.tokens, windows: res.windows, ms: res.ms },{methodVersion:'onnx-ner-v1',projectId,resultData:res.entities});
      if (!out.isConnected || projectId !== store.project.id) return;
      ui.last = { res, run };
      renderEntities(out, text, res, m);
    } catch (x) { err.textContent = x.message; }
    finally { btn.disabled = false; btn.textContent = 'Tag entities'; }
  };
}

let generation=0;
export async function render(main) {
  const pid=store.project.id;
  if(ui.projectId!==pid){
    ui.projectId=pid;ui.text=null;ui.last=null;ui.hidden.clear();
  }
  if(handoff.text)ui.text=null;
  main.innerHTML=pageHead('Pretrained models','Review and run a local model',
    'Check what is available in this browser and inspect the evaluation evidence before loading a model.')+
    notice('Use only authorized, de-identified text. Have a researcher check each suggested entity. These models cannot support individual care decisions.')+
    '<div class="actions"><button type="button" id="clear-cache" class="btn small">Unload and clear cached models</button>'+
    '<a href="#research-labs/foundation-validation" class="btn small">Review EEG experiments</a></div>'+
    '<p id="model-message" role="status" class="small muted"></p>'+
    '<div id="registry"><div class="loading">Reading the model registry…</div></div>';
  const list=$('#registry',main),message=$('#model-message',main),clear=$('#clear-cache',main);
  const epoch=++generation,live=()=>epoch===generation&&list.isConnected&&store.project.id===pid;
  let reg,ticket=0;
  try {reg=await getRegistry();}
  catch {if(live())list.innerHTML=notice('The model registry could not be read.','warn');return;}
  if(!live())return;
  const guidance='<section class="card"><h2>Before loading</h2>'+
    '<p>Inspect the reported training data and known errors. The supplied biomedical model processes English text. The EEG studies have their own training cohorts and separate evaluation methods.</p>'+
    '<ol class="small"><li>Load the pinned model from this host or choose its registered file on your device.</li>'+
    '<li>The worker verifies the size and SHA-256 of each file. Loading stops if a file fails.</li>'+
    '<li>Inspect the storage check after loading. A successful run can still occur when storage is unavailable.</li>'+
    '<li>Read each suggested span in context. Negation, abbreviations, names with case distinctions and unusual wording can change the meaning.</li></ol>'+
    '<p class="small muted">The model runs locally. Project history keeps summary counts and fingerprints. Explicit entity exports include excerpts of the supplied text.</p>'+
    '<p class="small muted">'+esc(reg.policy)+'</p></section>';
  function wire(m){
    const find=key=>$('[data-'+key+'="'+m.id+'"]',list);
    const b=find('load');
    if(b)b.onclick=()=>load(m);
    find('inspect').onclick=()=>inspect(m);
    find('inventory').onclick=()=>{
      try {download('Cerebro-Model-Inventory.json',JSON.stringify(installationRecord(m,ui.status[m.id]),null,2));}
      catch(e){message.textContent=e.message;}
    };
  }
  function draw() {
    if(!live())return;
    list.innerHTML=reg.models.map(m=>'<div class="split">'+modelCard(m,ui.status[m.id])+'<div>'+
      (ui.loaded[m.id]&&m.task==='token-classification'?nerPanel(m):guidance)+'</div></div>').join('');
    reg.models.forEach(m=>{wire(m);if(ui.loaded[m.id]&&m.task==='token-classification')wireNer(m);});
  }
  async function inspect(m) {
    const seq=ticket;
    try {
      const state=await modelCall('status',{model:m.id});
      if(!live()||seq!==ticket)return;
      if(state.revision!==m.source.revision)throw Error('The model release changed. Reopen the workspace.');
      ui.status[m.id]=state;
      if(!state.loaded&&ui.loaded[m.id]){delete ui.loaded[m.id];draw();return;}
      const card=$('#card-'+m.id,list);
      if(card){card.outerHTML=modelCard(m,state);wire(m);}
      if(state.loaded)message.textContent=state.cache==='verified'?'The model is running. All cached model files passed verification.':'The model is running in memory. Check local storage before closing this tab.';
      if(state.cache==='rejected')message.textContent='A cached file did not pass verification. Clear the cache before loading another copy.';
    } catch(e) {
      if(live()&&seq===ticket)message.textContent=e.message||'Model storage could not be checked.';
    }
  }
  function refresh(){
    ticket++;draw();
    for(const m of reg.models)inspect(m);
  }
  clear.onclick=async()=>{
    ticket++;
    clear.disabled=true;
    try{
      await modelCall('clear');
      ui.loaded={};ui.status={};ui.last=null;ui.text=null;ui.hidden.clear();handoff.text=null;
      if(live()){message.textContent='Unloaded models and cleared the local model cache. Saved run summaries are unchanged.';refresh();}
    }catch{
      ui.loaded={};ui.status={};
      if(live()){message.textContent='Could not confirm removal. Check site storage in this browser.';refresh();}
    }finally{clear.disabled=false;}
  };
  async function load(m,files=null) {
    const seq=++ticket;
    const box=$('#load-'+m.id,list),err=$('#err-'+m.id,list);
    err.textContent=message.textContent='';
    box.textContent='Loading and verifying '+mb(m.files.reduce((s,f)=>s+f.bytes,0))+'…';
    try {
      const r=await modelCall('load',{model:m.id,files},files?Object.values(files):[]);
      if(!live()||seq!==ticket)return;
      ui.loaded[m.id]=r;
      delete ui.status[m.id];
      message.textContent='All loaded files passed verification. Checking the local cache…';
      refresh();
    }catch(e){
      if(!live()||seq!==ticket)return;
      if(e.code==='NOT_HOSTED') {
        box.innerHTML=pickFile(m);
        $('#pick-'+m.id,box).onchange=async event=>{
          const f=event.target.files[0];event.target.value='';
          if(!f)return;
          if(f.size!==m.files.find(q=>q.name==='model.onnx').bytes){err.textContent='Check the registered file size.';return;}
          try{const data=await f.arrayBuffer();if(live()&&seq===ticket)load(m,{'model.onnx':data});}
          catch{err.textContent='The selected file could not be opened.';}
        };
      }else {
        message.textContent=e.message;refresh();
      }
    }
  }
  refresh();
}
