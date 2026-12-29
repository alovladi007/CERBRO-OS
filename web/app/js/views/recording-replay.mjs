import { $, esc, pageHead, metric, table, download, logRun } from '../ui.mjs';
import { store } from '../store.mjs';
import { createEvidence, verifyEvidence } from '../../../lib/replay-evidence.mjs';
import { inspectEdf, readEdfWindow } from '../../../lib/edf-window.mjs';
import { nativeGroups, planWindow, configureReplay, traceDiagnostics, replaySummary } from '../../../lib/decoder-inspection.mjs';
import { mountDecoderStudy } from './decoder-study.mjs';
import { showTraces } from './decoder-traces.mjs';

const fmt=v=>Number(v.toPrecision(7)).toString();
const count=n=>n.toLocaleString('en-US');
const inputLimit=32*1024*1024;
const sample=()=>({origin:'generated-control',channels:['C3','C4'],unit:'µV',
  rows:[[0,0,0],[4,1,1],[8,5,0],[12,4,1],[16,0,0]],
  baseline:{version:'reference',delaySamples:0,weights:[1,0]},
  candidate:{version:'swapped',delaySamples:0,weights:[0,1]},tolerance:1});
const field=(id,label,value,number=false)=>`<label class="field">${label}
  <input type="${number?'number':'text'}" id="decoder-${id}" value="${esc(value)}" ${number?'step="any"':'maxlength="128"'}></label>`;
const weight=(kind,i,value,label)=>`<input id="decoder-${kind}-${i}" aria-label="${label} weight for channel ${i+1}"
    style="min-width:6em;max-width:12em" type="number" step="any" value="${value}">`;

function sourceSummary(handle,groups){
  return `<div class="eyebrow">Local ${handle.format} · ${handle.channels.length} channels</div>
    <h2>Choose an excerpt</h2>
    <p>${fmt(handle.durationSeconds)} s across ${count(handle.records)} records. Only signals with a shared source rate and physical unit can be compared.
    A group uses its native clock. No resampling is applied.</p>
    <label class="field">Rate and unit<select id="decoder-group">${groups.map((group,i)=>
    '<option value="'+i+'">'+fmt(group.hz)+' Hz · '+esc(group.unit)+' · '+group.indices.length+' signals · '+count(group.samples)+' frames</option>').join('')}</select></label>
    <div id="decoder-members" style="max-height:17em;overflow:auto"></div>
    <div class="grid2 fc-grid">${field('offset','First frame offset · starts at 0',0,true)}${field('count','Frames to read',2,true)}</div>
    <p class="small muted" id="decoder-estimate"></p>
    <button class="btn" id="decoder-open">Read selected window</button>
    <p class="small muted">Up to 64 channels, 100,000 frames and 240,000 values. EDF+ checks cover the time origin, the preceding record where present and the selected records. Timing is relative to the first actual sample. Only onsets in inspected timing records are available. Earlier or later event lists can be incomplete. Event text is excluded.</p>`;
}

