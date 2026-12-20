import {metric,table} from '../ui.mjs';
import {inspectSleepPairs,scopes,outcomes} from '../../../lib/sleep-overlap.mjs';
import {stages} from '../../../lib/eeg-sensitivity.mjs';

const number=x=>x.toLocaleString('en-US');
const delta=n=>(n>0?'+':'')+number(n);
const pct=x=>(x*100).toFixed(2)+'%';
const interval=metric=>pct(metric.value)+' ('+metric.bootstrap95.map(pct).join(' to ')+')';
const label={full:'Full recordings',sleepContext:'Sleep context',outside:'Outside context · wake only'};
const span=values=>values.map(number).join('–');

export function wakeTable(report) {
  const {full,inside,outside,refined}=report.windowComparison;
  const wake=inside.rows[0];
  const describe=(row,title)=>[title,number(row.support),pct(row.baseline/row.support),
    pct(row.alternative/row.support),delta(row.net)];
  const reversal=wake.net*outside.net<0;
  return `<h2>Where did wake predictions improve?</h2>
    <p>Both windows use the same predictions. Only wake ratings fall outside the 30-minute margins around reference sleep. The table compares wake recall for your selected models.</p>
    ${table(['Reference wake','Windows','A recall','B recall','Net correct'],[
      describe(wake,'Inside sleep context'),describe(outside,'Outside sleep context'),
      describe(full.rows[0],'All wake')],{numeric:[1,2,3,4]})}
    <p>${reversal?'The direction of the wake difference reverses between the two sets. ':''}Across all stages, the net change is ${delta(inside.net)} inside context and ${delta(outside.net)} outside, giving ${delta(full.net)} overall.</p>
    <details><summary>How separating wake changes the bounds</summary>
      ${table(['Full recordings','Possible corrections','Possible losses'],[
        ['Stage totals alone',span(full.corrected),span(full.lost)],
        ['Wake split by context',span(refined.corrected),span(refined.lost)]],{numeric:[1,2]})}
      <p>Compute the overlap bounds separately inside and outside context and add the counts. This can narrow the ranges without identifying individual cases. The reference annotations determine the sleep boundaries.</p>
    </details>`;
}

export const sleepPanel=`<section class="card" aria-labelledby="sleep-overlap-heading">
  <div class="eyebrow">Optional · offline replay</div>
  <h2 id="sleep-overlap-heading">Inspect paired sleep errors</h2>
  <p>Use the aggregate JSON produced by <code>scripts/sleep_overlap.py</code> with trusted local predictions. The browser checks all stage counts and pooled changes against the study. The original cache is needed to verify the intervals and equal-person estimates.</p>
  <label class="field">Local paired sleep report
    <input type="file" id="sens-pairs-file" accept=".json,application/json">
  </label>
  <div class="actions"><button class="btn" id="sens-pairs-clear" disabled>Clear report</button></div>
  <p id="sens-pairs-status" role="status">No local report selected. The published bounds remain available above.</p>
  <div id="sens-pairs-view"></div>
</section>`;

export function sleepDetails(data,scope,key) {
  const r=data[scope][key];
  const total=outcomes.map(k=>r.stages.reduce((s,row)=>s+row[k],0));
  return `<div class="grid3">${metric('People',r.people)}${metric('Windows',number(r.windows))}
    ${metric('Net correct',delta(total[1]-total[2]),'Second minus first')}</div>
    ${table(['Stage','Both right','Corrected','Lost','Both wrong'],[
      ...r.stages.flatMap((row,i)=>scope==='outside' && i?[]:[[stages[i],...outcomes.map(k=>number(row[k]))]]),
      ['All',...total.map(number)]],{numeric:[1,2,3,4]})}
    ${table(['Measure','Estimate and 95% interval'],[
      ['Corrections / all windows',interval(r.correctionRate)],['Losses / all windows',interval(r.lossRate)],
      ['Pooled accuracy change',interval(r.pooledChange)],['Equal-person accuracy change',interval(r.personMeanChange)]],{numeric:[1]})}
    <p>Each of 10,000 resamples keeps both nights of a person together. Equal-person change gives each person the same weight. The intervals use fixed predictions and exclude uncertainty from refitting.</p>`;
}

export function wireSleepPairs(get) {
  const file=get('pairs-file'),clear=get('pairs-clear'),status=get('pairs-status'),view=get('pairs-view');
  const initial=status.textContent;
  let request=0;
  function reset() {
    request++;
    clear.disabled=true;
    view.innerHTML='';
    status.textContent=initial;
  }
  clear.onclick=()=>{reset();file.value='';file.focus();};
  file.onchange=async()=>{
    reset();
    const selected=file.files[0],id=request;
    if(!selected)return;
    clear.disabled=false;
    status.textContent='Checking local counts…';
    try {
      if(!Number.isSafeInteger(selected.size) || selected.size<1 || selected.size>49152)throw Error();
      const text=await selected.text();
      if(id!==request || !file.isConnected)return;
      const data=inspectSleepPairs(JSON.parse(text));
      view.innerHTML=`<div class="grid2">
        <label class="field">Report window<select id="sens-pairs-scope">${scopes.map(k=>`<option value="${k}">${label[k]}</option>`).join('')}</select></label>
        <label class="field">First → second method<select id="sens-pairs-key">
          <option value="combined-eeg">EEG → EEG and EOG</option><option value="eeg-eog">EOG → EEG</option>
          <option value="eeg-progress">Recording progress → EEG</option></select></label></div>
        <div id="sens-pairs-results" aria-live="polite"></div>`;
      const scope=get('pairs-scope'),key=get('pairs-key');
      const show=()=>{get('pairs-results').innerHTML=sleepDetails(data,scope.value,key.value);};
      scope.onchange=key.onchange=show;
      show();
      status.textContent='Local counts match the published margins. The file stays in this view. Its origin and intervals are unverified.';
    } catch {
      if(id!==request)return;
      view.innerHTML='';
      status.textContent='Report rejected. Use the complete paired sleep JSON from the pinned study.';
    }
  };
}
