import { $, pageHead, metric, table, logRun } from '../ui.mjs';
import { store } from '../store.mjs';
import { readMriReceipt, mriInput, MRI_TOOL, MRI_VERSION } from '../../../lib/mri-quality.mjs';

const fmt=n=>n.toLocaleString('en-US');
const pct=(k,n)=>(100*k/n).toFixed(1)+'%';
const fingerprint=hash=>'<code style="overflow-wrap:anywhere">'+hash+'</code>';

function show(row) {
  const c=row.counts, total=c.inputFrames;
  const ledger=[
    ['Original exclusions',c.sourceRejected,'Initial frames, motion or signal changes'],
    ['Extra guard',c.extraGuard,'Close to a rejected frame'],
    ['Run boundaries',c.edge,'Required times outside this acquisition'],
    ['Missing support',c.unsupported,'A required neighbor was unavailable'],
    ['Retained',c.retained,'Used in the matched analyses']
  ];
  const colors=['#b24e36','#c88525','#8968ab','#5384ae','#158578'];
  const bar=ledger.map(([,n],i)=>'<span style="width:'+100*n/total+'%;background:'+colors[i]+'"></span>').join('');
  return '<h2>Frame accounting</h2><div class="metrics">'+
    metric('Retained',pct(c.retained,total),fmt(c.retained)+' of '+fmt(total)+' frames')+
    metric('Regions',fmt(c.regions),'Same support in both reports')+
    metric('Residual degrees of freedom',fmt(c.residualDf),fmt(c.columns)+' fitted columns')+'</div>'+
    '<div aria-hidden="true" style="display:flex;height:12px;overflow:hidden;border-radius:4px;margin:20px 0">'+bar+'</div>'+
    table(['Disposition','Frames','Share','Interpretation'],ledger.map(([label,n,note],i)=>[
      '<span aria-hidden="true" style="color:'+colors[i]+'">■</span> '+label,fmt(n),pct(n,total),note]),{numeric:[1,2]})+
    '<p>'+fmt(c.adjacentPairs)+' adjacent frame pairs remained. The calculation excludes pairs that cross a gap.</p>'+
    '<details><summary>Compare local records</summary><p>Source commitment<br>'+fingerprint(row.source)+
    '</p><p>Verification record<br>'+fingerprint(row.verification)+'</p><p>Summary SHA-256<br>'+fingerprint(row.sha256)+
    '</p><p>Compare these values with a fresh verification in the private directory. A matching summary alone cannot establish authorship or permission.</p></details>';
}

export function renderMriReview(main) {
  const project=store.project;
  main.innerHTML=pageHead('Research / Multimodal brain research','MRI quality review',
    'Inspect frame exclusions and regional support after local registration and slice timing checks.',
    '<a class="btn" href="#overview/plan">Study plans</a><a class="btn" href="#research-labs/session-review">Repeat scans</a>')+
    `<div id="mq-review" class="stack">
      <section class="card">
        <h2>Review a private verification</h2>
        <p>Use the small quality record from the local MRI operator. Keep the scans, private anchor, source review and complete reports in the approved directory.</p>
        <label class="field">Quality receipt · JSON up to 1 KiB<input id="mq-file" type="file" accept=".json,application/json"></label>
        <p id="mq-status" role="status" aria-live="polite">Waiting for a quality receipt. This page performs no upload.</p>
        <div class="actions"><button class="btn" id="mq-clear">Clear selection</button></div>
      </section>
      <section class="card" id="mq-panel" hidden>
        <div id="mq-result"></div>
        <p class="small muted">Saving keeps the two commitments, quality counts and summary fingerprint in run history. Local backups include them. These counts may be sensitive. Team sync excludes run history.</p>
        <div class="actions"><button id="mq-save" class="btn primary" disabled>Save quality run</button><a class="btn" href="#overview/plan">Link to a study plan</a></div>
      </section>
      <section class="card"><h2>Prepare the two records</h2>
        <ol>
          <li>In the approved private directory, use <code>fmri_receipt.py bind</code> to bind the reviewed motion protocol, input images, timing sidecar and source review. Retain the private anchor there.</li>
          <li>In <a href="#overview/plan">Study plans</a>, choose <strong>Private MRI</strong> and select only the small source receipt. Freeze it with the intended protocol before analysis.</li>
          <li>Run the two private stages. Use <code>fmri_receipt.py verify</code> to reproduce both reports and compare their exact bytes. Bring only its quality receipt to this page.</li>
        </ol>
        <p>The browser checks the receipt format, summary fingerprint and counts. It cannot inspect the original scans, authenticate the operator or grant clearance for research.</p>
      </section>
    </div>`;
  const root=$('#mq-review',main), el=id=>$('#mq-'+id,root);
  const status=el('status'),save=el('save'),input=el('file'),panel=el('panel'),result=el('result');
  let sequence=0, current;
  const clear=()=>{
    sequence++;
    input.value='';
    current=null;
    save.disabled=true;
    panel.hidden=true;
    result.replaceChildren();
    status.textContent='Selection cleared. Saved runs are unchanged.';
  };
  el('clear').onclick=clear;
  const live=id=>id===sequence && root.isConnected && project===store.project;
  input.onchange=async()=>{
    const file=input.files[0];
    clear();
    if (!file) return;
    const id=sequence;
    status.textContent='Checking the summary and frame totals…';
    try {
      const data=await readMriReceipt(file,'quality');
      if (!live(id)) return;
      current=data;
      result.innerHTML=show(data);
      panel.hidden=false;
      save.disabled=false;
      status.textContent='Summary fingerprint and counts agree. The receipt has not been saved.';
    } catch {
      if(live(id)) status.textContent='Check failed. Use the unchanged quality receipt. No run was saved.';
    }
  };
  save.onclick=async()=>{
    const id=sequence;
    if (!current || save.disabled || !live(id)) return;
    save.disabled=true;
    input.disabled=true;
    el('clear').disabled=true;
    try {
      const run=await logRun(MRI_TOOL,mriInput(current),current,{projectId:project.id,methodVersion:MRI_VERSION});
      if(live(id)) status.textContent=run.persistence==='local'?'Quality run saved locally. Match it with your MRI study plan.':
        run.persistence==='memory-only'?'Saved in memory only. Back up this workspace before leaving.':'Project unavailable. No run added.';
    } catch {
      if(live(id)) status.textContent='Save failed. Check run history before retrying.';
    } finally {
      input.disabled=false;
      el('clear').disabled=false;
    }
  };
}
