import { $, esc, metric, table } from '../ui.mjs';

const num=v=>Number(v.toPrecision(7)).toString();
const integer=v=>v.toLocaleString('en-US');
const summary=(title,value,detail='')=>metric(title,esc(value),esc(detail));

function plot(rows,active,series,title,unit,tolerance=null){
  const first=rows[0].ms,last=rows.at(-1).ms;
  // Normalize before subtracting so opposite, very large magnitudes remain representable.
  const clock=Math.max(Math.abs(first),Math.abs(last))||1;
  const width=last/clock-first/clock;
  const x=r=>width?1000*(r.ms/clock-first/clock)/width:500;
  const extent=Math.max(...series.map(({key})=>Math.max(...rows.map(r=>Math.abs(r[key])))),tolerance||0);
  const y=value=>78-72*(value/(extent||1));
  const guides=tolerance===null?'':[...new Set([-tolerance,tolerance])].map(t=>
    '<path d="M0 '+y(t)+'H1000" stroke="var(--warn)" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>').join('');
  const lines=series.map(({key,color,dash})=>{
    const d=rows.map((r,i)=>(i?'L':'M')+x(r).toFixed(3)+' '+y(r[key]).toFixed(3)).join('');
    return '<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="1.5" '+(dash?'stroke-dasharray="6 3" ':'')+
      'vector-effect="non-scaling-stroke"/><circle cx="'+x(active)+'" cy="'+y(active[key])+'" r="3" fill="'+color+'"/>';
  }).join('');
  const failed=tolerance===null?'':rows.filter(r=>r.failed).map(r=>'M'+x(r).toFixed(3)+' 151v6').join('');
  return `<figure style="margin:12px 0">
    <figcaption><strong>${esc(title)}</strong> <span class="muted small">· ${extent?'±'+num(extent):'0'} ${esc(unit)}</span></figcaption>
    <svg class="decoder-plot" viewBox="0 0 1000 160" width="100%" height="160" preserveAspectRatio="none"
      style="background:var(--bg-sunken);cursor:crosshair" role="img" aria-label="${esc(title)} against elapsed milliseconds">
      <path d="M0 78H1000 M250 0V160 M500 0V160 M750 0V160" fill="none" stroke="var(--line)" vector-effect="non-scaling-stroke"/>
      ${guides}<path d="M${x(active)} 0V160" stroke="var(--ink)" vector-effect="non-scaling-stroke"/>
      ${lines}${failed?'<path d="'+failed+'" stroke="var(--warn)" stroke-width="2" vector-effect="non-scaling-stroke"/>':''}
    </svg>
    <div class="small muted" style="display:flex;justify-content:space-between;gap:8px"><span>${num(first)} ms</span><span>${num(last)} ms</span></div>
    <div class="small">${series.map(s=>'<span style="color:'+s.color+'">'+(s.dash?'┄ ':'━ ')+'</span>'+s.name).join(' · ')}
      ${tolerance===null?'':' · Dashed limits at ±'+num(tolerance)+' · Lower ticks mark failed frames'}</div>
    </figure>`;
}

