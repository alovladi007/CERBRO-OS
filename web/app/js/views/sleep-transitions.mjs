import { $, $$, esc, notice, pageHead, table, metric, download } from '../ui.mjs';
import { verifiedTransitions, transitionCell, digest } from '../../../lib/sleep-transitions.mjs';

const n=x=>x.toLocaleString('en-US');
const pct=x=>x===null?'Unavailable':(100*x).toFixed(2)+'%';
const pp=x=>x===null?'Unavailable':(x>0?'+':'')+(100*x).toFixed(2)+' pp';
const names=['Wake','Stage 1','Stage 2','Deep','REM'];
const contexts={change:'Stage changed',stable:'Stage stayed the same',unpaired:'No usable predecessor'};
const estimates={change:'Stage changed',stable:'Stage stayed the same',changeMinusStable:'Change minus stable'};
function chart(effects) {
  const x=v=>270+(v+.06)*3300;
  const axis=[-6,-4,-2,0,2,4].map(k=>'<path d="M'+x(k/100)+' 18v166" stroke="currentColor" opacity="'+(k===0?.55:.13)+'"/>'+
    '<text x="'+x(k/100)+'" y="205" text-anchor="middle">'+k+'</text>').join('');
  const bars=Object.entries(estimates).map(([id,name],i)=>{
    const {value,bootstrap95:[lo,hi]}=effects[id],y=43+54*i;
    const color='var(--accent, currentColor)';
    return '<text x="8" y="'+(y+5)+'">'+name+'</text><g stroke="'+color+'" stroke-width="3">'+
      '<path d="M'+x(lo)+' '+y+'H'+x(hi)+' M'+x(lo)+' '+(y-7)+'v14 M'+x(hi)+' '+(y-7)+'v14"/>'+
      '<circle cx="'+x(value)+'" cy="'+y+'" r="5" fill="'+color+'"/></g><text x="700" y="'+(y+5)+'" text-anchor="end">'+pp(value)+'</text>';
  }).join('');
  return '<div class="table-wrap"><svg role="img" aria-labelledby="st-chart-title st-chart-desc" viewBox="0 0 720 242" width="100%" style="min-width:630px;max-width:880px" fill="currentColor" font-size="15">'+
    '<title id="st-chart-title">Change in accuracy when adding eye movement</title><desc id="st-chart-desc">Dots show equal-person changes in percentage points. Lines are 95% paired bootstrap intervals. Full values follow in the table.</desc>'+
    axis+bars+'<text x="435" y="234" text-anchor="middle">Difference in accuracy (percentage points)</text></svg></div>';
}

function grid(report) {
  return table(['Previous ↓ · current →',...names],report.transitions.map((row,i)=>[names[i],...row.map((cell,j)=>{
    const total=cell.reduce((a,b)=>a+b,0);
    return '<button class="btn small" type="button" aria-pressed="false" aria-label="'+names[i]+' to '+names[j]+', '+n(total)+' epochs" data-from="'+i+'" data-to="'+j+'">'+n(total)+'</button>';
  })]));
}

