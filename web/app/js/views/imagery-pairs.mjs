import {stability} from '../../../lib/imagery-resampling-evidence.mjs';
import {metric, table, download} from '../ui.mjs';
import {evidence} from '../../../lib/motor-imagery-evidence.mjs';
import {intervals as participantResults} from '../../../lib/imagery-intervals-evidence.mjs';
import {checkIntervals} from '../../../lib/imagery-uncertainty.mjs';
import {measured} from '../../../lib/imagery-pairs-evidence.mjs';
import {switchRule, marginalBounds, verifiedExport, outcomes} from '../../../lib/imagery-overlap.mjs';

const number=n=>n.toLocaleString('en-US');
const range=pair=>pair.map(number).join('–');
const pct=x=>(100*x).toFixed(2)+'%';
const descriptions={
  timing:'Before-cue EEG → after-cue EEG',
  order:'Fitted cue history → after-cue EEG',
  personalization:'General EEG → personal EEG on run 12',
  post:'Opposite-side rule → after-cue EEG',
  pre:'Opposite-side rule → before-cue EEG'
};
const names=['Both right','Corrected by second','Lost by second','Both wrong'];
const options=Object.entries(descriptions).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');

export const pairSection=`<section class="card" aria-labelledby="mi-pair-title">
  <div class="eyebrow">Same trials · exploratory</div>
  <h2 id="mi-pair-title">Which predictions changed?</h2>
  <label class="field">First method → second method
    <select id="mi-comparison">${options}</select>
  </label>
  <div id="mi-counts" aria-live="polite" aria-atomic="true"></div>
  <p class="small muted">A correction means only the second method was right. A loss means only the first was right. Counts pool trials. People contribute multiple observations.</p>
  <div class="actions"><button class="btn" id="mi-jump">Go to local replay</button>
    <button class="btn" id="mi-pairs-export" disabled>Export verified pairs</button></div>
  <p id="mi-pair-note" class="small muted">The reference counts are available offline. To export your own verified replay, select the original release below.</p>
</section>`;

function stabilityTable(){
  const label={balanced:'Balanced by person',pooled:'Pooled trials'};
  const pp=x=>(x>0?'+':'')+(100*x).toFixed(3);
  const rows=Object.entries(stability.estimates).map(([key,row])=>[label[key],pp(row.value),
    row.bootstrap95.map(pp).join(' to '),row.lowerRange.map(pp).join(' to '),row.includeZero+' / '+stability.blocks]);
  return `<details class="mi-stability"><summary>Why the timing interval moves around zero</summary>
    <p>Two studies used the same 43 people and obtained the same balanced change. With 10,000 draws each, their lower endpoints were −0.041 and +0.041 percentage points.</p>
    <p>We repeated the calculation in 100 blocks of 10,000 draws. The full interval uses all one million draws. The last two columns describe variation between blocks. All changes are in percentage points.</p>
    ${table(['Scoring','Change','Full 95% interval','Lower endpoints','Blocks including zero'],rows,{numeric:[1,2,3,4]})}
    <p>More draws reduce simulation noise. They add no new people. A lower endpoint this close to zero offers little basis for a firm timing conclusion.</p>
  </details>`;
}

function uncertaintyTable(choice){
  const data=participantResults.estimates[choice];
  const label={correctionRate:'Corrected / first method wrong',lossRate:'Lost / first method right',
    changed:'Changed / all trials',net:'Net accuracy change'};
  const pp=x=>(x>0?'+':'')+(100*x).toFixed(2)+' pp';
  const rows=Object.entries(label).map(([key,title])=>{
    const row=data[key], format=key==='net'?pp:pct;
    return [title,format(row.estimate),row.bootstrap95.map(format).join(' to ')];
  });
  const [low,high]=data.net.bootstrap95;
  const conclusion=low<=0 && high>=0?'The interval includes zero.':
    (high<0?'The first method had higher pooled accuracy throughout the interval.':'The second method had higher pooled accuracy throughout the interval.');
  return `<h4>How much did pooled accuracy change?</h4>
    <p>${pp(data.net.estimate)} · 95% interval ${pp(low)} to ${pp(high)}. ${conclusion}</p>
    <details class="mi-resampling"><summary>Correction and loss rates by participant resampling</summary>
      ${table(['Measure','Estimate','95% interval'],rows,{numeric:[1,2]})}
      <p>Each of 10,000 draws sampled 43 people with replacement, keeping their trials together. Rates pool the selected trials. The fits stayed fixed. The main study weights people equally and balances hands within each person.</p>
      <p class="small muted">pp = percentage points. These exploratory intervals omit retraining uncertainty and multiple-comparison adjustment.</p>
    </details>`;
}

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
  const actual=(verified??measured).pairs[choice];
  const cells=outcomes.map(k=>actual[0][k]+actual[1][k]);
  const rows=actual.map((r,i)=>[i?'Right':'Left',...outcomes.map(k=>number(r[k])),number(r.corrected-r.lost)]);
  rows.push(['All',...cells.map(number),number(bounds.net)]);
  const intervals=[...bounds.rows,bounds].map((r,i)=>[['Left','Right','All'][i],...outcomes.map(k=>range(r[k]))]);
  return `<h3>${verified?'Measured counts from verified local replay':'Measured counts from two independent calculations'}</h3>
    <p>${number(bounds.n)} trials · ${measured.participants} test participants · ${choice==='personalization'?'Run 12 only. Personal calibration used runs 04 and 08.':'Runs 04, 08 and 12.'}
    The second method got ${number(Math.abs(bounds.net))} ${bounds.net<0?'fewer':'more'} correct overall.</p>
    <div class="grid3">${metric('Corrected',number(cells[1]),'Second method only')}
      ${metric('Lost',number(cells[2]),'First method only')}
      ${metric('Changed',pct((cells[1]+cells[2])/bounds.n),'Share of all trials')}</div>
    ${table(['Cue',...names,'Net correct'],rows,{numeric:[1,2,3,4,5]})}
    <p class="small muted">JavaScript and Python agreed on every cell using the same 327 verified recordings. Both calculations used the same test people.</p>
    ${uncertaintyTable(choice)}
    ${choice==='timing'?stabilityTable():''}
    <details class="mi-bounds"><summary>Compare with possible counts from hand totals alone</summary>
      <p>These bounds describe what the separate confusion tables allow. They are not uncertainty intervals. The measured counts above use the two predictions on each trial.</p>
      ${table(['Cue',...names],intervals,{numeric:[1,2,3,4]})}</details>`;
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
    verified=null;
    save.disabled=true;
    if(report){
      checkIntervals(report.uncertainty,participantResults);
      verified=verifiedExport(report.overlap,evidence);
    }
    save.disabled=!verified;
    note.textContent=verified?'All three fitted comparisons are ready. The export contains only aggregate counts and study metadata.':initial;
    if(verified && ['pre','post'].includes(selector.value))selector.value='timing';
    render();
  };
}
