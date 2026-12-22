import {centersPanel,wireCenters} from './atlas-centers.mjs';
import {robustnessPanel,wireRobustness} from './atlas-robustness.mjs';
import { $,pageHead,metric,table,esc,download,notice } from '../ui.mjs';
import { evidence as maps } from '../../../lib/connectome-evidence.mjs';
import { evidence } from '../../../lib/atlas-alignment-evidence.mjs';
import { layout,project,classes,protocol } from '../../../lib/atlas-alignment.mjs';

const f=v=>v.toFixed(4);
const label=x=>esc(x.replaceAll('_',' '));
const options=items=>items.map((text,i)=>'<option value="'+i+'">'+label(text)+'</option>').join('');
const span=xs=>f(Math.min(...xs))+' to '+f(Math.max(...xs));
const colors=['#236d8a','#a85b2e','#9551a0','#547957'];

function scatter(main,atlas) {
  const get=id=>$('#align-'+id,main),canvas=get('map');
  const mode=get('mode'),filter=get('class'),index=get('edge');
  const ix=layout(atlas.labels.length/2);
  const x=project(atlas.alpha,ix),y=project(atlas.fmri,ix);
  const frame=document.createElement('canvas');
  frame.width=canvas.width;frame.height=canvas.height;
  const ctx=frame.getContext('2d'),screen=canvas.getContext('2d');
  const width=canvas.width,height=canvas.height,margin=80;
  let visible=[],points=[];
  function select(){
    const k=visible[Number(index.value)-1];
    const [a,b]=points[k];
    screen.drawImage(frame,0,0);
    screen.beginPath();screen.arc(a,b,11,0,Math.PI*2);
    screen.lineWidth=5;screen.strokeStyle='white';screen.stroke();
    screen.lineWidth=3;screen.strokeStyle='#171816';screen.stroke();
    get('selected').innerHTML='<strong>'+label(atlas.labels[ix.from[k]])+' · '+label(atlas.labels[ix.to[k]])+'</strong>'+
      '<p>'+classes[ix.kind[k]]+' · Connection '+number(index.value)+' of '+number(visible.length)+'</p>'+
      '<p>Original alpha EEG '+f(atlas.alpha[k])+' · fMRI '+f(atlas.fmri[k])+
      '. Adjusted unit vectors '+f(x.residual[k])+' and '+f(y.residual[k])+'.</p>';
  }
  function number(n){return Number(n).toLocaleString('en-US');}
  function draw(){
    const adjusted=mode.value==='adjusted';
    const xs=adjusted?x.residual:atlas.alpha,ys=adjusted?y.residual:atlas.fmri;
    const xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);
    const X=t=>margin+(width-margin-40)*(t-xmin)/(xmax-xmin);
    const Y=t=>height-margin-(height-margin-35)*(t-ymin)/(ymax-ymin);
    ctx.fillStyle='#fcfcfa';ctx.fillRect(0,0,width,height);
    ctx.fillStyle='#404745';ctx.font='17px sans-serif';ctx.lineWidth=1;
    for(let i=0;i<=4;i++){
      const vx=xmin+i*(xmax-xmin)/4,vy=ymin+i*(ymax-ymin)/4;
      ctx.strokeStyle='#dce2df';ctx.beginPath();
      ctx.moveTo(X(vx),35);ctx.lineTo(X(vx),height-margin);
      ctx.moveTo(margin,Y(vy));ctx.lineTo(width-40,Y(vy));ctx.stroke();
      ctx.textAlign='center';ctx.fillText(vx.toFixed(3),X(vx),height-margin+28);
      ctx.textAlign='right';ctx.fillText(vy.toFixed(3),margin-10,Y(vy)+6);
    }
    ctx.textAlign='center';ctx.font='600 17px sans-serif';
    ctx.fillText(adjusted?'Adjusted alpha EEG':'Alpha EEG · imaginary coherency',width/2,height-15);
    ctx.textAlign='left';ctx.fillText(adjusted?'Adjusted fMRI':'fMRI connectivity',margin,22);
    visible=[];points=[];
    // Draw homologues last to keep the small class visible.
    for(const kind of [3,0,1,2]){
      if(filter.value!=='all' && Number(filter.value)!==kind)continue;
      ctx.fillStyle=colors[kind];ctx.globalAlpha=kind===2?.9:atlas.labels.length>100?.32:.56;
      for(let k=0;k<ix.edges;k++)if(ix.kind[k]===kind){
        const a=X(xs[k]),b=Y(ys[k]);points[k]=[a,b];visible.push(k);
        ctx.beginPath();ctx.arc(a,b,kind===2?5:3,0,Math.PI*2);ctx.fill();
      }
    }
    ctx.globalAlpha=1;
    visible.sort((a,b)=>a-b);
    index.max=String(visible.length);index.value='1';select();
  }
  canvas.onclick=event=>{
    const rect=canvas.getBoundingClientRect();
    const x0=(event.clientX-rect.left)*width/rect.width,y0=(event.clientY-rect.top)*height/rect.height;
    let best=Infinity,pos=0;
    visible.forEach((k,i)=>{
      const [a,b]=points[k],d=(a-x0)**2+(b-y0)**2;
      if(d<best){best=d;pos=i;}
    });
    index.value=String(pos+1);select();
  };
  filter.onchange=mode.onchange=draw;index.oninput=select;draw();
}