export function showTraces(panel,input,trace){
  const {start,stop,result:r,spans,worst}=trace;
  const {unit,tolerance,baseline,candidate}=input;
  const regular=trace.maxSpacingMs-trace.minSpacingMs<=1e-8*Math.max(trace.maxSpacingMs,trace.minSpacingMs);
  const timing=regular?'Frame spacing '+num(trace.minSpacingMs)+' ms.':
    'Uneven clock. The intervals range from '+num(trace.minSpacingMs)+' to '+num(trace.maxSpacingMs)+' ms. Frame delays vary in elapsed time.';
  const events=input.integrityScope==='edf-window-v1' && Array.isArray(input.events) && input.events.length<=10000?
    input.events.filter(e=>Number.isFinite(e?.onsetMs) && (e.durationMs===null || Number.isFinite(e.durationMs) && e.durationMs>=0)):[];
  const onsets=events.map(e=>({...e,index:trace.eventFrame(e.onsetMs)})).filter(e=>e.index!==null);
  panel.innerHTML=`<div class="eyebrow">Common clock · ${esc(unit)}</div>
    <h2>${r.passed?'Within tolerance':'Outside tolerance'}</h2>
    <div class="metrics">
    ${summary('Compared',integer(r.compared),integer(start)+' warm-up frames omitted')}
    ${summary('Failed frames',integer(r.failures),integer(spans.length)+' intervals')}
    ${summary('Peak error',num(r.peak),num(r.worstMs)+' ms')}
    ${summary('RMS error',num(r.rms),'Mean shift '+num(trace.signedMean))}</div>
    <p>Candidate minus reference. A frame fails when the absolute difference exceeds ${num(tolerance)} ${esc(unit)}.
    ${timing} Frame numbers start at one within this excerpt.</p>
    <div class="actions"><button class="btn small" id="decoder-peak">Largest difference</button>
    <button class="btn small" id="decoder-previous">Previous failure</button><button class="btn small" id="decoder-next">Next failure</button></div>
    <p id="decoder-location" role="status"></p>
    ${onsets.length?`<div class="actions"><button class="btn small" id="decoder-event-prev">Earlier onset</button>
    <button class="btn small" id="decoder-event-next">Later onset</button></div>`:''}
    ${events.length?`<p class="small muted">${onsets.length} of ${events.length} onsets fall on the common clock. Events map to the next available frame at or after onset. Text is omitted.</p><p id="decoder-event-label"></p>`:''}
    <label class="field">Inspect frame<input type="range" id="decoder-cursor" min="${start+1}" max="${stop}" step="1" style="min-width:0;width:100%"></label>
    <div class="actions"><button class="btn small" id="decoder-left">Earlier window</button>
    <button class="btn small" id="decoder-right">Later window</button><span class="muted small" id="decoder-span"></span></div>
    <div id="decoder-current"></div><div id="decoder-graphs"></div>
    <p class="small muted">Each point uses the decoder weights and the indicated source frame. The two charts share time but use independent vertical scales. Adjacent points are connected across the supplied timestamps. There is no interpolation of missing samples for scoring.</p>
    <details><summary>Weights and source frames</summary><div id="decoder-components"></div></details>
    ${spans.length?`<details><summary>All ${integer(spans.length)} failed intervals</summary>
      <div class="actions"><button class="btn small" id="decoder-older">Previous 12</button>
      <button class="btn small" id="decoder-newer">Next 12</button></div><div id="decoder-list"></div></details>`:''}`;
  const get=id=>$('#decoder-'+id,panel);
  const cursor=get('cursor');
  function focus(i){
    const {active:a,first,last,samples}=trace.excerpt(i,Math.max(64,Math.min(1024,Math.floor(panel.clientWidth)||320)));
    cursor.value=String(i+1);
    cursor.setAttribute('aria-valuetext','Frame '+(i+1)+', '+num(a.ms)+' milliseconds, '+(a.failed?'outside':'within')+' tolerance');
    const hit=spans.findIndex(s=>s.first<=i && i<=s.last);
    const earlier=spans.findLast(s=>s.last<i),later=spans.find(s=>s.first>i);
    get('previous').disabled=!earlier; get('next').disabled=!later;
    get('previous').onclick=()=>focus(earlier.peakIndex);
    get('next').onclick=()=>focus(later.peakIndex);
    get('left').disabled=first===start;get('right').disabled=last===stop-1;
    get('left').onclick=()=>focus(Math.max(start,i-samples.length));
    get('right').onclick=()=>focus(Math.min(stop-1,i+samples.length));
    get('span').textContent='Frames '+(first+1)+'–'+(last+1)+' of '+stop;
    get('location').textContent=hit<0?'Selected frame within tolerance.':
      'Failure '+(hit+1)+' of '+spans.length+' · frames '+(spans[hit].first+1)+'–'+(spans[hit].last+1)+' · peak '+num(spans[hit].peak)+' '+unit;
    if(onsets.length){
      const prior=onsets.findLast(e=>e.index<i),after=onsets.find(e=>e.index>i),at=onsets.filter(e=>e.index===i);
      get('event-prev').disabled=!prior;get('event-next').disabled=!after;
      get('event-prev').onclick=()=>focus(prior.index);get('event-next').onclick=()=>focus(after.index);
      get('event-label').textContent=at.length?at.length+' onset(s) at this frame · first at '+num(at[0].onsetMs)+' ms'+
        (at[0].durationMs===null?'':' · duration '+num(at[0].durationMs)+' ms'):'';
    }
    get('current').innerHTML=table(['Frame','Time (ms)','Reference','Candidate','Difference'],
      [[i+1,num(a.ms),num(a.baseline),num(a.candidate),num(a.delta)]],{numeric:[0,1,2,3,4]});
    get('graphs').innerHTML=plot(samples,a,[{key:'baseline',name:'Reference',color:'var(--ink)'},
      {key:'candidate',name:'Candidate',color:'var(--accent)',dash:true}],'Decoder outputs',unit)+
      plot(samples,a,[{key:'delta',name:'Signed difference',color:'var(--accent)'}],'Difference',unit,tolerance);
    for(const svg of get('graphs').querySelectorAll('svg')){
      svg.onclick=e=>{
        const rect=svg.getBoundingClientRect(),fraction=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
        const target=(1-fraction)*samples[0].ms+fraction*samples.at(-1).ms;
        focus(samples.reduce((p,s)=>Math.abs(s.ms-target)<Math.abs(p.ms-target)?s:p).i);
      };
    }
    get('components').innerHTML=table(['Channel','Ref. frame '+(a.baselineSource+1),'Weight','Cand. frame '+(a.candidateSource+1),'Weight'],
      input.channels.map((ch,j)=>[esc(ch),num(input.rows[a.baselineSource][j+1]),num(baseline.weights[j]),
        num(input.rows[a.candidateSource][j+1]),num(candidate.weights[j])]),{numeric:[1,2,3,4]});
  }
  cursor.oninput=()=>focus(Number(cursor.value)-1);
  get('peak').onclick=()=>focus(worst);
  function list(offset){
    get('older').disabled=offset===0;get('newer').disabled=offset+12>=spans.length;
    get('older').onclick=()=>list(offset-12);get('newer').onclick=()=>list(offset+12);
    get('list').innerHTML=table(['Interval','Frames','First (ms)','Last (ms)','Peak'],
      spans.slice(offset,offset+12).map((s,j)=>[
        '<button class="btn small" data-interval="'+(offset+j)+'">Inspect '+(offset+j+1)+'</button>',
        (s.first+1)+'–'+(s.last+1),num(input.rows[s.first][0]),num(input.rows[s.last][0]),num(s.peak)
      ]),{numeric:[2,3,4]});
    for(const b of get('list').querySelectorAll('button'))b.onclick=()=>{
      focus(spans[Number(b.dataset.interval)].peakIndex);cursor.focus();
    };
  }
  if(spans.length)list(0);
  focus(worst);
}
