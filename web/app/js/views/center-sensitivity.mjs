import { $, download, metric, table } from '../ui.mjs';
import { centerReport, checkSelection } from '../../../lib/center-sensitivity.mjs';

const pct=v=>(v*100).toFixed(2)+'%';
const pp=v=>(v>0?'+':'')+(v*100).toFixed(2)+' pp';
export const centerPanel=`<section class="card">
  <div class="eyebrow">Sensitivity analysis · fixed predictions</div>
  <h2>Does one imaging center drive the result?</h2>
  <p id="center-context"></p>
  <label class="field">Evaluation weights<select id="center-weights"><option value="centers">Equal weight per center</option>
    <option value="people">Equal weight per participant</option></select></label>
  <div id="center-review" aria-live="polite"></div>
  <details><summary>How to read this comparison</summary>
    <p>We average the model and baseline errors separately, then compute one minus their ratio. Giving everyone equal weight lets the larger centers contribute more. The contribution column divides each center’s weighted error reduction by the overall weighted baseline error. These contributions add up to the gain.</p>
    <p>Each omission removes one center from the evaluation average. The original training sets and predictions remain fixed. The rows share people and cannot serve as independent replications.</p>
  </details>
  <button class="btn" id="center-export">Export center analysis</button>
</section>`;

function plot(values,sites) {
  const width=Math.max(.001,...values.map(Math.abs));
  return `<div class="transfer-plot"><svg viewBox="0 0 754 190" role="img" aria-label="Center contributions to the selected gain in percentage points">
    <path d="M435 12V162" stroke="currentColor" opacity=".45"/>
    ${values.map((value,i)=>{
      const length=Math.abs(value)/width*192;
      return `<g transform="translate(0 ${32+i*36})">
        <text x="8" y="5">${sites[i]}</text>
        <rect height="16" x="${value<0?435-length:435}" y="-8" width="${length}" fill="var(--${value<0?'accent-2':'accent'})"/>
        <text x="746" y="5" text-anchor="end">${pp(value)}</text></g>`;
    }).join('')}
    <text x="245" y="182">Higher error</text><text x="435" y="182" text-anchor="middle">0</text>
    <text x="627" y="182" text-anchor="end">Lower error</text></svg></div>`;
}
export function reviewCenters(main,sites) {
  const el=key=>$('#fc-'+key,main),weights=$('#center-weights',main);
  const study=el('study'),method=el('method'),direction=el('direction');
  const selection=study.value==='desikan-full'&&method.value==='cohi'&&direction.value==='forward'
    ?checkSelection():null;
  const render=()=>{
    const r=centerReport(study.value,method.value,direction.value,weights.value);
    const current=r[weights.value],gains=r.leaveOut.map(x=>x.summary.gain);
    const label=[study,method,direction].map(s=>s.selectedOptions[0].text).join(' · ');
    $('#center-context',main).textContent=label+'. Change these settings in the comparison above.';
    const sign=gains.some(g=>g*current.gain<0)?'Omitting at least one center reverses the sign of the gain.':
      'No single omission reverses the sign of the gain.';
    $('#center-review',main).innerHTML='<div class="metrics">'+metric('Equal centers',pct(r.centers.gain),'Gain vs training average')+
      metric('Equal people',pct(r.people.gain),'Gain vs training average')+
      metric('Selected gain',pct(current.gain),r.participants+' people')+'</div>'+
      '<h3>Contribution to selected gain</h3>'+plot(r.contributions,sites)+
      table(['Omitted center','Original weight','Contribution','People left','Gain without center','Change'],
        r.leaveOut.map((row,i)=>[sites[i],pct(current.weights[i]),pp(r.contributions[i]),row.retained,
          pct(row.summary.gain),pp(row.change)]),{numeric:[1,2,3,4,5]})+
      '<p>'+sign+' The model was not refitted for these omissions.</p>'+
      (selection?'<details><summary>How often did each selected model win again?</summary>'+
        '<p>Separate exploratory analysis with nested selection. The margin is the gap between the best and second-best inner validation mean squared errors. The last column counts the share of 10,000 bootstrap refits that selected the same candidate.</p>'+
        table(['Center','Original choice','Margin','Reselected'],selection.rows.map((row,i)=>
          [sites[i],row.selected==='mean'?'Mean':'λ = '+row.selected,row.margin.toFixed(8),pct(row.frequency)]),{numeric:[2,3]})+'</details>':'');
    $('#center-export',main).onclick=()=>download('Cerebro-Center-Sensitivity.json',JSON.stringify({...r,selection},null,2));
  };
  weights.onchange=render;render();
}
