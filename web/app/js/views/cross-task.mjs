import { runTransfer } from '../../../lib/run-transfer-evidence.mjs';
import { runRefits } from '../../../lib/run-refits-evidence.mjs';
import { checkRunTransfer, runReport } from '../../../lib/run-transfer.mjs';
import { historyTransfer } from '../../../lib/history-transfer-evidence.mjs';
import { transferReport } from '../../../lib/history-transfer.mjs';
import { pca } from '../../../lib/covariance-pca-evidence.mjs';
import { balance } from '../../../lib/history-balance-evidence.mjs';
import { checkBalance, equalHistory, transitionSummary } from '../../../lib/history-balance.mjs';
import { $, download, metric, notice, pageHead, table } from '../ui.mjs';
import { study, stability } from '../../../lib/cross-task-evidence.mjs';
import { pcaPairs, checkPca, instructionMix, motorReport, modeNames, modelNames, reweight, sameReport } from '../../../lib/cross-task.mjs';

const num=n=>n.toLocaleString('en-US');
const pct=x=>(100*x).toFixed(2)+'%';
const diff=x=>(x>0?'+':'')+(100*x).toFixed(2)+' pp';
const bounds=(a,format=diff)=>a.map(format).join(' to ');
const tasks={unilateral:['Left fist','Right fist'],bilateral:['Both fists','Both feet']};
const contrasts={shift:'Change training mode', timing:'After versus before', order:'After versus history',
  increment:'Add EEG after the cue'};
const options=labels=>Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
const other=mode=>mode==='imagery'?'execution':'imagery';
const metrics=(...items)=>'<div class="metrics">'+items.join('')+'</div>';
const numbers={numeric:[1,2,3,4,5]};

function plot(routes) {
  const x=v=>185+490*v, ticks=[0,.25,.5,.75,1];
  const marks=Object.entries(modelNames).map(([k,label],i)=>{
    const y=37+54*i;
    return `<text x="0" y="${y+4}">${label}</text>`+['within','cross'].map((name,j)=>{
      const v=routes[name].models[k], cy=y+(j?10:-10), cx=x(v.mean);
      const dot=j?`<circle cx="${cx}" cy="${cy}" r="5"/>`:`<rect x="${cx-4}" y="${cy-4}" width="8" height="8"/>`;
      return `<g fill="var(--${j?'accent':'accent-2'})">
        <path d="M${x(v.interval[0])} ${cy}H${x(v.interval[1])}" stroke="var(--${j?'accent':'accent-2'})" stroke-width="2.4"/>
        ${dot}<text x="760" y="${cy+5}" text-anchor="end">${pct(v.mean)}</text></g>`;
    }).join('');
  }).join('');
  return `<div class="transfer-plot" tabindex="0" role="region" aria-label="Model performance chart">
    <svg viewBox="0 0 770 307" role="img" aria-label="Balanced accuracy and participant intervals. Square for same training mode and circle for the other mode. Exact values below.">
    ${ticks.map(v=>`<path d="M${x(v)} 8V277" stroke="currentColor" opacity="${v===.5?.65:.14}" stroke-dasharray="${v===.5?'4 4':'none'}"/>
      <text x="${x(v)}" y="299" text-anchor="middle">${100*v}%</text>`).join('')}
    ${marks}</svg></div>`;
}

function scorePanel(arm,target,mode,ref) {
  const {routes,shift}=target;
  return `<div class="eyebrow">Held-out ${modeNames[mode].toLowerCase()} · ${arm.held} people · ${num(target.trials)} trials</div>
    <h2>What changes when training switches?</h2>
    ${metrics(metric('Same mode',pct(routes.within.models.post.mean),modeNames[mode]+' training'),
      metric('Other mode',pct(routes.cross.models.post.mean),modeNames[other(mode)]+' training'),
      metric('Difference',diff(shift.mean),'EEG after the cue'),
      metric('People scoring higher',arm.held ? shift.improved+' / '+arm.held : '—',shift.declined+' scoring lower'))}
    <p>Each person contributes the average of two class recalls. Squares show training on ${modeNames[mode].toLowerCase()}. Circles show training on ${modeNames[other(mode)].toLowerCase()}. The dashed line marks 50%.</p>
    ${plot(routes)}
    <details><summary>View exact scores and 95% intervals</summary>
    ${table(['Model','Same mode','Other mode'],Object.entries(modelNames).map(([k,name])=>[name,...[routes.within,routes.cross].map(r=>{
      const m=r.models[k];return pct(m.mean)+' ('+bounds(m.interval,pct)+')';
    })]),numbers)}</details>
    <h3>How sensitive is the difference to the people sampled?</h3>
    ${table(['Resampled groups','Draws','95% interval'],[['Test only','10,000',bounds(shift.interval)],
      ['Training and test','1,000',bounds(ref.interval)]],numbers)}
    <p>The other mode scored higher in ${ref.positive} of 1,000 refits, lower in ${ref.negative} and tied in ${ref.tied}. Each draw keeps one person’s trials together across both modes. Intervals are descriptive. A range spanning zero leaves the direction uncertain.</p>`;
}

