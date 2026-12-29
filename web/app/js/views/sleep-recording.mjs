import { $, table, metric } from '../ui.mjs';
import { lineChart } from '../charts.mjs';
import { bands, channels } from '../../../lib/sleep-epoch.mjs';

export const localPanel=`<section class="card" id="sleep-night"><div class="eyebrow">Local recording · Sleep-EDF Expanded</div>
<h2>Inspect a night of sleep</h2>
<p>Choose a PSG and its matching Hypnogram EDF together from <a href="https://physionet.org/content/sleep-edfx/1.0.0/#files-panel">Sleep Cassette or Sleep Telemetry</a>. Only original pairs pass the checksum check. The browser reads the two files in memory and keeps no copy in your project.</p>
<label class="field">Two EDF files<input id="night-file" type="file" accept=".edf" multiple></label>
<div class="actions"><button class="btn primary" id="night-load" disabled>Verify and open</button><button class="btn" id="night-clear" disabled>Clear recording</button></div>
<p id="night-status" role="status"></p>
<div id="night-controls" hidden>
<div id="night-metrics" class="metrics"></div>
<h3>Technician ratings</h3>
<p id="night-summary" class="small muted"></p>
<div id="night-timeline"></div>
<label class="field">Move through the recording
<input style="width:100%;padding-inline:0;min-width:0" type="range" id="night-cursor" min="1" max="1" value="1" step="1"></label>
<div class="grid2 fc-grid">
<label class="field">Signal<select id="night-lead">${channels.map((x,i)=>`<option value="${i}">${x}</option>`).join('')}</select></label>
<label class="field">First occurrence<select id="night-stage"></select></label></div>
<div class="grid2 fc-grid">
<label class="field">Epoch number<input id="night-index" type="number" min="1" step="1" value="1"></label>
<label class="field">Find a window<select id="night-filter">
<option value="change">Rating changed</option><option value="amplitude">Signal outside limits</option>
<option value="movement">Movement</option><option value="unknown">Unscored</option>
<option value="retained">Retained</option></select></label></div>
<div class="actions">
<button class="btn small" id="night-prev">Previous</button><button class="btn small" id="night-next">Next</button>
<button class="btn small" id="night-back">Previous match</button><button class="btn small" id="night-change">Next stage change</button>
</div>
<p id="night-match" class="small muted"></p>
<p id="night-caption" aria-live="polite"></p>
<div id="night-chart"></div>
<div id="night-spans"></div>
<div id="night-bands"></div>
<p class="small muted">The trace shows all 3,000 calibrated samples in this 30-second epoch. Retention requires a scored stage and a peak-to-peak span of 1–1,000 µV on all three channels. Power uses 14 overlapping four-second windows. Bands include their lower edge and exclude the upper edge. The viewer makes no stage predictions.</p>
</div><p class="small muted">Uses information from <a href="https://doi.org/10.13026/C2X676">Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet</a> under <a href="https://physionet.org/content/sleep-edfx/view-license/1.0.0/">ODC-By 1.0</a>.</p></section>`;

const labels={W:'Wake','1':'Stage 1','2':'Stage 2','3':'Stage 3','4':'Stage 4',R:'REM',M:'Movement','?':'Unscored'};
const summary={retained:'Retained',unknown:'Excluded · unscored',movement:'Excluded · movement',amplitude:'Excluded · signal span'};
const rows=['W','R','1','2','3','4','M','?'];
const elapsed=i=>Math.floor(i/120)+' h '+Math.floor((i%120)/2)+' min'+(i%2?' 30 s':'');

