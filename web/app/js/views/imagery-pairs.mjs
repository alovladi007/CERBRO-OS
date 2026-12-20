import {metric, table, download} from '../ui.mjs';
import {evidence} from '../../../lib/motor-imagery-evidence.mjs';
import {switchRule, marginalBounds, pairExport, outcomes} from '../../../lib/imagery-overlap.mjs';

const number=n=>n.toLocaleString('en-US');
const range=pair=>pair.map(number).join('–');
const pct=x=>(100*x).toFixed(2)+'%';
const descriptions={
  post:'Opposite-side rule → after-cue EEG',
  pre:'Opposite-side rule → before-cue EEG',
  timing:'Before-cue EEG → after-cue EEG',
  order:'Fitted cue history → after-cue EEG',
  personalization:'General EEG → personal EEG on run 12'
};
const names=['Both right','Corrected by second','Lost by second','Both wrong'];
const options=Object.entries(descriptions).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');

export const pairSection=`<section class="card" aria-labelledby="mi-pair-title">
  <div class="eyebrow">Same trials · exploratory</div>
  <h2 id="mi-pair-title">Which predictions changed?</h2>
  <label class="field">First method → second method
    <select id="mi-comparison">${options}</select>
  </label>
  <div id="mi-counts" aria-live="polite"></div>
  <p class="small muted">A correction means only the second method was right. A loss means only the first was right. Counts pool trials. People contribute multiple observations.</p>
  <div class="actions"><button class="btn" id="mi-jump">Go to local replay</button>
    <button class="btn" id="mi-pairs-export" disabled>Export verified pairs</button></div>
  <p id="mi-pair-note" class="small muted">To export fitted comparisons, reproduce the original study below.</p>
</section>`;

export function comparisonBody(choice,verified) {
  if(choice==='pre' || choice==='post'){
    const r=switchRule(evidence,choice);
    return `<h3>Exact counts from published transitions</h3>
      <p>Predict the opposite of the preceding instruction. This rule is right on every switch and wrong on every repeat. It uses no EEG or fitted coefficients.</p>
      <div class="grid3">${metric('Opposite-side rule',pct(r.ruleAccuracy),'Pooled accuracy')}
        ${metric('EEG',pct(r.eegAccuracy),'Same trials')}
        ${metric('Net correct',number(r.corrected-r.lost),'EEG minus rule')}</div>
      ${table(['Instruction',...names],[['Switch',number(r.bothCorrect),'0',number(r.lost),'0'],
        ['Repeat','0',number(r.corrected),'0',number(r.bothWrong)],
        ['All',...outcomes.map(k=>number(r[k]))]],{numeric:[1,2,3,4]})}
      <p>These ${number(r.n)} trials had a previous instruction. The other ${r.omitted} had none. The fitted cue-history model also uses trial position and covers the first cue of each run.</p>`;
  }
  const bounds=marginalBounds(evidence.models,choice);
  const actual=verified?.pairs[choice];
  const cells=actual?outcomes.map(k=>actual[0][k]+actual[1][k]):null;
  const rows=actual?[['Left',...outcomes.map(k=>number(actual[0][k]))],
    ['Right',...outcomes.map(k=>number(actual[1][k]))],['All',...cells.map(number)]]:
    [['Left',...outcomes.map(k=>range(bounds.rows[0][k]))],
     ['Right',...outcomes.map(k=>range(bounds.rows[1][k]))],
     ['All',...outcomes.map(k=>range(bounds[k]))]];
  return `<h3>${actual?'Measured counts from verified local replay':'Possible counts from published hand totals'}</h3>
    <p>${number(bounds.n)} trials · ${choice==='personalization'?'Run 12 only. Personal calibration used runs 04 and 08.':'Runs 04, 08 and 12.'}
    The second method got ${number(Math.abs(bounds.net))} ${bounds.net<0?'fewer':'more'} correct overall.</p>
    ${table(['Cue',...names],rows,{numeric:[1,2,3,4]})}
    ${actual?`<details><summary>Compare with the published margins</summary>
       <p>From hand totals alone, corrections could range from ${range(bounds.corrected)} and losses from ${range(bounds.lost)}. Local replay counts both predictions on each trial.</p></details>`:
      '<p>These ranges use the separate confusion tables for each hand. They cannot identify exactly which predictions changed. Run the local replay to measure the overlap.</p>'}`;
}

export function wirePairs(get) {
  const selector=get('comparison'),output=get('counts'),save=get('pairs-export'),note=get('pair-note');
  const initial=note.textContent;
  let verified=null;
  function render(){output.innerHTML=comparisonBody(selector.value,verified);}
  selector.onchange=render;
  get('jump').onclick=()=>get('files').focus();
  get('back').onclick=()=>selector.focus();
  save.onclick=()=>{
    if(verified)download('CERBRO-Imagery-Pairs.json',JSON.stringify(verified,null,2));
  };
  render();
  return report=>{
    verified=report?pairExport(report.overlap,evidence):null;
    save.disabled=!verified;
    note.textContent=verified?'All three fitted comparisons are ready. The export contains only aggregate counts and study metadata.':initial;
    if(verified && ['pre','post'].includes(selector.value))selector.value='timing';
    render();
  };
}
