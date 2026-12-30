import { telemetry } from '../../../lib/sleep-telemetry-evidence.mjs';
import { $, pageHead, metric, table, notice, download } from '../ui.mjs';
import { evidence as study } from '../../../lib/sleep-evidence.mjs';
import { localPanel,attachNight } from './sleep-recording.mjs';

const methods={eeg:'EEG',combined:'EEG and EOG',eog:'EOG',progress:'Recording progress'};
const stages=['Wake','Stage 1','Stage 2','Stages 3 + 4','REM'];
const short=['W','1','2','3 + 4','R'];
const pct=x=>(x*100).toFixed(1)+'%';
const count=x=>x.toLocaleString('en-US');
const delta=x=>(x>0?'+':'')+(100*x).toFixed(2);
const interval=v=>v.map(pct).join(' to ');

function matrix(root,r,unit) {
  const byColumn=r.confusion.map((_,i)=>r.confusion.reduce((sum,row)=>sum+row[i],0));
  const buttons=r.confusion.map((row,i)=>`<tr><th scope="row">${short[i]}</th>${row.map((n,j)=>{
    const fraction=n/Math.max(1,unit==='precision'?byColumn[j]:r.support[i]);
    return `<td><button data-i="${i}" data-j="${j}" aria-label="Reference ${stages[i]}, predicted ${stages[j]}, ${count(n)} windows" style="--share:${(100*fraction).toFixed(2)}%">${unit==='counts'?count(n):pct(fraction)}</button></td>`;
  }).join('')}</tr>`).join('');
  root.innerHTML=`<div class="table-wrap"><table class="sleep-map"><caption>Technician ratings by row · model predictions by column</caption>
    <thead><tr><th scope="col">Ref.</th>${short.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${buttons}</tbody></table></div><p id="sleep-cell" role="status"></p>`;
  const detail=button=>{
    const i=+button.dataset.i,j=+button.dataset.j,n=r.confusion[i][j];
    root.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');
    button.setAttribute('aria-pressed','true');
    $('#sleep-cell',root).textContent=`${stages[i]} rated → ${stages[j]} predicted · ${count(n)} windows · ${pct(n/r.support[i])} of this reference stage · ${pct(n/Math.max(1,byColumn[j]))} of this predicted stage.`;
  };
  for(const button of root.querySelectorAll('button'))button.onclick=()=>detail(button);
  detail(root.querySelector('[data-i="1"][data-j="2"]'));
}

function refresh(main) {
  const scope=$('#sleep-scope',main).value,method=$('#sleep-method',main).value;
  const group=study[scope],r=group.models[method];
  $('#sleep-metrics',main).innerHTML=`<div class="metrics">${metric('Macro F1',pct(r.macroF1),'95% interval '+interval(r.bootstrap95.macroF1))}
    ${metric('Accuracy',pct(r.accuracy),count(group.epochs)+' scored windows')}
    ${metric('Balanced accuracy',pct(r.balanced),'Mean stage recall')}
    ${metric('Cohen’s κ',r.kappa.toFixed(3),'Chance-adjusted agreement')}</div>`+
    (scope==='full'?'<p>All retained windows count, including long wake periods. Macro F1 gives each stage equal weight.</p>':
      notice('This subset uses the first and last known sleep labels plus 30 minutes on each side. It reuses the original predictions and cannot be selected in advance.','warn'));
  $('#sleep-stages',main).innerHTML=table(['Stage','Reference windows','Precision','Recall','F1'],
    stages.map((stage,i)=>[stage,count(r.support[i]),pct(r.precision[i]),pct(r.recall[i]),pct(r.f1[i])]),{numeric:[1,2,3,4]});
  $('#sleep-comparison',main).innerHTML=table(['Input','Macro F1','95% interval','Accuracy','Cohen’s κ'],
    Object.entries(methods).map(([key,name])=>{
      const model=group.models[key];
      return [key===method?`<strong>${name}</strong>`:name,pct(model.macroF1),interval(model.bootstrap95.macroF1),pct(model.accuracy),model.kappa.toFixed(3)];
    }),{numeric:[1,2,3,4]})
    +'<h3>Paired changes in macro F1</h3>'+table(['Inputs','Percentage points','95% interval'],
      Object.entries(group.differences).map(([key,r])=>[key.split('-').map(k=>methods[k]).join(' minus '),delta(r.change),r.bootstrap95.map(delta).join(' to ')]),{numeric:[1,2]});
  const draw=()=>matrix($('#sleep-map',main),r,$('#sleep-unit',main).value);
  $('#sleep-unit',main).onchange=draw;draw();
}