function pairedPanel(row,labels,description) {
  const changed=sumColumn(row,1)+sumColumn(row,2);
  return `<p>${description}</p>${metrics(metric('Mean change',diff(row.mean)),
    metric('95% interval',bounds(row.interval)),metric('Changed answers',num(changed)))}
    ${table(['Instruction','Both right','Gained','Lost','Both wrong'],row.cells.map((cells,i)=>[labels[i],...cells]),numbers)}
    <p>Gained means only the second model was correct. Lost means only the first was correct. These counts pool trials. The change above gives each person equal weight.</p>`;
}
function sumColumn(row,k) { return row.cells[0][k]+row.cells[1][k]; }

function screening(arm) {
  const rows=[['Verified recordings','files'],['Channel samples','samples'],['Invalid runs','invalidRuns'],
    ['Cues in valid runs','cues'],['Timing exclusions','timing'],['Amplitude exclusions','amplitude'],
    ['Trials from ineligible people','excludedTrials'],['Trials without a paired mode','unpairedTrials'],
    ['Eligible participants','eligible']];
  return table(['Screening step','Movement','Imagery'],[
    ...rows.map(([label,k])=>[label,...Object.values(arm.audits).map(a=>num(a[k]))]),
    ['Training trials',...Object.values(arm.trainTrials).map(num)],
    ['Test trials',...Object.values(arm.targets).map(t=>num(t.trials))]
  ],numbers)+`<p>Only people eligible in both modes enter this comparison. ${arm.training} were assigned to training and ${arm.held} to testing. Every run from one person stays on one side of that split.</p>`;
}

function balancePanel(arm) {
  return `<div class="eyebrow">Same-mode training · ${arm.training} training participants · ${arm.held} held out</div>
    <h2>Does balancing cue history during training help?</h2>
    <p>Both models predict from EEG alone after the cue. The second fit gives equal total weight to each combination of previous and current instructions. First cues keep their original weight.</p>
    <label class="field">Test runs<select id="ct-run">${arm.rows.map((r,i)=>
      `<option value="${i}">${i?'Run '+r.run+' only · omitted from training':'All runs · primary fit'}</option>`).join('')}</select></label>
    <div id="ct-fit" aria-live="polite"></div>
    <label class="field">Cue history<select id="ct-stratum">${options({repeat:'Repeat',switch:'Switch',first:'First cue'})}</select></label>
    <div id="ct-strata" aria-live="polite"></div>
    <p>These counts pool trials by instruction. The model receives no cue history at prediction time. Each run check trains on the other two runs from different people. Runs share participants, so their estimates overlap.</p>
    <button class="btn small" id="ct-fit-export">Export training comparison</button>`;
}