function form(data,origin) {
  const {channels,rows,baseline,candidate,unit,tolerance}=data;
  const fromFile=origin==='edf';
  const demo=origin==='demo' || data.origin==='generated-control';
  return `<div class="eyebrow">${demo?'Generated control · no device evidence':fromFile?'Selected window · local EDF':'Local JSON · source unconfirmed'}</div>
    <h2>Decoder settings</h2>
    <div class="metrics">${metric('Channels',channels.length,esc(unit))}${metric('Frames',count(rows.length))}
    ${metric('First time',fmt(rows[0][0])+' ms')}${metric('Last time',fmt(rows.at(-1)[0])+' ms')}</div>
    ${fromFile?`<details><summary>Window and layout digests</summary>
      <p>${data.format} records ${data.firstRecord+1}–${data.lastRecord+1} · ${data.clockRecords} record clocks checked · ${data.events.length} event onsets in window</p>
      <p class="small">SHA-256 for this selection and its signal layout only. Unread parts of the file are outside this check.</p>
      <p>Window <code style="overflow-wrap:anywhere">${data.windowSha256}</code></p>
      <p>Layout <code style="overflow-wrap:anywhere">${data.layoutSha256}</code></p></details>`:''}
    <p>Each output is the weighted sum of channel values at the chosen delay. A delay of one frame uses the previous sample.
    ${fromFile?'Both decoders start on the first selected signal. An unchanged comparison is an identity check.':''}</p>
    <div class="grid2 fc-grid">
      <div>${field('ref-name','Reference version',baseline.version)}${field('ref-delay','Reference delay · frames',baseline.delaySamples,true)}</div>
      <div>${field('cand-name','Candidate version',candidate.version)}${field('cand-delay','Candidate delay · frames',candidate.delaySamples,true)}</div>
    </div>
    ${table(['Channel','Reference','Candidate'],channels.map((name,i)=>[
      (i+1)+' · '+esc(name),weight('ref',i,baseline.weights[i],'Reference'),weight('cand',i,candidate.weights[i],'Candidate')]))}
    <div class="actions"><button class="btn small" id="decoder-copy">Copy reference weights and delay</button>
    <button class="btn small" id="decoder-swap" ${channels.length<2?'disabled':''}>Exchange first two candidate weights</button>
    <button class="btn small" id="decoder-reset">Restore loaded settings</button></div>
    <p class="small muted">Changing the settings clears the last comparison. Channel order always follows the loaded data.</p>
    ${field('tolerance','Maximum absolute difference ('+esc(unit)+')',tolerance,true)}
    <button class="btn primary" data-run id="decoder-run">Run comparison</button>
    <p class="small muted">The local history keeps summary counts, errors and fingerprints. Channel names, labels and signal rows stay out of the history.</p>`;
}

function validateDisplay(data){
  if(!data || !Array.isArray(data.channels) || !data.channels.length || data.channels.length>64 ||
     !Array.isArray(data.rows) || data.rows.length<2 || data.rows.length>100000 ||
     [data.unit,...data.channels,data.baseline?.version,data.candidate?.version].some(s=>
       typeof s!=='string' || !s.trim() || s.length>128 || /[\u0000-\u001f\u007f]/u.test(s)))
    throw Error('Check the channel, unit and decoder labels. Use 1–128 printable characters for each.');
  // Exercise all numerical checks and the independent interval calculation before drawing input controls.
  return traceDiagnostics(data);
}