export function renderSleep(main){
  const a=study.audit;
  main.innerHTML=pageHead('Research / Sleep physiology','Where do sleep-stage ratings disagree?',
    'Compare technician ratings with five-stage predictions across 153 nights from 78 people. Each person was held out of training for both nights when available.')
    +'<p><a href="#research-labs">All laboratories</a> · <a href="#research-labs/sleep-review">Review sleep results</a> · <a href="#research-labs/sleep-transfer">Compare sleep studies</a> · <a href="#research-labs/sleep-sensitivity">Sleep-stage sensitivity</a> · <a href="#research-labs/eeg-transfer">EEG transfer</a></p>'
    +`<section class="card"><div class="eyebrow">Sleep Cassette · 30-second windows · five participant folds</div>
    <h2>Agreement on held-out people</h2>
    <p>Wake makes up ${pct(study.full.models.eeg.support[0]/study.full.epochs)} of the full sample. Stage 1 was the hardest stage for EEG alone, with an F1 of ${pct(study.full.models.eeg.f1[1])}. Adding the eye channel raised overall macro F1 by ${delta(study.full.differences['combined-eeg'].change)} percentage points.</p>
    <div class="grid2 fc-grid"><label class="field">Evaluation window<select id="sleep-scope"><option value="full">Full recordings</option><option value="sleepContext">Sleep with 30-minute margins</option></select></label>
    <label class="field">Model input<select id="sleep-method">${Object.entries(methods).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label></div>
    <div id="sleep-metrics" aria-live="polite"></div>
    <div id="sleep-stages"></div>
    <p>Precision asks how often the model’s prediction agreed with the technician. Recall asks how often it found a technician-rated stage. F1 is their harmonic mean.</p></section>
    <section class="card"><h2>Inspect the errors</h2>
    <label class="field">Display<select id="sleep-unit"><option value="recall">Share of reference stage</option><option value="precision">Share of predictions</option><option value="counts">Window count</option></select></label>
    <div id="sleep-map"></div><p class="muted small">Select a cell to inspect both percentages. Shading shows row shares in count mode. W means wake and R means REM.</p></section>
    <section class="card"><h2>What do the eye channels add?</h2>
    <p>The primary model uses Fpz-Cz and Pz-Oz. The horizontal eye channel (EOG) can also pick up brain activity. The progress control uses only the elapsed fraction of the recording.</p>
    <div id="sleep-comparison"></div>
    <p>Intervals resample people 10,000 times with their nights together. Predictions stay fixed. The intervals omit uncertainty from retraining.</p></section>
    <section class="card"><div class="eyebrow">External evaluation · Sleep Telemetry</div>
    <h2>Do the linear models transfer to another study?</h2>
    <p>We trained four linear models on 153 Sleep Cassette nights, then evaluated 44 hospital nights from 22 people. The models above use trees. Only linear models enter this comparison.</p>
    <label class="field">Telemetry evaluation window<select id="telemetry-window"><option value="full">Full recordings · primary</option><option value="sleepContext">Sleep with 30-minute margins</option></select></label>
    <div id="telemetry-results" aria-live="polite"></div>
    <details id="telemetry-design"><summary>Alignment, exclusions and uncertainty</summary>
    <p>Two readers agreed on ${count(telemetry.audit.epochs)} complete epochs. We discarded ${telemetry.trailingSeconds} trailing seconds, ${count(telemetry.audit.unknown)} unscored epochs, ${count(telemetry.audit.movement)} movement epochs and ${count(telemetry.audit.amplitude)} epochs outside the signal range.</p>
    <p>Each of 10,000 bootstrap samples keeps both nights together. Intervals condition on fixed models. We pooled placebo and temazepam nights. These estimates cannot establish a drug effect or rule out overlap of individuals across studies.</p></details>
    <button class="btn" id="telemetry-export">Export Sleep Telemetry results</button></section>
    <section id="sleep-checkpoint" class="card" style="overflow-wrap:anywhere"></section>
    <section id="sleep-repeatability" class="card" style="overflow-wrap:anywhere"></section>
    ${localPanel}
    <section class="card"><h2>Study design and exclusions</h2>
    <p>Of ${count(a.total)} windows, ${count(a.unknown)} were unscored, ${count(a.movement)} marked movement and ${count(a.amplitude)} failed the signal range check. The same ${count(study.full.epochs)} windows entered all four models.</p>
    <p>Each signal contributes absolute log power and relative power in six frequency bands. Each of the five folds fits 150 extremely randomized trees per model with balanced class weights.</p>
    ${table(['Test fold','People','Retained windows'],study.folds.map((f,i)=>[i+1,f.people,count(f.epochs)]),{numeric:[0,1,2]})}
    ${notice('These historical Rechtschaffen–Kales ratings combine stages 3 and 4 here. Agreement in this single cohort does not establish performance under current clinical scoring standards. Research use only.','warn')}
    <p>Uses information from <a href="https://doi.org/10.13026/C2X676">Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet</a> under <a href="${study.licenseUrl}">ODC-By 1.0</a>.</p>
    <button class="btn" id="sleep-export">Export aggregate results</button></section>`;
  for(const key of ['method','scope'])$('#sleep-'+key,main).onchange=()=>refresh(main);
  $('#sleep-export',main).onclick=()=>download('Cerebro-Sleep-Cassette.json',JSON.stringify(study,null,2));
  refresh(main);
  $('#telemetry-window',main).onchange=()=>external(main);
  $('#telemetry-export',main).onclick=()=>download('Cerebro-Sleep-Telemetry.json',JSON.stringify(telemetry,null,2));
  external(main);
  attachNight(main);
  const checkpoint=$('#sleep-checkpoint',main),windowSelector=$('#telemetry-window',main);
  import('./sleep-checkpoint.mjs').then(m=>m.mountSleepCheckpoint(checkpoint,windowSelector)).catch(()=>{
    checkpoint.innerHTML=notice('The checkpoint comparison could not be verified. Earlier study results remain available.','warn');
  });
  const paired=$('#sleep-repeatability',main);
  import('./sleep-repeatability.mjs').then(m=>m.mountSleepRepeatability(paired)).catch(()=>{
    paired.innerHTML=notice('The paired sleep comparison could not be verified. Earlier study results remain available.','warn');
  });
}