// Use the complete reference clock. Missing labels get an explicit lane and never bridge a gap.
function timeline({labels:ratings,reasons}){
  const x=i=>(1000*i/ratings.length).toFixed(3);
  const y=code=>10+rows.indexOf(code)*22;
  let line='',failures='';
  for(let i=0;i<ratings.length;i++){
    if(i===0 || ratings[i]!==ratings[i-1])line+=(i?'V':'M0 ')+y(ratings[i]);
    if(i+1===ratings.length || ratings[i+1]!==ratings[i])line+='H'+x(i+1);
    if(reasons[i]==='amplitude')failures+='M'+x(i)+' 176H'+x(i+1);
  }
  return `<div style="display:grid;grid-template-columns:5em minmax(0,1fr);gap:8px;align-items:center">
    <div aria-hidden="true" class="small muted">${rows.map(r=>'<div style="height:22px">'+labels[r]+'</div>').join('')}<div style="height:10px"></div></div>
    <svg viewBox="0 0 1000 186" preserveAspectRatio="none" style="width:100%;height:186px;cursor:crosshair"
      role="img" aria-label="Sleep stages across the whole night. The slider below selects an epoch.">
      ${rows.map(r=>'<path d="M0 '+y(r)+'H1000" stroke="var(--line)"/>').join('')}
      <path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <path d="${failures}" stroke="var(--warn)" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      <line id="night-mark" x1="0" x2="0" y1="0" y2="184" stroke="var(--ink)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
    </svg></div>
    <div style="display:flex;justify-content:space-between;padding-left:5.6em" class="small muted">
    <span>Start</span><span>${elapsed(ratings.length)}</span></div>`;
}