export function render(main){
  main.innerHTML=pageHead('Engineering','Multichannel replay',
    'Compare two linear decoders on the same recording. Inspect where their outputs diverge before accepting a change.')+
    `<section class="card" id="decoder-source">
      <div class="eyebrow">Local files · research and bench testing</div>
      <h2>Open a recording or replay</h2>
      <p>Choose a continuous EDF or EDF+ recording to inspect a range, or load a JSON input or evidence file. Use only data you may process on this device. File contents stay in this browser.</p>
      <label class="field">EDF or replay JSON<input type="file" id="decoder-file" accept=".edf,.json,application/json"></label>
      <div class="actions"><button class="btn" id="decoder-demo">Try a generated channel swap</button>
        <button class="btn" id="decoder-clear">Clear recording</button></div>
      <details style="margin-top:14px"><summary>Paste a JSON input</summary>
        <p>Supply channels, unit and rows with elapsed milliseconds first. Each decoder needs a version, delaySamples and weights in channel order. Set a nonnegative tolerance. Opening replaces the current selection.</p>
        <label class="field">Replay input<textarea rows="8" id="decoder-json" spellcheck="false" autocomplete="off"></textarea></label>
        <div class="actions"><button class="btn" id="decoder-paste">Open JSON</button>
          <button class="btn" id="decoder-example">Insert generated example</button></div>
      </details>
      <p role="status" id="decoder-source-status"></p>
    </section>
    <section class="card" id="decoder-selection" hidden></section>
    <p id="decoder-range-status" role="status"></p>
    <section class="card" id="decoder-settings" hidden></section>
    <p id="decoder-status" role="status"></p>
    <section class="card" id="decoder-results" hidden></section>
    <section class="card" id="decoder-share" hidden>
      <h2>Reproduce this comparison</h2><p class="small">SHA-256 of the replay input</p>
      <code style="overflow-wrap:anywhere" id="decoder-digest"></code>
      <p>The private JSON contains the complete input, including samples, channel names, settings, timing and any extra fields supplied with an imported record. Opening it here recomputes the result. A self-contained digest cannot establish the identity of the source.</p>
      <label><input type="checkbox" id="decoder-permission"> I can store this recording excerpt and its metadata in a private file.</label>
      <div class="actions"><button data-save class="btn" id="decoder-save" disabled>Export reproducible evidence</button></div>
    </section>
    <div id="decoder-study"></div>`;
  const get=id=>$('#decoder-'+id,main);
  void mountDecoderStudy(get('study'));
  const file=get('file'),editor=get('json'),selection=get('selection'),settings=get('settings'),results=get('results');
  const sourceStatus=get('source-status'),rangeStatus=get('range-status'),status=get('status');
  const save=get('save'),permission=get('permission'),share=get('share');
  const project=store.project;
  let token=0,source=null,evidence=null,kind='';
  const current=id=>id===token && file.isConnected && project===store.project;
  function clearResult(){
    token++; evidence=null;
    status.textContent='';results.replaceChildren();results.hidden=true;
    get('digest').textContent='';permission.checked=false;save.disabled=share.hidden=true;
    if(get('run'))get('run').disabled=false;
  }
  function clearInput(){
    clearResult();source=null;kind='';
    rangeStatus.textContent='';
    settings.replaceChildren();settings.hidden=true;
  }
  function clearAll(){
    clearInput();
    selection.oninput=null;selection.replaceChildren();selection.hidden=true;
    file.value='';editor.value='';sourceStatus.textContent='';
  }
  function signal(target,error){
    target.textContent=error.name==='Error'?error.message:'Unable to read this input. Check the file and format.';
  }
  function loadSettings(data,origin){
    validateDisplay(data);
    clearInput();source=data;kind=origin;
    settings.innerHTML=form(data,origin);settings.hidden=false;
    settings.oninput=()=>{clearResult();status.textContent='Settings changed. Run a new comparison.';};
    get('copy').onclick=()=>{
      clearResult();
      source.channels.forEach((_,i)=>get('cand-'+i).value=get('ref-'+i).value);
      get('cand-delay').value=get('ref-delay').value;
      status.textContent='Copied weights and delay. Run a new comparison.';
    };
    get('swap').onclick=()=>{
      clearResult();
      const first=get('cand-0'),second=get('cand-1');
      [first.value,second.value]=[second.value,first.value];
      status.textContent='Candidate weights exchanged. Run a new comparison.';
    };
    get('reset').onclick=()=>loadSettings(source,kind);
    get('run').onclick=async()=>{
      clearResult();
      const id=token;
      get('run').disabled=true;
      status.textContent='Comparing the shared frames…';
      const read=key=>({version:get(key+'-name').value,delaySamples:get(key+'-delay').valueAsNumber,
        weights:source.channels.map((_,i)=>get(key+'-'+i).valueAsNumber)});
      try{
        const input=configureReplay(source,{baseline:read('ref'),candidate:read('cand'),tolerance:get('tolerance').valueAsNumber});
        const record=await createEvidence(input);
        if(current(id))await display(record,id,false);
      }catch(error){if(current(id))signal(status,error);}
      finally{if(current(id))get('run').disabled=false;}
    };
  }
  async function display(record,id,verified){
    const {input,result}=record;
    const trace=traceDiagnostics(input);
    results.hidden=false;
    showTraces(results,input,trace);
    evidence=record;results.hidden=share.hidden=false;
    get('digest').textContent=record.inputSHA256;
    const text=verified?'Input fingerprint matched and replay reproduced the recorded result.':'Comparison complete.';
    status.textContent=text;
    try{
      const saved=await logRun(verified?'recording-replay-verification':'recording-replay',input,replaySummary(result),
        {fingerprintOnly:true,methodVersion:result.method,resultData:result,projectId:project.id});
      if(current(id))status.textContent=text+' '+(saved.persistence==='local'?'Summary saved locally.':'Summary is temporary.');
    }catch{if(current(id))status.textContent=text+' History could not be saved.';}
  }
  async function importJSON(text,id){
    if(new TextEncoder().encode(text).length>inputLimit)throw Error('Replay JSON exceeds 32 MiB.');
    let data;
    try{data=JSON.parse(text);}catch{throw Error('Check the JSON syntax.');}
    const verified=data?.schema?await verifyEvidence(data):null;
    if(!current(id))return;
    loadSettings(verified?verified.input:data,'json');
    if(verified){sourceStatus.textContent='Opened a private replay. Source identity is unconfirmed.';await display(verified,token,true);}
    else sourceStatus.textContent='JSON input ready. Check both configurations before comparing.';
  }
  function windowPanel(handle){
    const groups=nativeGroups(handle);
    if(!groups.length)throw Error('No signal group has a usable sampling rate and unit.');
    selection.innerHTML=sourceSummary(handle,groups);selection.hidden=false;
    const group=get('group'),offset=get('offset'),length=get('count'),open=get('open');
    function spec(){
      const indices=Array.from(selection.querySelectorAll('[name="decoder-select"]:checked'),n=>Number(n.value));
      return planWindow(handle,groups[Number(group.value)],indices,offset.valueAsNumber,length.valueAsNumber);
    }
    function update(){
      clearInput();
      try{
        const w=spec(),hz=groups[Number(group.value)].hz;
        get('estimate').textContent=w.channels.length+' channels · '+count(w.channels.length*w.count)+
          ' values · '+fmt(w.start/hz)+' to '+fmt((w.start+w.count)/hz)+' s, end excluded.';
        open.disabled=false;
      }catch(error){get('estimate').textContent=error.message;open.disabled=true;}
    }
    function list(){
      const g=groups[Number(group.value)];
      get('members').innerHTML=g.indices.map((i,k)=>'<label style="display:block;overflow-wrap:anywhere;padding:4px">'+
        '<input type="checkbox" name="decoder-select" value="'+i+'" '+(k<3?'checked':'')+'> '+(i+1)+' · '+
        esc(handle.channels[i].name)+'</label>').join('');
      offset.value='0';length.value=String(Math.min(g.samples,Math.max(2,Math.round(g.hz*10)),60000));
      update();
    }
    selection.oninput=e=>{if(e.target===group)list();else update();};
    open.onclick=async()=>{
      clearInput();
      const id=token;
      open.disabled=true;
      rangeStatus.textContent='Reading the selected recording window…';
      try{
        const data=await readEdfWindow(handle,spec());
        if(!current(id))return;
        loadSettings(data,'edf');
        rangeStatus.textContent='Selected window loaded. Both decoders start with the same weights and delay.';
        open.disabled=false;
      }catch(error){if(current(id)){signal(rangeStatus,error);open.disabled=false;}}
    };
    list();
  }
  file.onchange=async()=>{
    const chosen=file.files[0];
    if(!chosen)return;
    clearAll();const id=token;
    sourceStatus.textContent='Checking the file…';
    try{
      if(/\.edf$/i.test(chosen.name)){
        const handle=await inspectEdf(chosen);
        if(!current(id))return;
        windowPanel(handle);
        sourceStatus.textContent='Signal layout read. Choose channels and a window below.';
      }else{
        if(chosen.size>inputLimit)throw Error('Replay JSON exceeds 32 MiB.');
        await importJSON(await chosen.text(),id);
      }
    }catch(error){if(current(id))signal(sourceStatus,error);}
  };
  get('demo').onclick=()=>{clearAll();loadSettings(sample(),'demo');sourceStatus.textContent='Generated control with a deliberate channel exchange.';};
  get('clear').onclick=()=>{clearAll();sourceStatus.textContent='Cleared the local input. Previously saved summaries remain in history.';};
  get('example').onclick=()=>{clearAll();editor.value=JSON.stringify(sample(),null,2);};
  get('paste').onclick=async()=>{
    const text=editor.value;clearAll();const id=token;
    try{await importJSON(text,id);}catch(error){if(current(id)){signal(sourceStatus,error);editor.value=text;}}
  };
  permission.onchange=()=>{save.disabled=!(evidence && permission.checked);};
  save.onclick=()=>{
    if(!evidence || !permission.checked || project!==store.project)return;
    const text=JSON.stringify(evidence);
    if(new TextEncoder().encode(text).length>inputLimit){status.textContent='Evidence exceeds the 32 MiB import limit. Choose a shorter window.';return;}
    download('cerebro-replay.json',text);
  };
}