function external(main) {
  const scope=$('#telemetry-window',main).value;
  const {models,paired:p}=telemetry.scopes[scope];
  const primary=p.personMeanChange;
  $('#telemetry-results',main).innerHTML=
    '<div class="metrics">'+metric('Paired accuracy change',delta(primary.value)+' pp','Mean across '+p.people+' people')+
    metric('95% interval',primary.bootstrap95.map(delta).join(' to '),'Percentage points')+
    metric('Scored epochs',count(p.windows),'30 seconds each')+'</div>'+
    (scope==='full'?'':notice('This secondary subset uses known sleep boundaries with 30-minute margins. It requires the reference labels.','warn'))+
    table(['Linear model','Accuracy','Macro F1','Mean recall','κ'],Object.entries(methods).map(([key,label])=>{
      const m=models[key];
      return [label,pct(m.accuracy),pct(m.macroF1),pct(m.balanced),m.kappa.toFixed(3)];
    }),{numeric:[1,2,3,4]})+
    '<h3>What changed when we added the eye channel?</h3>'+
    '<p>Each column counts the same epochs. A correction fixes an EEG error. A loss turns a correct EEG decision into an error.</p>'+
    table(['Reference','Both correct','Corrected','Lost','Both wrong'],p.stages.map((r,i)=>
      [stages[i],...[r.bothCorrect,r.corrected,r.lost,r.bothWrong].map(count)]),{numeric:[1,2,3,4]})+
    '<p>Pooling all epochs gives '+delta(p.pooledChange.value)+' percentage points. The primary estimate gives each person equal weight across both nights.</p>';
  for(const el of main.querySelectorAll('#telemetry-results .table-wrap')){
    el.tabIndex=0;
    el.setAttribute('role','region');
    el.setAttribute('aria-label',el.querySelector('th').textContent+' comparison');
  }
}