export async function renderSleepTransitions(main){
  let checked;
  try {checked=await verifiedTransitions();}
  catch{main.innerHTML=notice('The transfer study and transition release do not match. Reopen the complete release.','warn');return;}
  const {report:r,totals}=checked;
  main.innerHTML=pageHead('Sleep Telemetry · Secondary analysis','Where sleep staging changes',
    'How often did a model agree with the technician immediately after a change in the rated stage?',
    '<a class="btn" href="#research-labs/sleep-review">Review original study</a><a class="btn" href="#research-labs/sleep-stage-mix">Match stage and night</a>')+
    '<div class="stack" id="st-review"><section class="card"><div class="metrics">'+
    metric('Participants',n(r.people),r.nights+' nights, two per person')+
    metric('Retained epochs',n(r.epochs),'30 seconds each')+metric('Stage changes',n(totals.change.epochs),'Adjacent rated epochs only')+
    metric('Unpaired',n(totals.unpaired.epochs),'First or following a gap')+'</div>'+
    '<p>The same EEG and EEG plus eye-movement (EOG) models trained on 153 Sleep Cassette nights were applied to different people in Sleep Telemetry. We used the technician’s labels to locate transitions after prediction. This analysis cannot predict an upcoming change.</p></section>'+
    '<section class="card"><h2>Does adding the eye channel help?</h2>'+
    '<p>Each participant contributes equally. Adding EOG improved agreement during stable stages and reduced agreement just after a change. The bottom row compares these two effects in the same people.</p>'+
    chart(r.effects)+table(['Comparison','Accuracy difference','95% interval'],Object.entries(estimates).map(([k,label])=>[
      label,pp(r.effects[k].value),r.effects[k].bootstrap95.map(pp).join(' to ')]),{numeric:[1,2]})+
    '<p class="muted small">Positive values favor EEG plus EOG in the first two rows. Intervals use 10,000 paired draws of whole participants. Both nights travel together. The report contains the original intervals. Recomputing them requires the private participant data.</p></section>'+
    '<section class="card"><h2>Errors across all retained epochs</h2><p>Each epoch now contributes equally. Longer nights receive more weight here. A correction means EEG was wrong and the combined model was right. A loss means the reverse.</p>'+
    table(['Reference','Epochs','EEG errors','Combined errors','Corrected','Lost'],Object.entries(contexts).map(([k,label])=>{
      const a=totals[k];return [label,n(a.epochs),n(a.eegErrors)+' · '+pct(a.eegRate),n(a.combinedErrors)+' · '+pct(a.combinedRate),n(a.corrected),n(a.lost)];
    }),{numeric:[1,2,3,4,5]})+'</section>'+
    '<section class="card"><h2>Explore adjacent stages</h2><p>Select a cell. Rows give the previous rating and columns give the next. The diagonal contains stable stages. Stages 3 and 4 are combined as deep sleep.</p>'+
    grid(r)+'<div id="st-cell" aria-live="polite"></div>'+
    '<p class="small muted">No epochs are joined across excluded intervals or separate nights. Some ordered pairs are rare or absent. These 25 descriptive cells are correlated and were not tested separately.</p></section>'+
    '<section class="card"><h2>Check the predictions</h2><div class="actions">'+
    '<label class="field">Reference context<select id="st-group">'+Object.entries(contexts).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label>'+
    '<label class="field">Signals<select id="st-method"><option value="eeg">EEG alone</option><option value="combined">EEG plus EOG</option></select></label></div>'+
    '<p>Each row shows a technician rating. Columns show model predictions. Correct predictions are bold.</p>'+
    '<div id="st-confusion"></div><p id="st-summary" role="status"></p></section>'+
    '<section class="card"><h2>Evidence and limits</h2><p>The app checked both pooled prediction tables against the original transfer study, including each stage and every unpaired epoch. Both numerical solvers and the second EDF reader were checked in the offline analysis.</p>'+
    '<p>Stage mix differs between changing and stable periods. The two treatment nights are pooled. These results depend on the fitted models, recording conditions and technician ratings. They establish neither a treatment effect nor clinical performance.</p>'+
    '<p>'+esc(r.source)+' <a href="https://doi.org/'+esc(r.doi)+'" target="_blank" rel="noopener noreferrer">Dataset DOI</a> · '+esc(r.license)+'</p>'+
    '<p class="muted small">Compact JSON SHA-256 <code class="review-digest">'+digest+'</code></p>'+
    '<button type="button" class="btn" id="st-export">Export all group counts</button></section></div>';
  const root=$('#st-review',main),cells=$$('[data-from][data-to]',root);
  function select(cell){
    for(const b of cells){b.classList.toggle('primary',b===cell);b.setAttribute('aria-pressed',String(b===cell));}
    const i=Number(cell.dataset.from),j=Number(cell.dataset.to),a=transitionCell(r,i,j);
    $('#st-cell',root).innerHTML='<h3>'+names[i]+' → '+names[j]+' · '+n(a.epochs)+' epochs</h3>'+
      (a.epochs?table(['Both correct','Corrected','Lost','Both wrong'],[[a.bothCorrect,a.corrected,a.lost,a.bothWrong].map(n)],{numeric:[0,1,2,3]})+
        '<p>EEG error '+pct(a.eegRate)+' · Combined error '+pct(a.combinedRate)+' · Pooled accuracy difference '+pp(a.netGain)+'</p>':
        '<p>No observations for this pair. Error rates are undefined.</p>');
  }
  for(const b of cells)b.onclick=()=>select(b);
  select(cells.find(b=>b.dataset.from==='1'&&b.dataset.to==='2'));
  const group=$('#st-group',root),method=$('#st-method',root);
  const refresh=()=>{
    const g=r.groups[group.value],rows=g.confusion[method.value],t=totals[group.value];
    $('#st-confusion',root).innerHTML=table(['Rated ↓ · predicted →',...names,'Total'],rows.map((row,i)=>[
      names[i],...row.map((v,j)=>i===j?'<strong>'+n(v)+'</strong>':n(v)),n(row.reduce((a,b)=>a+b,0))]),{numeric:[1,2,3,4,5,6]});
    $('#st-summary',root).textContent=n(t[method.value+'Errors'])+' errors in '+n(g.epochs)+' epochs ('+pct(t[method.value+'Rate'])+').';
  };
  group.onchange=method.onchange=refresh;refresh();
  $('#st-export',root).onclick=()=>download('Cerebro-Sleep-Transitions.json',JSON.stringify(r));
}