function wireBalance(el,arm,labels) {
  function changeRun() {
    const row=arm.rows[Number(el('run').value)], equal=equalHistory(row);
    const total=Object.values(row.training.counts).flat().reduce((s,n)=>s+n,0);
    el('fit').innerHTML=metrics(metric('Ordinary training',pct(row.ordinary),num(row.trials)+' test trials'),
      metric('Balanced training',pct(row.balanced),row.improved+' people higher · '+row.declined+' lower'),
      metric('Change',diff(row.balanced-row.ordinary),'95% interval · '+bounds(row.interval)))+
      `<p>Each person contributes equally after averaging both instruction recalls. The interval resamples test participants 10,000 times with training fixed.</p>
       <details><summary>Training counts and equal-history scores</summary>
       <p>Reweighting ${num(total)} training trials gives an effective size of ${num(Math.round(row.training.effective))}. This describes how concentrated the weights are. Trials from a single person can be correlated.</p>
       ${table(['Training cues',...labels],['first','repeat','switch'].map((k,i)=>[['First','Repeat','Switch'][i],...row.training.counts[k]]),numbers)}
       <p>Giving both instructions and both transitions equal weight at evaluation yields ${pct(equal.ordinary)} for ordinary training and ${pct(equal.balanced)} for balanced training. This pooled calculation excludes first cues.</p></details>`;
    function changeStratum() {
      const result=transitionSummary(row,el('stratum').value);
      const format=x=>x===null?'—':pct(x);
      el('strata').innerHTML=table(['Instruction','Trials','Ordinary recall','Balanced recall','Gained','Lost'],
        result.classes.map((r,i)=>[labels[i],num(r.n),format(r.ordinary),format(r.balanced),r.gain,r.loss]),numbers);
    }
    el('stratum').onchange=changeStratum;
    changeStratum();
  }
  el('run').onchange=changeRun;
  el('fit-export').onclick=()=>download('Cerebro-History-Balance.json',JSON.stringify(balance,null,2));
  changeRun();
}

function drawTransfer(el,report,task,mode) {
  const arm=report.tasks[task], data=arm.targets[mode], labels=tasks[task];
  const source=modeNames[other(mode)], target=modeNames[mode];
  const comparison=el('effect').value, result=data[comparison], refit=result.refit;
  const interaction=comparison==='interaction';
  const caption=interaction?'How much more does balancing help across modes than within the test mode?':
    'Train on '+(comparison==='cross'?source:target).toLowerCase()+', test on '+target.toLowerCase()+'.';
  const scores=interaction?metrics(metric('Other mode change',diff(data.cross.mean)),
    metric('Same mode change',diff(data.within.mean)),metric('Difference of changes',diff(result.mean))):
    metrics(metric('Ordinary fit',pct(result.ordinary)),metric('Balanced fit',pct(result.balanced)),
      metric('Change',diff(result.mean),'Balanced minus ordinary'));
  const limit=Math.max(1,Math.ceil(100*Math.max(...[...result.interval,...refit.interval,result.mean].map(Math.abs))));
  const points=pair=>pair.map(n=>diff(n).replace(' pp','')).join(' to ');
  const x=v=>340+184*v*100/limit;
  const marks=[result.interval,refit.interval].map(([lo,hi],i)=>{
    const y=27+41*i;
    return `<text x="2" y="${y+5}">${i?'Both groups':'Test only'}</text>
      <path d="M${x(lo)} ${y}H${x(hi)}" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/>
      <circle cx="${x(result.mean)}" cy="${y}" r="5" fill="currentColor"/>`;
  }).join('');
  const counts=interaction?'<p>Both changes use the same held-out people. A positive difference means balancing helped more, or hurt less, when training used the other mode.</p>':
    table(['Instruction','Both correct','Gained','Lost','Both wrong'],result.cells.map((row,i)=>[labels[i],...row]),numbers)+
    '<p>Gained and lost count individual trials after balancing. Accuracy averages the two instruction recalls within each person, then averages people.</p>';
  el('transfer-result').innerHTML=`
    <p>${labels.join(' / ')} · ${caption} All runs, ${arm.held} held-out people.</p>
    ${scores}
    <div class="transfer-plot" role="region" aria-label="Paired intervals in percentage points" tabindex="0">
      <svg viewBox="0 0 555 112" role="img" aria-label="Two 95% intervals with the observed change marked by dots. Exact numbers below.">
        <path d="M340 4V83" stroke="currentColor" opacity=".65" stroke-dasharray="4 4"/>${marks}
        <text x="156" y="104" text-anchor="middle">−${limit}</text>
        <text x="340" y="104" text-anchor="middle">0</text>
        <text x="524" y="104" text-anchor="middle">+${limit} pp</text>
      </svg>
    </div>
    ${table(['Resampled','Draws','95% interval (pp)'],[['Test only','10,000',points(result.interval)],
      ['Both groups','1,000',points(refit.interval)]],numbers)}
    <p>${refit.interval[0]<=0 && refit.interval[1]>=0?'The refit interval includes zero. The direction remains uncertain.':'The refit interval excludes zero in this exploratory analysis.'}
    With both groups resampled, the change was positive in ${refit.positive} draws and negative in ${refit.negative}.${refit.tied?' Ties occurred in '+refit.tied+' draws.':''}</p>
    ${counts}`;
}

