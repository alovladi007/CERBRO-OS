import { $, table } from '../ui.mjs';
import { lineChart } from '../charts.mjs';
import { bands, channels } from '../../../lib/sleep-epoch.mjs';

export const localPanel=`<section class="card"><div class="eyebrow">Local recording · original Sleep Cassette release</div>
<h2>Inspect a scored 30-second window</h2>
<p>Choose one original PSG and its matching Hypnogram EDF from the <a href="https://physionet.org/content/sleep-edfx/1.0.0/#files-panel">Sleep Cassette folder</a>. Select both together. Only verified public pairs can open. Files and measurements stay in memory on this device.</p>
<label class="field">Two EDF files<input id="night-file" type="file" accept=".edf" multiple></label>
<div class="actions"><button class="btn primary" id="night-load" disabled>Verify and open</button><button class="btn" id="night-clear" disabled>Clear recording</button></div>
<p id="night-status" role="status"></p>
<div id="night-controls" hidden>
<div class="grid2 fc-grid">
<label class="field">Signal<select id="night-lead">${channels.map((x,i)=>`<option value="${i}">${x}</option>`).join('')}</select></label>
<label class="field">Jump to first occurrence<select id="night-stage"></select></label></div>
<label class="field">Epoch number<input id="night-index" type="number" min="1" step="1" value="1"></label>
<div class="actions"><button class="btn" id="night-prev">Previous</button><button class="btn" id="night-next">Next</button><button class="btn" id="night-change">Next stage change</button></div>
<p id="night-caption" aria-live="polite"></p>
<div id="night-chart"></div>
<div id="night-bands"></div>
<p class="small muted">Ratings come from the original technician. The trace shows calibrated samples. Power uses 14 overlapping four-second windows. Bands include their lower edge and exclude the upper edge. The viewer makes no stage predictions.</p>
</div><p class="small muted">Uses information from <a href="https://doi.org/10.13026/C2X676">Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet</a> under <a href="https://physionet.org/content/sleep-edfx/view-license/1.0.0/">ODC-By 1.0</a>.</p></section>`;

const labels={W:'Wake','1':'Stage 1','2':'Stage 2','3':'Stage 3','4':'Stage 4',R:'REM',M:'Movement','?':'Unscored'};

export function attachNight(main){
  const get=id=>$('#night-'+id,main);
  const file=get('file'),load=get('load'),clear=get('clear'),status=get('status'),lead=get('lead'),stage=get('stage'),
    index=get('index'),prev=get('prev'),next=get('next'),change=get('change'),controls=get('controls');
  let worker=null,ratings=[],position=0;
  const observer=new MutationObserver(()=>{if(!file.isConnected)reset('');});
  function reset(message){
    worker?.terminate();worker=null;observer.disconnect();ratings=[];position=0;
    for(const id of ['chart','bands','caption','stage'])get(id).replaceChildren();
    controls.hidden=true;stage.disabled=false;lead.value='0';index.value='1';
    file.disabled=false;load.disabled=file.files.length!==2;clear.disabled=!file.files.length;
    status.textContent=message;
  }
  function jump(i){
    if(!Number.isInteger(i)||i<0||i>=ratings.length){
      index.value=String(position+1);
      status.textContent='Choose an epoch from 1 to '+ratings.length+'.';
      return;
    }
    position=i;index.value=String(i+1);stage.value='';
    prev.disabled=i===0;next.disabled=i===ratings.length-1;
    const transition=ratings.findIndex((s,k)=>k>i && s!==ratings[i]);
    change.disabled=transition===-1;change.onclick=()=>jump(transition);
    status.textContent='Verified pair · '+ratings.length+' epochs · 100 Hz';
    worker.postMessage({index:i,channel:Number(lead.value)});
  }
  prev.onclick=()=>jump(position-1);next.onclick=()=>jump(position+1);
  lead.onchange=()=>jump(position);index.onchange=()=>jump(Number(index.value)-1);
  stage.onchange=()=>{if(stage.value)jump(ratings.indexOf(stage.value));};
  clear.onclick=()=>{file.value='';reset('Cleared the local recording.');};
  file.onchange=()=>reset(file.files.length===2?'Ready to verify.':'Select two files from the same night.');
  load.onclick=()=>{
    if(load.disabled)return;
    reset('Checking both SHA-256 digests…');
    file.disabled=load.disabled=true;clear.disabled=false;
    try{
      const job=worker=new Worker(new URL('../../../lib/sleep-worker.mjs',import.meta.url),{type:'module'});
      observer.observe(main,{childList:true});
      job.onmessageerror=job.onerror=()=>{if(job===worker)reset('Worker unavailable. Use HTTPS or localhost.');};
      job.onmessage=({data})=>{
        if(job!==worker)return;
        if(data.error){reset(data.error);return;}
        if(data.labels){
          ratings=data.labels;
          stage.add(new Option('Choose stage',''));
          for(const code of new Set(ratings))stage.add(new Option(labels[code],code));
          controls.hidden=false;
          const start=ratings.findIndex(s=>['1','2','3','4','R'].includes(s));
          jump(Math.max(0,start));return;
        }
        if(data.index!==position||data.channel!==Number(lead.value))return;
        const first=position*30,channel=channels[data.channel];
        get('caption').textContent=`Epoch ${position+1} · ${first}–${first+30} s · ${labels[data.label]} · ${data.retained?'Retained':'Excluded'} · ${channel} span ${data.spans[data.channel].toFixed(2)} µV`;
        get('chart').innerHTML=lineChart([{label:channel,points:Array.from(data.samples,(v,j)=>[j/100,v])}],
          {xLabel:'Seconds within epoch',yLabel:'µV',title:channel+' · calibrated voltage'});
        get('bands').innerHTML=table(['Band (Hz)','Power (µV²)','Log₁₀ power','Share'],
          data.bands.map((v,j)=>[bands[j]+'–'+bands[j+1],v.power.toPrecision(6),v.log.toFixed(6),(v.fraction*100).toFixed(4)+'%']),{numeric:[1,2,3]});
      };
      job.postMessage({files:Array.from(file.files)});
    }catch{reset('Unable to start the browser worker.');}
  };
}
