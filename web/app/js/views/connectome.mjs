import { $, download, esc, metric, notice, pageHead, table } from '../ui.mjs';
import { evidence as e } from '../../../lib/connectome-evidence.mjs';
import { edge, neighbours } from '../../../lib/connectivity.mjs';

const option = (value,label) => `<option value="${esc(value)}">${esc(label)}</option>`;
const field = (id,name,body) => `<label class="field">${name}<select id="${id}">${body}</select></label>`;
const percent = v=>(100*v).toFixed(2)+'%';
const sites=['1.5 T · 64 channels','3 T · 64 channels','7 T · 64 channels','3 T · 256 channels'];
const measures={cohi:'Imaginary coherency',hilb_Ortho:'Orthogonalized envelope correlation',hilb_noOrtho:'Envelope correlation'};
const label = v=>v.replaceAll('_',' ');
const full = e.studies['desikan-full'];

function matrix(root,labels,values,description,scale,initial=[0,1]) {
  const options=labels.map((v,i)=>option(i,label(v))).join('');
  root.innerHTML=`<div class="grid2 fc-grid">
    <div><canvas class="fc-map" role="img" aria-label="${esc(description)}. Rows and columns are regions in atlas order. Use selectors to inspect a connection."></canvas>
      <div class="fc-key"></div><p class="small muted">Select a cell or use the two region menus. Gray squares mark the diagonal. The scale is specific to this measure.</p></div>
    <div><div class="eyebrow">${esc(description)}</div>
      ${field('fc-from','Region A',options)}${field('fc-to','Region B',options)}
      <div class="fc-readout" aria-live="polite"></div>
      <h3>Strongest connections from A</h3><p class="small muted">Ranked by absolute value</p>
      <div class="fc-ranks"></div></div></div>`;
  const canvas=$('canvas',root), c=canvas.getContext('2d'), n=labels.length;
  const a=$('#fc-from',root), b=$('#fc-to',root);
  const [low,high]=scale;
  const color=v=>{
    const t=Math.min(1,Math.max(0,low>=0?(v-low)/(high-low):Math.abs(v)/(v<0?-low:high)));
    const dark=v<0?[152,68,22]:[19,78,77];
    return 'rgb('+[248,245,231].map((x,i)=>Math.round(x+(dark[i]-x)*t)).join(',')+')';
  };
  const cell=Math.max(5,Math.floor(900/n));
  canvas.width=canvas.height=n*cell;
  const frame=document.createElement('canvas');
  frame.width=frame.height=n*cell;
  const ctx=frame.getContext('2d');
  for(let i=0;i<n;i++) for(let j=0;j<n;j++) {
    ctx.fillStyle=i===j?'#9a9994':color(values[edge(n,i,j)]);
    ctx.fillRect(j*cell,i*cell,cell,cell);
  }
  $('.fc-key',root).innerHTML=[low,low<0?0:(high+low)/2,high].map(v=>
    `<span><i style="background:${color(v)}"></i>${v.toFixed(3)}</span>`).join('');
  function select(i,j) {
    a.value=String(i); b.value=String(j);
    c.drawImage(frame,0,0);
    c.strokeStyle='#17201b'; c.lineWidth=2;
    c.strokeRect(j*cell+1,1,cell-2,n*cell-2);
    c.strokeRect(1,i*cell+1,n*cell-2,cell-2);
    c.strokeStyle='#fbbe4b'; c.strokeRect(j*cell,i*cell,cell,cell);
    const value=i===j?'Choose different regions':values[edge(n,i,j)].toFixed(5);
    $('.fc-readout',root).textContent=value;
    $('.fc-ranks',root).innerHTML=neighbours(labels,values,i).slice(0,5).map(row=>
      `<button type="button" data-col="${row.j}"><span>${esc(label(row.label))}</span><b>${row.value.toFixed(4)}</b></button>`).join('');
  }
  $('.fc-ranks',root).onclick=event=>{
    const row=event.target.closest('[data-col]');
    if(row) select(+a.value,+row.dataset.col);
  };
  a.onchange=b.onchange=()=>select(+a.value,+b.value);
  canvas.onclick=event=>{
    const rect=canvas.getBoundingClientRect();
    const cellAt=t=>Math.min(n-1,Math.max(0,Math.floor(n*t)));
    select(cellAt((event.clientY-rect.top)/rect.height),cellAt((event.clientX-rect.left)/rect.width));
  };
  select(...initial);
}