export function renderAlignment(main) {
  main.innerHTML=pageHead('Research / EEG and fMRI','Do the group maps align?',
    'Compare alpha EEG and fMRI connections between the same cortical regions in 72 participants across four imaging centers.',
    '<a class="btn" href="#research-labs/connectome">Connectivity atlas</a>')+
    `<section class="card"><div class="eyebrow">Group means · exploratory analysis</div>
      <label class="field">Cortical atlas<select id="align-atlas"><option value="desikan">Desikan · 68 regions</option><option value="destrieux">Destrieux · 148 regions</option></select></label>
      <div id="align-summary" aria-live="polite"></div>
      ${notice('Connections in the group averages line up. The individual prediction model still had higher error than the training average at each center. The two analyses answer different questions.','warn')}
    </section>
    <section class="card"><h2>Explore individual connections</h2>
      <p>Each point represents a pair of regions. Select a point or move the connection slider to read the values. The filters affect this plot only.</p>
      <div class="grid2">
        <label class="field">Values<select id="align-mode"><option value="raw">Original maps</option><option value="adjusted">Adjusted unit vectors</option></select></label>
        <label class="field">Connections<select id="align-class"><option value="all">All connections</option>${options(classes)}</select></label>
      </div>
      <div class="align-key">${classes.map((name,i)=>'<span><i style="background:'+colors[i]+'"></i>'+name+'</span>').join('')}</div>
      <div class="align-frame"><canvas width="910" height="462" id="align-map" role="img" aria-label="Scatter plot of alpha EEG against fMRI. Use the connection slider to inspect regional values."></canvas></div>
      <label class="field">Connection in atlas order<input id="align-edge" type="range" min="1" step="1" value="1"></label>
      <div id="align-selected" role="status"></div>
      <details><summary>What did the adjustment remove?</summary>
        <p>We fit each map separately, allowing for the average strength of every region and the four connection classes. Homologous connections join matching regions on opposite sides. We scale the remaining values so the sum of their squares is one.</p><div id="align-means"></div>
      </details>
    </section>
    <section class="card"><h2>Does the result depend on one pair of regions?</h2>
      <p>Remove one matching left and right region, drop all their connections and fit the adjustment again. The range across omissions measures sensitivity to those regions.</p>
      <label class="field">Omit both sides<select id="align-omit"></select></label><div id="align-impact" aria-live="polite"></div>
    </section>
    ${centersPanel}
    ${robustnessPanel}
    <section class="card"><h2>What happens when region names are shuffled?</h2>
      <p>Each shuffle reassigns the EEG regions while keeping the two hemispheres paired. The fMRI map stays fixed. We count absolute correlations at least as large as the observed value.</p>
      <div id="align-null"></div>
      <p>The shuffles preserve left–right pairing but change anatomical distances and spatial patterns. Nearby regions can be similar. This reference distribution cannot establish population significance, biological causation or individual predictive power. Both atlases use the same participants.</p>
      <div class="actions"><button id="align-run" class="btn primary">Replay 9,999 shuffles</button><button class="btn" id="align-cancel" disabled>Cancel</button>
        <button class="btn" id="align-save">Export both atlases</button></div>
      <progress id="align-progress" value="0" max="9999" aria-label="Local shuffles completed"></progress>
      <p id="align-status" role="status"></p>
      <p class="small muted">Local replay checks the original group map, every omitted pair and the first 9,999 shuffles. The full run uses 999,999 shuffles per atlas. Each tail fraction adds one to the count and the number of draws.</p>
      <p>Derived from <a href="https://doi.org/10.5281/zenodo.3905103">Wirsich et al., Zenodo v1</a> under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. <a href="https://github.com/alovladi007/CERBRO-OS/blob/${protocol}/docs/ATLAS-ALIGNMENT-PROTOCOL.md">Analysis plan</a></p>
    </section>`;
  const get=id=>$('#align-'+id,main),atlas=get('atlas'),run=get('run'),cancel=get('cancel');
  const progress=get('progress'),status=get('status'),omit=get('omit');
  const refreshCenters=wireCenters(get);
  const refreshRobustness=wireRobustness(get);
  let job;
  const observer=new MutationObserver(()=>{if(!atlas.isConnected)stop('');});
  function stop(text){
    job?.terminate();job=null;observer.disconnect();run.disabled=false;cancel.disabled=true;
    status.textContent=text;
  }
  function show(){
    stop('');progress.value=0;
    const r=evidence.studies[atlas.value],source=maps.studies[atlas.value+'-full'],obs=r.observed;
    get('summary').innerHTML='<div class="metrics">'+metric('Connections',source.edges.toLocaleString('en-US'))+
      metric('Original Pearson r',f(obs.raw))+metric('Adjusted Pearson r',f(obs.adjusted))+'</div>'+
      '<p>After removing regional and connection-class effects, the correlation ranges from '+span(r.omissions.map(x=>x.adjusted))+' when one pair of regions is left out.</p>';
    get('means').innerHTML=table(['Connection class','Edges','Mean alpha EEG','Mean fMRI'],
      obs.classes.map(row=>[row.name,row.count,f(row.alpha),f(row.fmri)]),{numeric:[1,2,3]});
    get('class').value='all';
    scatter(main,source.atlas);
    refreshCenters();
    refreshRobustness(atlas.value);
    omit.innerHTML=options(r.omissions.map(o=>o.left.slice(atlas.value==='desikan'?5:1)));
    omit.onchange=()=>{
      const o=r.omissions[Number(omit.value)],d=o.adjusted-obs.adjusted;
      get('impact').innerHTML='<div class="metrics">'+metric('Original r after omission',f(o.raw))+
        metric('Adjusted r after omission',f(o.adjusted))+metric('Change in adjusted r',(d>0?'+':'')+f(d))+'</div>';
    };
    omit.onchange();
    get('null').innerHTML=table(['Map','Observed r','Shuffle mean','Middle 95%','Tail count','Tail fraction'],
      ['raw','adjusted'].map(key=>{
        const v=r.full[key];
        return [key==='raw'?'Original':'Adjusted',f(obs[key]),v.mean.toFixed(6),v.range95.map(f).join(' to '),
          v.tail+' / '+v.draws.toLocaleString('en-US'),v.fraction.toFixed(6)];
      }),{numeric:[1,2,3,4,5]});
  }
  run.onclick=()=>{
    stop('Checking group maps and omissions…');progress.value=0;
    run.disabled=true;cancel.disabled=false;
    try{
      const current=job=new Worker(new URL('../../../lib/atlas-alignment-worker.mjs',import.meta.url),{type:'module'});
      observer.observe(main,{childList:true});
      current.onerror=current.onmessageerror=()=>{if(current===job)stop('The local analysis worker could not run.');};
      current.onmessage=({data})=>{
        if(current!==job)return;
        if(data.done){progress.value=data.done;status.textContent=data.done.toLocaleString('en-US')+' shuffles completed.';}
        else if(data.verified&&data.name===atlas.value&&data.draws===9999)stop('Verified group maps, all region omissions and 9,999 shuffles on this device.');
        else stop('The local calculation could not confirm the reference.');
      };
      current.postMessage(atlas.value);
    }catch{stop('The local analysis worker could not start.');}
  };
  cancel.onclick=()=>{stop('Local replay cancelled.');progress.value=0;};
  get('save').onclick=()=>download('Cerebro-Atlas-Alignment.json',JSON.stringify(evidence,null,2));
  atlas.onchange=show;show();
}
