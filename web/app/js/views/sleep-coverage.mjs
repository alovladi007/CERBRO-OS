import {$,download,notice} from '../ui.mjs';
import {sleepCoverageText} from '../../../lib/sleep-coverage-evidence.mjs';
import {coverageScenario,coverageStages,sleepCoverageDigest,verifiedSleepCoverage} from '../../../lib/sleep-coverage.mjs';

const labels=['All rated stages','Wake','Stage 1','Stage 2','Stages 3 and 4','REM'];
const comparisons={all:'all',W:'wake','1':'stage1','2':'stage2','3+4':'deep',R:'rem'};
const reproduce='#research-labs/reproduce/telemetry/sleepCoverage/';
const n=x=>x.toLocaleString('en-US');
const pct=x=>(100*x).toFixed(2)+'%';
const signed=x=>(x>0?'+':x<0?'−':'')+n(Math.abs(x));
const points=x=>(x>0?'+':x<0?'−':'')+(100*Math.abs(x)).toFixed(2);
const span=(arr,format=pct)=>arr.map(format).join(' to ');
const labelStyle='display:grid;grid-template-columns:minmax(0,1fr);max-width:100%';

function table(name,headers,rows){
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${name}"><table aria-label="${name}">
    <thead><tr>${headers.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead><tbody>
    ${rows.map(([label,...values])=>'<tr><th scope="row" style="white-space:normal">'+label+'</th>'+
      values.map(v=>'<td class="num">'+v+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
}

function patterns(r,key){
  const rated=key==='rated';
  const p=r.patterns[key],total=rated?r.rated:r.audit.epochs;
  const names=['None','Fpz-Cz only','Pz-Oz only','Both EEG only','EOG only','Fpz-Cz and EOG','Pz-Oz and EOG','All three'];
  return `<p role="status">${n(total-p.masks[0])} of ${n(total)} epochs outside the limits.
    ${rated?'Each counted once after removing unknown and movement labels.':
      n(total-p.masks[0]-r.audit.amplitude)+' of these have no eligible stage and were already removed by the label screen.'}</p>
    ${table('Channel combinations outside the limits',['Channels','Epochs'],names.map((name,i)=>[name,n(p.masks[i])]))}
    ${table('Individual channel counts',['Channel','Below 1 µV','Above 1,000 µV'],r.channels.map((ch,i)=>[ch,n(p.low[i]),n(p.high[i])]))}
    <p class="small muted">The first table counts each epoch once. One epoch can contribute to several channel counts in the second table.
    A high or low span alone cannot tell us why it occurred.</p>`;
}

function details(r){
  const c=r.recurrence,t=r.totalVariation,p=r.equalPersonGain;
  return `<details id="coverage-stages"><summary>How did the mix of stages change?</summary>
    ${table('Stage representation before and after the screen',['Stage','Rated','Removed','Share before','Share after'],
      r.stageResults.map((s,i)=>[labels[i+1],n(s.rated),n(s.excluded),pct(s.ratedShare),pct(s.retainedShare)]))}
    <p>Total variation was ${pct(t.value)} (95% interval ${span(t.interval)}).
    This is half the sum of the absolute changes in the five stage shares.</p></details>
    <details id="coverage-channels"><summary>Which channels were outside the limits together?</summary>
    <label class="field" style="${labelStyle}">Channel counts for<select id="coverage-population" aria-controls="coverage-patterns">
      <option value="rated">Rated epochs</option><option value="complete">All complete epochs</option>
    </select></label><div id="coverage-patterns"></div></details>
    <details id="coverage-repeat"><summary>Did coverage loss recur for the same people?</summary>
    <p>All ${c.both} people lost some rated epochs on both nights. Taking each person’s smaller loss fraction and averaging gave
    ${pct(c.matchedMinimum.value)} (95% interval ${span(c.matchedMinimum.interval)}).
    Across ${c.mismatchedPairs} different-person pairs the average was ${pct(c.mismatchedMinimum.value)} (${span(c.mismatchedMinimum.interval)}).</p>
    <p>Same minus different was ${points(c.difference.value)} percentage points (${span(c.difference.interval,points)}).
    This describes recurring loss of coverage. It cannot identify events at the same time or their cause.
    All pairs reuse these ${r.nights} recordings. Each of 10,000 resamples kept people’s recordings together and
    excluded duplicate copies of the same person from the different-person comparison.</p>
    <p><a id="coverage-reproduce-recurrence" href="${reproduce}recurrence">Recalculate the difference in recurring loss</a></p></details>
    <details id="coverage-method"><summary>Equal weight per person and limits of the audit</summary>
    <p>The original analysis averaged each person’s gain across all retained stages, giving
    ${points(p.retainedGain)} percentage points. The mean excluded share was ${pct(p.meanExcludedShare)}.
    Over all rated epochs the outer bounds are ${span(p.allRatedOuterBounds,points)} points.</p>
    <p>The operator allowed the known stage-level corrections and losses to fall on different people, respecting their available counts.
    It then allowed the missing decisions to favor either method. These bounds can be wider than attainable values.
    The browser checks the published totals and bound arithmetic. It cannot reconstruct private allocations.</p>
    <p>The threshold tolerance was 10⁻⁹ µV. The analysis did not change the thresholds or examine treatment effects.
    The results apply to these historical recordings and do not establish clinical performance.</p>
    <p><a target="_blank" rel="noopener noreferrer" href="https://github.com/alovladi007/CERBRO-OS/blob/75733d40ea7131ab5da63b757a097c135f5d941e/docs/SLEEP-COVERAGE-RESULTS.md">Published results and methods</a></p>
    <p class="small">Aggregate SHA-256 <code class="review-digest">${sleepCoverageDigest}</code></p></details>`;
}

function layout(r){
  const a=r.audit;
  return `<div class="eyebrow">Sleep Telemetry · coverage audit</div><h3>Which epochs did the amplitude screen remove?</h3>
    <p>Of ${n(a.epochs)} complete epochs, ${n(a.unknown)} were unknown or unscored and ${n(a.movement)} marked movement.
    The screen removed <strong>${n(a.amplitude)} of ${n(r.rated)} rated epochs</strong>.
    The eye channel alone was outside the limits on ${n(r.patterns.rated.eogOnly)} of these.</p>
    <p>Both classifiers used the same screen. Each EEG channel and the horizontal eye channel needed a peak-to-peak range
    of 1 to 1,000 µV. This audit covers full recordings only.</p>
    <label class="field" style="${labelStyle}">Reference stage for coverage<select id="coverage-stage" aria-controls="coverage-results coverage-scenario">
      ${coverageStages.map((key,i)=>'<option value="'+key+'">'+labels[i]+'</option>').join('')}</select></label>
    <div id="coverage-results"></div>
    <h4>Could the excluded epochs change the result?</h4>
    <p>No excluded epoch was scored. Choose a hypothetical net number of correct decisions for EEG plus EOG minus EEG alone
    among the exclusions. Zero means the two methods would have the same number correct there.</p>
    <label class="field" style="${labelStyle}">Excluded net correct count
      <input id="coverage-net" type="range" style="width:100%;min-width:0" step="1" aria-controls="coverage-scenario"></label>
    <div class="actions"><button class="btn small" id="coverage-cancel" type="button">Find break-even count</button>
      <button class="btn small" id="coverage-zero" type="button">Reset to zero</button></div>
    <p id="coverage-scenario" role="status"></p><p class="small muted" id="coverage-explain"></p>
    ${details(r)}
    <div class="actions"><button type="button" id="coverage-export" class="btn">Export coverage results JSON</button></div>`;
}

function stageResults(group,stage){
  const {gain,eeg,combined}=group.agreement;
  const comparison=stage==='all'?'Compare eye-only and EEG-only losses among rated exclusions':
    'Compare the exclusion rate for '+labels[coverageStages.indexOf(stage)]+' with the other four stages';
  return `<p><strong>${n(group.excluded)} of ${n(group.rated)} excluded</strong> · ${pct(group.lossRate.value)}
    (95% participant bootstrap interval ${span(group.lossRate.interval)}). ${n(group.retained)} retained.</p>
    <p><a id="coverage-reproduce" href="${reproduce}${comparisons[stage]}">${comparison}</a></p>
    ${table('Observed agreement and hypothetical outer bounds',['Measure','Retained','All rated bounds'],[
      ['EEG',pct(eeg.retainedRate),span(eeg.allRatedBounds)],
      ['EEG plus EOG',pct(combined.retainedRate),span(combined.allRatedBounds)],
      ['Gain in points',points(gain.retainedRate),span(gain.allRatedBounds,points)]])}
    <p class="small muted">Each epoch counts equally. The gain is EEG plus EOG minus EEG alone in percentage points.
    The bounds allow all excluded decisions to favor either method. They have no confidence level.</p>`;
}

export async function mountSleepCoverage(panel){
  const report=await verifiedSleepCoverage();
  panel.innerHTML=layout(report);
  const get=k=>$('#coverage-'+k,panel);
  const stage=get('stage'),net=get('net'),cancel=get('cancel'),population=get('population');
  const stop=()=>{panel.innerHTML=notice('Coverage results could not be verified.','warn');};
  function scenario(){
    try {
      const s=coverageScenario(report,stage.value,net.valueAsNumber);
      const text=signed(s.net)+' among '+n(s.excluded)+' excluded epochs';
      net.setAttribute('aria-valuetext',text);
      get('scenario').textContent='Hypothetical net '+text+'. The pooled gain across '+n(s.rated)+
        ' rated epochs would be '+points(s.hypotheticalGain)+' percentage points.';
    }catch{stop();}
  }
  function change(){
    try {
      const s=coverageScenario(report,stage.value);
      get('results').innerHTML=stageResults(s,stage.value);
      net.min=String(-s.excluded);net.max=String(s.excluded);net.value='0';
      cancel.disabled=s.breakEven===null;
      cancel.onclick=()=>{if(s.breakEven!==null){net.value=String(s.breakEven);scenario();}};
      const explanation=s.breakEven===null?'Even the most extreme assignment cannot cancel that difference.':
        'A net of '+signed(s.breakEven)+' among excluded epochs would bring the pooled gain to zero.';
      get('explain').textContent='Observed net on retained epochs was '+signed(s.agreement.gain.net)+'. '+explanation;
      scenario();
    }catch{stop();}
  }
  population.onchange=()=>{
    if(!['rated','complete'].includes(population.value))return stop();
    get('patterns').innerHTML=patterns(report,population.value);
  };
  get('zero').onclick=()=>{net.value='0';scenario();};
  get('export').onclick=()=>download('Cerebro-Sleep-Coverage.json',sleepCoverageText);
  stage.onchange=change;net.oninput=scenario;
  population.onchange();change();
}