function attachLocal(main) {
  const get=id=>$('#local-'+id,main);
  const file=get('file'), run=get('run'), reset=get('clear'), status=get('status'), results=get('results');
  let worker;
  const observer=new MutationObserver(()=>{if(!file.isConnected) close();});
  function close(){
    worker?.terminate();
    observer.disconnect();
    worker=null;
    file.disabled=false;
    run.disabled=!file.files.length;
  }
  function clear(){
    close(); results.replaceChildren(); status.textContent='';
  }
  file.onchange=clear;
  reset.onclick=()=>{file.value='';clear();status.textContent='Cleared from this view.';};
  run.onclick=()=>{
    clear();
    if(!file.files.length) return;
    file.disabled=run.disabled=true;
    status.textContent='Computing regional correlations on this device…';
    try {
      const job=worker=new Worker(new URL('../../../lib/connectivity-worker.mjs',import.meta.url),{type:'module'});
      observer.observe(main,{childList:true});
      job.onerror=job.onmessageerror=()=>{if(worker===job){close();status.textContent='Unable to run the local worker.';}};
      job.onmessage=({data})=>{
        if(worker!==job)return;
        close();
        if(data.error){status.textContent=data.error;return;}
        const r=data.result;
        status.textContent=`Used ${r.retained} of ${r.frames} frames across ${r.labels.length} regions.`;
        results.innerHTML=`<div class="metrics">${metric('Frames by half',r.halves.join(' / '))}
        ${metric('Residual degrees of freedom',r.residualDf)}
        ${metric('Mean absolute change',r.meanAbsoluteChange.toFixed(4),'Between halves')}</div>
        ${field('local-period','Time range',option('values','Complete series')+option('first','First half')+option('second','Second half'))}
        <div id="local-map"></div><button class="btn" id="local-export">Export private correlations</button>
        <p class="small muted">The export contains region names, correlations, input fingerprint and processing details. Keep it private.</p>`;
        const update=()=>matrix(get('map'),r.labels,r[get('period').value],'Residual Pearson correlation',[-1,1]);
        get('period').onchange=update;update();
        get('export').onclick=()=>download('Cerebro-Private-Connectivity.json',JSON.stringify(r,null,2));
      };
      job.postMessage(file.files[0]);
    } catch {close();status.textContent='Use HTTPS or localhost with module workers.';}
  };
}