export function attachNight(main){
  const get=id=>$('#night-'+id,main);
  const file=get('file'),load=get('load'),clear=get('clear'),status=get('status'),lead=get('lead'),stage=get('stage'),
    index=get('index'),prev=get('prev'),next=get('next'),change=get('change'),controls=get('controls'),
    cursor=get('cursor'),filter=get('filter'),back=get('back');
  let worker=null,ratings=[],reasons=[],position=0,pair='',busy=false;
  const observer=new MutationObserver(()=>{if(!file.isConnected)reset('');});
  function reset(message){
    worker?.terminate();worker=null;observer.disconnect();ratings=[];reasons=[];position=0;pair='';busy=false;
    for(const id of ['chart','bands','caption','stage','metrics','timeline','summary','match','spans'])get(id).replaceChildren();
    controls.hidden=true;lead.value='0';filter.value='change';
    cursor.value=index.value='1';cursor.max=index.max='1';cursor.removeAttribute('aria-valuetext');
    file.disabled=false;load.disabled=file.files.length!==2;clear.disabled=!file.files.length;
    status.textContent=message;
  }
  function updateMatches(){
    const changed=filter.value==='change';
    const matches=[];
    for(let j=0;j<ratings.length;j++){
      if(changed?j>0 && ratings[j-1]!==ratings[j]:reasons[j]===filter.value)matches.push(j);
    }
    const earlier=matches.findLast(j=>j<position),later=matches.find(j=>j>position);
    change.textContent=changed?'Next stage change':'Next match';
    back.disabled=earlier===undefined; change.disabled=later===undefined;
    back.onclick=()=>jump(earlier);change.onclick=()=>jump(later);
    get('match').textContent=matches.length+' matches · '+matches.filter(j=>j<position).length+' earlier · '+
      matches.filter(j=>j>position).length+' later'+(matches.includes(position)?' · Current epoch matches':'');
  }
  function requestRow(){
    if(!worker || busy || !ratings.length)return;
    busy=true;
    worker.postMessage({index:position,channel:Number(lead.value)});
  }
  function jump(i){
    if(!Number.isInteger(i)||i<0||i>=ratings.length){
      index.value=String(position+1);
      status.textContent='Choose an epoch from 1 to '+ratings.length+'.';
      return;
    }
    position=i;cursor.value=index.value=String(i+1);stage.value='';
    cursor.setAttribute('aria-valuetext',elapsed(i)+' · '+labels[ratings[i]]+' · '+summary[reasons[i]]);
    const x=1000*(i+.5)/ratings.length;
    for(const attr of ['x1','x2'])get('mark').setAttribute(attr,String(x));
    prev.disabled=i===0;next.disabled=i===ratings.length-1;
    updateMatches();
    status.textContent=pair;
    for(const id of ['chart','bands','spans'])get(id).replaceChildren();
    get('caption').textContent='Reading signal…';
    requestRow();
  }
  prev.onclick=()=>jump(position-1);next.onclick=()=>jump(position+1);
  cursor.oninput=()=>jump(Number(cursor.value)-1);
  filter.onchange=updateMatches;
  lead.onchange=()=>jump(position);index.onchange=()=>jump(Number(index.value)-1);
  stage.onchange=()=>{if(stage.value)jump(ratings.indexOf(stage.value));};
  clear.onclick=()=>{file.value='';reset('Cleared the local recording.');};
  file.onchange=()=>reset(file.files.length===2?'Ready to verify.':'Select two files from the same night.');
  load.onclick=()=>{
    if(load.disabled)return;
    reset('Checking both SHA-256 digests and all epoch spans…');
    file.disabled=load.disabled=true;clear.disabled=false;
    try{
      const job=worker=new Worker(new URL('../../../lib/sleep-worker.mjs',import.meta.url),{type:'module'});
      observer.observe(main,{childList:true});
      job.onmessageerror=job.onerror=()=>{if(job===worker)reset('Worker unavailable. Use HTTPS or localhost.');};
      job.onmessage=({data})=>{
        if(job!==worker)return;
        if(data.error){reset(data.error);return;}
        if(data.labels){
          ratings=data.labels;reasons=data.reasons;
          cursor.max=index.max=String(ratings.length);
          pair='Verified pair · Sleep '+data.group+' · '+ratings.length+' epochs · 100 Hz · '+data.recordSeconds+' s EDF records';
          stage.add(new Option('Choose stage',''));
          for(const code of new Set(ratings))stage.add(new Option(labels[code],code));
          const t=data.totals;
          get('metrics').innerHTML=metric('Retained',t.retained,'30-second windows')+
            metric('Signal outside limits',t.amplitude,'Scored windows only')+
            metric('Movement',t.movement)+metric('Unscored',t.unknown);
          get('summary').textContent=data.changes+' changes between adjacent ratings, including movement and gaps. '+
            'Ticks below the trace mark scored windows outside signal limits. '+data.trailingSeconds+
            ' seconds omitted after the last complete epoch. Select a point or use the slider.';
          get('timeline').innerHTML=timeline(data);
          const svg=$('svg',get('timeline'));
          svg.onclick=e=>{
            const bounds=svg.getBoundingClientRect();
            jump(Math.max(0,Math.min(ratings.length-1,Math.floor((e.clientX-bounds.left)*ratings.length/bounds.width))));
          };
          controls.hidden=false;
          const start=ratings.findIndex(s=>['1','2','3','4','R'].includes(s));
          jump(Math.max(0,start));return;
        }
        busy=false;
        if(data.index!==position||data.channel!==Number(lead.value)){requestRow();return;}
        const first=position*30,channel=channels[data.channel];
        get('caption').textContent=`Epoch ${position+1} · ${first}–${first+30} s · ${labels[data.label]} · ${summary[data.reason]} · ${channel} span ${data.spans[data.channel].toFixed(2)} µV`;
        get('chart').innerHTML=lineChart([{label:channel,points:Array.from(data.samples,(v,j)=>[j/100,v])}],
          {xLabel:'Seconds within epoch',yLabel:'µV',title:channel+' · calibrated voltage'});
        get('spans').innerHTML=table(['Channel','Span (µV)','Amplitude check'],
          data.spans.map((v,j)=>[channels[j],v.toFixed(3),v>=1-1e-9&&v<=1000+1e-9?'Within limits':'Outside limits']),{numeric:[1]});
        get('bands').innerHTML=table(['Band (Hz)','Power (µV²)','Log₁₀ power','Share'],
          data.bands.map((v,j)=>[bands[j]+'–'+bands[j+1],v.power.toPrecision(6),v.log.toFixed(6),(v.fraction*100).toFixed(4)+'%']),{numeric:[1,2,3]});
      };
      job.postMessage({files:Array.from(file.files)});
    }catch{reset('Unable to start the browser worker.');}
  };
}