function positionUncertainty(summary,refits,key) {
  if(!refits) return notice('Run refits could not be verified. These intervals hold training fixed.','warn');
  const measure=key==='change'?'interaction':key;
  const r=refits[measure];
  const format=v=>v.map(x=>diff(x).replace(' pp','')).join(' to ');
  const rows=[['Same minus other',summary[measure],r]];
  if(key==='change') rows.push(['Same position',summary.same.change,refits.same],
    ['Other position',summary.other.change,refits.other]);
  return table(['Effect','Test only','With refits'],rows.map(([label,fixed,refit])=>
    [label,format(fixed.interval),format(refit.interval)]),numbers)+
    '<p>95% intervals in percentage points. The first interval resamples test participants 10,000 times. The second resamples both groups 1,000 times and refits the models on each draw.</p>'+
    '<p>Same minus other was positive in '+r.positive+' refits, negative in '+r.negative+' and tied in '+r.tied+'. '+
    (r.interval[0]<=0&&r.interval[1]>=0?'The refit interval includes zero.':'The refit interval excludes zero in this exploratory analysis.')+'</p>';
}

function wirePosition(el,task,mode,refits) {
  const data=runTransfer.tasks[task].targets[mode], {rows,summary}=data;
  const metricNames={ordinary:'Ordinary accuracy',balanced:'Balanced training accuracy',change:'Effect of balancing'};
  const context=modeNames[data.source]+' training → '+modeNames[mode].toLowerCase()+' test';
  el('position-test').value=task+'-'+mode;
  el('position-title').textContent=context+' · '+tasks[task].join(' / ');
  let current=0;
  function detail(index) {
    current=index;
    const i=Math.floor(index/3), j=index%3, row=rows[i], cell=row.tests[j];
    for(const b of el('position-grid').querySelectorAll('button'))
      b.setAttribute('aria-pressed',String(Number(b.dataset.index)===current));
    el('position-detail').innerHTML=`
      <h3>Omit run ${row.omitted} · test run ${cell.run}</h3>
      <p>Train on runs ${rows.filter(r=>r!==row).map(r=>r.omitted).join(' and ')} with ${num(row.trainingTrials)} trials. Test on ${num(cell.trials)} trials in ${runTransfer.tasks[task].held} different people.</p>
      ${metrics(metric('Ordinary fit',pct(cell.ordinary)),metric('Balanced fit',pct(cell.balanced)),
        metric('Change',diff(cell.change.mean),'Test only · 95% interval · '+bounds(cell.change.interval)))}
      ${table(['Cue','Gained','Lost','Net correct'],cell.cells.map((v,k)=>
        [tasks[task][k],v[1],v[2],(v[1]>v[2]?'+':'')+(v[1]-v[2])]),numbers)}
      <p class="small muted">Gains and losses count trials that changed after balancing. Scores give both instructions and each person equal weight.</p>`;
  }
  function renderGrid() {
    const key=el('position-metric').value;
    const value=c=>key==='change'?diff(c.change.mean):pct(c[key]);
    const display=x=>key==='change'?diff(x.change.mean):pct(x[key]);
    const effect=summary[key==='change'?'interaction':key];
    el('position-summary').innerHTML=metrics(
      metric('Same position',display(summary.same),'3 combinations'),
      metric('Other position',display(summary.other),'6 combinations'),
      metric('Same minus other',diff(effect.mean),'Percentage points'))+
      (key==='change'?'<p>The difference compares the effect of balancing between the two groups of cells.</p>':'')+
      positionUncertainty(summary,refits,key);
    el('position-grid').innerHTML=`<table aria-label="${metricNames[key]} by omitted and tested run">
      <thead><tr><th scope="col">Omit</th>${rows[0].tests.map(c=>'<th scope="col">Test '+c.run+'</th>').join('')}</tr></thead>
      <tbody>${rows.map((row,i)=>`<tr><th scope="row">Run ${row.omitted}</th>${row.tests.map((cell,j)=>
        `<td><button type="button" data-index="${3*i+j}" aria-label="Omit run ${row.omitted}, test run ${cell.run}, ${metricNames[key]} ${value(cell)}${i===j?', same position':''}">${value(cell)}</button></td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const buttons=Array.from(el('position-grid').querySelectorAll('button'));
    buttons.forEach((btn,index)=>{
      btn.onclick=()=>detail(index);
      btn.onkeydown=event=>{
        const next={ArrowUp:index-3,ArrowDown:index+3,ArrowRight:index+1,ArrowLeft:index-1,Home:0,End:8}[event.key];
        if(next===undefined) return;
        event.preventDefault();
        if(buttons[next]) { buttons[next].focus(); detail(next); }
      };
    });
    detail(current);
  }
  el('position-metric').onchange=renderGrid;
  renderGrid();
}

function wirePca(main) {
  const root=$('#ct-pca',main);
  try { checkPca(pca,study); }
  catch { root.innerHTML=notice('The PCA comparison could not be verified.','warn'); return false; }
  const labels={post:'Spatial after cue',pre:'Spatial before cue',pca_post:'PCA after cue',pca_pre:'PCA before cue'};
  root.innerHTML=`<div class="eyebrow">Left versus right imagery · fixed cohort</div>
    <h2>Do the strongest patterns distinguish the cues?</h2>
    <p>Both models use 12 features and the same labeled training trials. The spatial filters use cue labels to find differences. Principal component analysis (PCA) learns the directions with the most variation without seeing the labels. Both classifiers still need training labels.</p>
    <div class="actions"><label class="field">Comparison<select id="ct-pca-pair">
      <option value="post">After cue · PCA versus spatial</option>
      <option value="pre">Before cue · PCA versus spatial</option>
      <option value="spatialTiming">Spatial · after versus before</option>
      <option value="pcaTiming">PCA · after versus before</option></select></label>
      <button class="btn small" id="ct-pca-export">Export PCA study</button></div>
    <div id="ct-pca-result" aria-live="polite"></div>
    <details><summary>Training variance and fit checks</summary>
    <p>Four components per band retain the following shares of variation across 2,692 training trials. High variance can come from sources unrelated to the cue.</p>
    ${table(['Band','Before cue','After cue'],['8–13 Hz','13–20 Hz','20–30 Hz'].map((band,i)=>
      [band,pct(pca.variance.pre[i].fraction),pct(pca.variance.post[i].fraction)]),numbers)}
    <p>Two decompositions recovered the same projection matrices to within 10⁻⁹. The intervals resample 43 held-out people 10,000 times with training fixed. All four comparisons reuse the same people and 1,918 test trials.</p></details>`;
  const select=$('#ct-pca-pair',root);
  function updatePca() {
    const key=select.value,[a,b]=pcaPairs[key], c=pca.contrasts[key];
    const net=c.cells.map(row=>row[1]-row[2]);
    $('#ct-pca-result',root).innerHTML=metrics(metric(labels[a],pct(pca.models[a].mean)),
      metric(labels[b],pct(pca.models[b].mean)),metric('Second minus first',diff(c.mean)),
      metric('People scoring higher',c.improved+' / '+pca.held,c.declined+' scoring lower'))+
      `<p><strong>Paired 95% interval · ${bounds(c.interval)}</strong> &nbsp; ${c.interval[0]<=0 && c.interval[1]>=0?
        'The interval includes zero. The direction remains uncertain.':'The interval excludes zero for this comparison with training fixed.'}</p>
      ${table(['Cue','Both correct','Gained','Lost','Both wrong','Net correct'],
        c.cells.map((row,i)=>[tasks.unilateral[i],...row,(net[i]>0?'+':'')+net[i]]),numbers)}
      <p>Gained means only the second model was correct. Counts pool trials while the headline gives each participant and cue class equal weight.</p>`;
  }
  select.onchange=updatePca;
  $('#ct-pca-export',root).onclick=()=>download('Cerebro-Covariance-PCA.json',JSON.stringify(pca,null,2));
  updatePca();
  return true;
}

export function renderCrossTask(main) {
  let report;
  try { report=motorReport(study,stability); }
  catch { main.innerHTML=notice('The motor study totals disagree. Results and export are disabled.','warn');return; }
  let verified=false;
  try { verified=checkBalance(balance,study,stability); } catch { /* Keep the original report available. */ }
  let positionReady=false;
  try { positionReady=verified && checkRunTransfer(runTransfer,study,balance); }
  catch { /* Preserve the other independently checked panels. */ }
  let positionReport;
  try { if(positionReady) positionReport=runReport(runTransfer,runRefits,study,balance); }
  catch { /* Fixed-training results have separate verification. */ }
  let transfer;
  if(verified) {
    try { transfer=transferReport(historyTransfer,study,balance); }
    catch { /* Earlier comparisons remain available. */ }
  }
  main.innerHTML=pageHead('Research laboratories · Human EEG','Movement and imagery',
    'Can a model trained on actual movement recognize instructions for imagined movement? Compare both directions on the same held-out people.',
    '<a class="btn" href="#research-labs">Laboratories</a><button class="btn primary" id="ct-export">Export study</button>')+
    `<section class="card">
      <div class="actions"><label class="field">Instruction pair<select id="ct-task"><option value="unilateral">Left versus right fist</option><option value="bilateral">Both fists versus both feet</option></select></label>
      <label class="field">Test recordings<select id="ct-mode"><option value="imagery">Imagery</option><option value="execution">Movement</option></select></label></div>
      <div id="ct-score" aria-live="polite"></div>
    </section>
    <section class="card"><div class="eyebrow">Cue history · other training mode</div><h2>What if the cue switched less often?</h2>
      <p>Change the share of trials where the instruction differs from the previous one. This recalculates pooled recall from observed counts, giving both instructions equal weight within each transition. First cues are excluded.</p>
      <label class="field">Switch share <output id="ct-value" for="ct-rate"></output>
        <input id="ct-rate" type="range" min="0" max="100" value="50" step="1"></label>
      <div class="actions"><button class="btn small" id="ct-equal">Equal repeats and switches</button>
        <button class="btn small" id="ct-observed">Use rounded study share</button></div>
      <div id="ct-history"></div>
      <details><summary>Correct and total counts by instruction</summary><div id="ct-counts"></div></details>
    </section>
    <section class="card" id="ct-pca"></section>
    <section class="card" id="ct-balance"></section>
    <section class="card" id="ct-transfer">
      <div class="eyebrow">Cue history · paired refits</div>
      <h2>Does balancing help across movement and imagery?</h2>
      <p>Each refit resamples training and test participants, recalculates cue weights and learns the spatial filters again. The test selection also updates the rest of the page.</p>
      <div class="actions"><label class="field">Test group<select id="ct-transfer-test">
        <option value="unilateral-imagery">Left / right · imagery</option>
        <option value="unilateral-execution">Left / right · movement</option>
        <option value="bilateral-imagery">Fists / feet · imagery</option>
        <option value="bilateral-execution">Fists / feet · movement</option>
      </select></label><label class="field">Balancing comparison<select id="ct-effect">
        <option value="cross">Train on the other mode</option>
        <option value="within">Train on the same mode</option>
        <option value="interaction">Other change minus same change</option>
      </select></label><button class="btn small" id="ct-transfer-export">Export paired refits</button></div>
      <div id="ct-transfer-result" aria-live="polite"></div>
    </section>
    <section class="card" id="ct-position">
      <div class="eyebrow" id="ct-position-title"></div>
      <h2>Does it matter which run we leave out?</h2>
      <p>Each mode has three runs. Omit one training run and test on the other mode in different people. The diagonal compares runs in the same position, such as the first movement run and the first imagery run.</p>
      <div class="actions"><label class="field">Test group<select id="ct-position-test"></select></label>
        <label class="field">Grid values<select id="ct-position-metric">
          <option value="ordinary">Ordinary fit</option><option value="balanced">Balanced fit</option>
          <option value="change">Change after balancing</option>
        </select></label>
        <button class="btn small" id="ct-position-export">Export run study</button>
      </div>
      <div id="ct-position-summary" aria-live="polite"></div>
      <p>Select a cell or use the arrow keys to inspect the paired results. Each column reuses the same test trials.</p>
      <div class="ct-run-layout"><div id="ct-position-grid"></div><div id="ct-position-detail" aria-live="polite"></div></div>
      <details><summary>How the comparison works</summary>
        <p>All models train on two runs from 60 people. Compare the three diagonal cells with the six remaining cells. Each test position counts equally within each person. The same participant draws are used throughout. Training size in trials can vary slightly because of screening. This study cannot separate run order from changes in attention, artifacts or other conditions.</p>
      </details>
    </section>
    <section class="card"><h2>Which answers changed?</h2>
      <div class="actions"><label class="field">Paired comparison<select id="ct-pair">${options(contrasts)}</select></label>
      <label class="field">Training data<select id="ct-route"><option value="cross">Other mode</option><option value="within">Same mode</option></select></label></div>
      <div id="ct-pairs" aria-live="polite"></div>
      <h3>How does the instruction mix affect the result?</h3>
      <p>Keep each model’s observed recall for each instruction fixed. Change the share of the first instruction and see how pooled accuracy changes. The equal-person estimate above stays fixed.</p>
      <label class="field"><span id="ct-share-label"></span><output id="ct-share-value" for="ct-share"></output>
        <input id="ct-share" type="range" min="0" max="100" step="1" value="50"></label>
      <div id="ct-mix"></div>
    </section>
    <section class="card"><h2>Source and screening</h2>
      ${metrics(metric('Verified recordings',num(study.totals.files)),metric('People in release','109'),
        metric('Channel samples',num(study.totals.samples)))}
      <p>The release includes 218 baseline recordings counted only in the inventory. Each person contributed repeated measurements. The training and test counts below refer to the selected task.</p>
      <div id="ct-screen"></div>
      ${notice('The models predict instructions. Visual targets, cue order and muscle activity can all affect predictions. These results do not establish voluntary control or clinical performance.','warn')}
      <details><summary>Methods and reproducibility</summary>
      <p>Ten electrodes, three frequency bands and four spatial components per band. Two-second windows begin 2.25 seconds before or 0.75 seconds after the cue. The history model uses cue position and the previous instruction. Ridge regression and spatial filters are fitted on training participants only. Another numerical solver checks every prediction in the main study.</p>
      <p>Compare the JSON from the offline analysis or a study export with this reference. The comparison runs on your device. A match checks aggregate values only.</p>
      <label class="field">Local JSON report<input type="file" id="ct-file" accept=".json,application/json"></label>
      <p role="status" id="ct-status"></p></details>
      <p class="small muted">Uses information from <a href="https://doi.org/10.13026/C28G6P">Schalk G (2009), PhysioNet EEGMMIDB 1.0.0</a> · <a href="https://physionet.org/content/eegmmidb/view-license/1.0.0/">ODC-By 1.0</a>. BCI2000, Schalk et al. (2004). PhysioNet, Pollard et al. (2026).</p>
    </section>`;
  const el=k=>$('#ct-'+k,main);
  if(!transfer) el('transfer').innerHTML=notice('The paired training refits could not be verified.','warn');
  else el('transfer-export').onclick=()=>download('Cerebro-History-Transfer.json',JSON.stringify(transfer,null,2));
  function changeTest(event) {
    const [pair,recording]=event.target.value.split('-');
    el('task').value=pair;
    el('mode').value=recording;
    update();
  }
  if(transfer) el('transfer-test').onchange=changeTest;
  if(positionReady) {
    el('position-test').innerHTML=Object.keys(tasks).flatMap(task=>['imagery','execution'].map(mode=>
      '<option value="'+task+'-'+mode+'">'+(task==='unilateral'?'Left / right':'Fists / feet')+' · '+modeNames[mode].toLowerCase()+'</option>')).join('');
    el('position-test').onchange=changeTest;
    el('position-export').onclick=()=>download('Cerebro-Run-Transfer.json',JSON.stringify(positionReport || runTransfer,null,2));
  } else el('position').innerHTML=notice('The run study could not be verified.','warn');
  function update() {
    const task=el('task').value, mode=el('mode').value, arm=study.tasks[task], target=arm.targets[mode];
    const ref=stability[task].targets[mode], rows=Object.entries(ref.transitions);
    el('score').innerHTML=scorePanel(arm,target,mode,ref);
    const fit=verified && balance.tasks[task][mode];
    el('balance').innerHTML=fit?balancePanel(fit):notice('The training comparison could not be verified.','warn');
    if(transfer) {
      el('transfer-test').value=task+'-'+mode;
      el('effect').onchange=()=>drawTransfer(el,transfer,task,mode);
      el('effect').onchange();
    }
    if(positionReady) wirePosition(el,task,mode,positionReport?.refits[task].targets[mode]);
    if(fit) wireBalance(el,fit,tasks[task]);
    el('screen').innerHTML=screening(arm);
    const totals=kind=>ref.transitions.history.cells[kind].reduce((s,c)=>s+c[1],0);
    const share=totals('switch')/(totals('switch')+totals('repeat'));
    function history() {
      const rate=Number(el('rate').value);
      el('value').textContent=rate+'%';
      el('history').innerHTML=`<p>Observed switch share was ${pct(share)}. Observed accuracy uses the original class mix, so matching the switch share alone can yield a small difference.</p>`+
        table(['Model','Observed accuracy','Reweighted recall'],rows.map(([key,v])=>[modelNames[key],pct(v.observed),pct(reweight(v,rate/100))]),numbers);
    }
    el('counts').innerHTML=table(['Model','Transition',...tasks[task]],rows.flatMap(([key,m])=>
      ['first','repeat','switch'].map(kind=>[modelNames[key],kind,...m.cells[kind].map(c=>c.join(' / '))])),{numeric:[2,3]});
    el('rate').oninput=history;
    el('equal').onclick=()=>{el('rate').value=50;history();};
    el('observed').onclick=()=>{el('rate').value=Math.round(100*share);history();};
    history();
    const pairs=()=>{
      const key=el('pair').value;
      el('route').disabled=key==='shift';
      const shift=key==='shift';
      const description=shift?'First, train on the same mode. Then train on the other mode. Both models use EEG after the cue.':
        ({timing:'Compare EEG before the cue with EEG after it.',order:'Compare cue history alone with EEG after the cue.',
          increment:'Start with cue history and EEG before the cue. Then add EEG after it.'})[key];
      const pair=shift?target.shift:target.routes[el('route').value].contrasts[key];
      el('pairs').innerHTML=pairedPanel(pair,tasks[task],description);
      const labels=tasks[task], slider=el('share');
      el('share-label').textContent=labels[0]+' share ';
      slider.oninput=()=>{
        const share=Number(slider.value)/100, mix=instructionMix(pair.cells,share);
        el('share-value').textContent=pct(share)+' · '+labels[1]+' '+pct(1-share);
        el('mix').innerHTML=metrics(metric('First model',pct(mix.first)),metric('Second model',pct(mix.second)),
          metric('Pooled change',diff(mix.change)))+
          table(['Instruction','Trials','First recall','Second recall','Change'],mix.rows.map((r,i)=>
            [labels[i],num(r.n),pct(r.first),pct(r.second),diff(r.change)]),numbers)+
          '<p>'+labels[0]+' accounted for '+pct(mix.observed)+' of observed trials. '+
          (mix.crossover===null?'Neither model switches from leading to trailing as the share changes.':
            'The two models tie at a '+pct(mix.crossover)+' share of '+labels[0].toLowerCase()+' trials.')+
          ' This calculation uses pooled class counts. It does not model how people respond to a different sequence.</p>';
      };
      slider.oninput();
    };
    el('pair').onchange=el('route').onchange=pairs;
    pairs();
  }
  el('mode').onchange=el('task').onchange=update;
  el('export').onclick=()=>download('Cerebro-Movement-Imagery.json',JSON.stringify(report,null,2));
  const pcaReady=wirePca(main);
  let revision=0;
  el('file').onchange=async()=>{
    const current=++revision, file=el('file').files[0], status=el('status');
    status.textContent='';
    if(!file) return;
    try {
      if(file.size>131072)throw new Error();
      const data=JSON.parse(await file.text());
      if(current!==revision)return;
      const match=[['Full study',report],['Main study',study],['Unilateral sensitivity',stability.unilateral],
        ['Bilateral sensitivity',stability.bilateral],
        ...(positionReady?[['Run study',runTransfer]]:[]),
        ...(positionReport?[['Complete run study',positionReport],['Run refit bundle',runRefits],['Left/right run refit',runRefits.unilateral],
          ['Fists/feet run refit',runRefits.bilateral]]:[]),
        ...(transfer?[['Paired refit report',transfer],['Unilateral refit report',transfer.tasks.unilateral],
          ['Bilateral refit report',transfer.tasks.bilateral]]:[]),
        ...(verified?[['Training comparison',balance]]:[]),...(pcaReady?[['PCA study',pca]]:[])].find(([,expected])=>sameReport(data,expected));
      status.textContent=match?match[0]+' matches the reviewed aggregate.':'This report differs from the reviewed results.';
    } catch { if(current===revision)status.textContent='Choose a valid study JSON file up to 128 KiB.'; }
  };
  update();
}