export function renderConnectome(main){
  const primary=full.measures.cohi.forward.overall;
  main.innerHTML=pageHead('Research / Simultaneous EEG and fMRI','Functional connectivity',
    'Explore connections across two cortical atlases and test how well EEG predicts fMRI at a new imaging center.')
    + '<p><a href="#research-labs">All laboratories</a> · <a href="#research-labs/eeg-transfer">EEG transfer</a></p>'
    + `<section class="card"><div class="eyebrow">72 people · 121 sessions · 4 imaging centers</div>
    <h2>Group connectivity atlas</h2><p>Each cell links two cortical regions. Sessions are averaged within people, people within centers, and the four centers receive equal weight.</p>
    <div class="grid2">${field('fc-atlas','Parcellation',option('desikan','Desikan · 68 regions')+option('destrieux','Destrieux · 148 regions'))}
    ${field('fc-signal','Measure',option('fmri','fMRI connectivity')+option('alpha','EEG · alpha imaginary coherency'))}</div>
    <div id="fc-atlas-map"></div></section>
    <section class="card"><div class="eyebrow">Primary analysis · Desikan · full sessions</div>
    <h2>The training average predicted fMRI better</h2>
    <div class="metrics">${metric('Model error',primary.mse.toFixed(5),'Mean squared error')}
    ${metric('Training average error',primary.baseline.toFixed(5))}
    ${metric('Increase in error',percent(-primary.gain),'95% interval '+[...full.bootstrap95].reverse().map(v=>percent(-v)).join(' to '))}</div>
    <p>The five-band EEG model had higher error at every held-out center. Shuffling the EEG and fMRI pairings within each center produced an equal or better score in ${full.permutation.tail.toLocaleString('en-US')} of 99,999 draws (p = ${full.permutation.p}).</p>
    <p class="small muted">Each center was tested once after fitting on the other three. The interval resamples people within centers with predictions fixed. Four centers limit generalization.</p></section>
    <section class="card"><h2>Compare held-out centers</h2>
    <div class="grid2">${field('fc-study','Atlas and recording length',Object.keys(e.studies).map(k=>option(k,k.replace('-full',' · full sessions').replace('-short',' · 298.5 seconds'))).join(''))}
    ${field('fc-direction','Predict',option('forward','fMRI from five-band EEG')+option('reverse','Five-band EEG from fMRI'))}</div>
    ${field('fc-method','EEG connectivity','')}<div id="fc-detail" aria-live="polite"></div>
    <p>Gain measures the reduction in mean squared error relative to the training average. Negative values mean worse predictions. The wrong-pair comparison uses all other people at the same test center.</p>
    <p class="small muted">Compare gains within one target. Absolute errors across modalities use different scales. Alternate measures and durations are exploratory.</p></section>
    <section class="card"><div class="eyebrow">Local analysis · Preprocessed time series</div><h2>Analyze your own regions</h2>
    <p>Use a UTF-8 CSV or TSV with one frame per line and 3–160 numeric columns named like <code>roi_V1</code>. Add up to 24 columns like <code>confound_motion</code> and an optional <code>keep</code> column (1 to include, 0 to censor). Use at most 5,000 frames and 8 MiB.</p>
    <p>Each half needs at least 20 retained frames. The worker removes an intercept, linear trend and supplied confounds separately for the full series and each half. Split-half differences describe variability within this scan.</p>
    ${notice('Use authorized, de-identified research data only. Files and results stay in this tab unless you export. No clinical interpretation.','warn')}
    <label class="field">Regional time series<input type="file" id="local-file" accept=".csv,.tsv,.txt"></label>
    <div class="row"><button class="btn primary" id="local-run" disabled>Compute correlations</button><button class="btn" id="local-clear">Cancel or clear</button></div>
    <p role="status" id="local-status"></p><div id="local-results"></div></section>
    <section class="card"><h2>Data and reproducibility</h2>
    <p>New group averages and analyses of <a href="https://doi.org/10.5281/zenodo.3905103">Wirsich et al., Zenodo v1</a>, <a href="${e.licenseUrl}">CC BY 4.0</a>. See the <a href="https://doi.org/10.1016/j.neuroimage.2021.117864">source paper</a>. The atlas uses published connectivity estimates. This study did not reprocess raw scans.</p>
    <button class="btn" id="fc-export">Export group results</button></section>`;
  const get=id=>$('#fc-'+id,main);
  function atlas(){
    const data=e.studies[get('atlas').value+'-full'].atlas;
    const key=get('signal').value;
    const prior=[$('#fc-from',main),$('#fc-to',main)].map(a=>a?+a.value:0);
    matrix(get('atlas-map'),data.labels,data[key],get('signal').selectedOptions[0].text,
      key==='fmri'?[-.75,.75]:[.025,.105],prior[0]!==prior[1]&&Math.max(...prior)<data.labels.length?prior:[0,data.labels.length/2]);
  }
  function detail(){
    const study=e.studies[get('study').value], m=study.measures[get('method').value], result=m[get('direction').value];
    const row=(name,r)=>[name,r.mse.toFixed(5),r.baseline.toFixed(5),percent(r.gain),percent(r.pairingGain),r.correlation.toFixed(3),r.baselineCorrelation.toFixed(3)];
    get('detail').innerHTML=table(['Center','Model MSE','Mean MSE','Gain vs mean','Gain vs wrong pair','Model r','Mean r'],
      [...result.sites.map((r,i)=>row(sites[i]+' · n='+Object.values(e.sites)[i],r)),row('Equal center weights',result.overall)],{numeric:[1,2,3,4,5,6]})
      +(get('direction').value==='forward'?'<h3>One EEG band at a time</h3>'+table(['Band','Model error','Gain vs mean'],
        m.bands.map((r,i)=>[e.bands[i],r.mse.toFixed(5),percent(r.gain)]),{numeric:[1,2]}):'');
  }
  get('study').onchange=()=>{
    const methods=Object.keys(e.studies[get('study').value].measures);
    const prev=get('method').value;
    get('method').innerHTML=methods.map(k=>option(k,measures[k])).join('');
    if(methods.includes(prev))get('method').value=prev;
    detail();
  };
  get('direction').onchange=get('method').onchange=detail;
  get('atlas').onchange=get('signal').onchange=atlas;
  get('export').onclick=()=>download('Cerebro-Connectomes.json',JSON.stringify(e,null,2));
  get('study').onchange();atlas();attachLocal(main);
}
