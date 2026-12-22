import {forestPanel,wireForest} from './sleep-forest.mjs';
import {linearPanel,wireLinear} from './sleep-linear.mjs';
import {sleepPanel,wakeTable,wireSleepPairs} from './sleep-overlap.mjs';
import { $, pageHead, metric, table, download } from '../ui.mjs';
import { cohorts,modelNames,sleepModels,sleepScopes,stages,motorReport,sleepReport } from '../../../lib/eeg-sensitivity.mjs';

const pct = v => v == null ? 'Undefined' : (100*v).toFixed(1)+'%';
const number = n => n.toLocaleString('en-US');
const plus = n => (n>0?'+':'')+number(n);
const points = n => (n>0?'+':'')+(100*n).toFixed(2)+' pp';
const range = ns => ns.map(number).join(' – ');
const options = list => Object.entries(list).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');

export function cueEvidence(report) {
  const {overlap,comparison}=report;
  if(overlap.kind==='margins')return '<p>Only separate class counts are available for this selection. The ranges below describe possible overlap.</p>';
  const observed=overlap.kind==='measured';
  const format=observed?number:range;
  const rows=[...overlap.rows,overlap.total].map((r,i)=>[['Left','Right','All'][i],
    format(r.bothCorrect),format(r.corrected),format(r.lost),format(r.bothWrong)]);
  const via=overlap.via?.map(k=>modelNames[k]).join(', ');
  const paths=overlap.paths?.map(path=>path.map(k=>modelNames[k]).join(' → ')).join('. ');
  const gains=observed?0:(comparison.corrected[1]-comparison.corrected[0])-
    (overlap.total.corrected[1]-overlap.total.corrected[0]);
  const explanation=observed?
    'These counts come from paired predictions on the original trials. A correction means only B was right. A loss means only A was right.':
    (via?'We split each hand by whether '+via+' was correct and combined the bounds.':
      'A difference between the endpoints requires a change along the following path. '+paths+'.')+
    (gains?' The correction and loss ranges each narrow by '+number(gains)+' trials.':' The additional counts leave the original ranges unchanged.')+
    ' We have no direct pair counts for this selection.';
  return '<h3>'+(observed?'Measured on the same trials':'Possible overlap using other measured pairs')+'</h3>'+
    '<p>'+explanation+' The cue slider does not change these counts.</p>'+
    table(['Cue','Both right','Corrected','Lost','Both wrong'],rows,{numeric:[1,2,3,4]});
}

export function focusTables(container,label){
  for(const [i,box] of container.querySelectorAll('.table-wrap').entries()){
    box.tabIndex=0;
    box.setAttribute('role','region');
    box.setAttribute('aria-label',label+' · '+(i+1)+' · '+box.querySelector('th').textContent);
  }
}

function impact(report,labels,unit) {
  const c=report.comparison;
  const split=report.scope==='full'?report.windowComparison:null;
  const limits=split?.refined ?? c;
  return (report.overlap?cueEvidence(report):'')+
    '<h3>Bounds from separate error tables</h3><div class="metrics">'+metric('Net correct',plus(c.net),number(c.n)+' '+unit)+
    metric('Possible corrections',range(limits.corrected),'Wrong in A, right in B')+
    metric('Possible losses',range(limits.lost),'Right in A, wrong in B')+'</div>'+
    table(['Reference', 'Count','A correct','B correct','Net','Recall change','Corrections','Losses'],
    c.rows.map((r,i)=>[labels[i],number(r.support),number(r.baseline),number(r.alternative),
      plus(r.net),points(r.recallChange),range(i===0 && split?split.refinedWake.corrected:r.corrected),
      range(i===0 && split?split.refinedWake.lost:r.lost)]),{numeric:[1,2,3,4,5,6,7]})+
    (split?'<p>Wake counts combine separate bounds inside and outside the sleep context.</p>':'')+
    '<p>These ranges use class totals alone. They describe possible counts and carry no confidence level.</p>'+
    '<details><summary>How the bounds work</summary><p>For each reference class with n cases, let a and b denote correct counts. Both models must be right on at least max(0, a + b − n) and at most min(a, b) cases. Subtract that overlap from b for corrections and from a for losses. We add the class bounds. Corrections and losses move together because their difference is fixed.</p></details>';
}

function tieAnalysis(report,labels) {
  const {distance,shares,canReverse}=report.observedAccuracyTie;
  const c=report.comparison;
  if(distance===null)return '<p>Model '+(c.net>0?'B':'A')+
    ' has higher recall in every class. No mix of these classes can erase its accuracy lead.</p>';
  if(distance===0)return '<p>Observed accuracy is tied. '+
    (canReverse?'Changing the mix can favor either model.':'Recall is identical in every class.')+'</p>';
  const text=canReverse?'A larger shift can reverse the ranking.':'A change in shares can tie the models but cannot reverse their ranking.';
  const exact=p=>(100*p).toFixed(2)+'%';
  return '<p>Starting from the observed mix, at least <strong>'+exact(distance)+
    '</strong> of the total share must move between classes to tie on pooled accuracy. '+text+'</p>'+
    table(['Reference','Observed share','One nearest tie','Shift'],c.rows.map((r,i)=>
      [labels[i],exact(r.support/c.n),exact(shares[i]),points(shares[i]-r.support/c.n)]),{numeric:[1,2,3]})+
    '<details><summary>How to read the shift</summary><p>Keep recall within each class fixed. Move share from classes where the leading model has the largest recall advantage to a class where it does worst relative to the other model. Stop at equal accuracy. The amount moved is half the sum of the absolute shifts, called total variation distance.</p>'+
    '<p>All class proportions can vary, including dropping to zero. This calculation starts from the observations even when you adjust the scenario above. It describes a mathematical limit. It cannot tell us whether such a mix would occur in practice or when macro F1 would tie.</p></details>';
}

function chart(r) {
  const [l,h]=r.comparison.rows.map(row=>row.recallChange);
  const q=r.baseline.shares[1], limit=Math.max(.02, Math.ceil(Math.max(Math.abs(l),Math.abs(h))*100)/100);
  const x=v=>68+v*588, y=v=>110-83*v/limit;
  const ticks=[0,.25,.5,.75,1];
  const label='Pooled accuracy change from A to B. '+points(l)+' for left cues and '+points(h)+' for right cues.';
  return `<div class="transfer-plot"><svg viewBox="0 0 720 259" role="img" aria-label="${label}">
    ${ticks.map(t=>`<path d="M${x(t)} 23V198" stroke="currentColor" opacity=".15"/>
      <text x="${x(t)}" y="221" text-anchor="middle">${100*t}%</text>`).join('')}
    ${[-limit,0,limit].map(t=>`<path d="M68 ${y(t)}H656" stroke="currentColor" opacity="${t?.14:.55}"/>
      <text text-anchor="end" x="58" y="${y(t)+5}">${Math.round(100*t)} pp</text>`).join('')}
    <path d="M68 ${y(l)} L656 ${y(h)}" stroke="var(--accent)" stroke-width="3" fill="none"/>
    ${r.equalAtRight!==null?`<path d="M${x(r.equalAtRight)} 23V198" stroke="var(--accent-2)" stroke-dasharray="4 4"/>`:''}
    <path d="M${x(q)} 198V${y(r.delta)}" stroke="currentColor" stroke-dasharray="2 3"/>
    <circle cx="${x(q)}" cy="${y(r.delta)}" r="6" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="2"/>
    <text x="362" y="249" text-anchor="middle">Right-hand cues · pooled accuracy change in percentage points</text>
  </svg></div>`;
}

function motorScenario(r) {
  const note=r.alwaysEqual?'The models have identical recall on both sides.':
    r.equalAtRight!==null?'The ranking reverses at '+(100*r.equalAtRight).toFixed(2)+'% right-hand cues. The dashed vertical line marks that point.':
    'The ranking does not reverse between 0% and 100% right-hand cues.';
  return '<div class="metrics">'+metric('A · accuracy',pct(r.baseline.accuracy))+
    metric('B · accuracy',pct(r.alternative.accuracy))+metric('B minus A',points(r.delta))+'</div>'+
    chart(r)+'<p>'+note+'</p>'+
    table(['Cue','Share','A precision','B precision','A predicted','B predicted'],['Left','Right'].map((label,i)=>
      [label,...[r.baseline.shares[i],r.baseline.precision[i],r.alternative.precision[i],r.baseline.predicted[i],r.alternative.predicted[i]].map(pct)]),{numeric:[1,2,3,4,5]})+
    '<p class="small muted">The original participant-mean balanced accuracy changed by '+points(r.personMeanBalancedChange)+
    '. The chart pools trials and keeps recall for each side fixed. A different cue schedule may also affect the responses and cue history.</p>';
}

function sleepScenario(r) {
  return '<div class="metrics">'+metric('A · macro F1',pct(r.baseline.macroF1))+
    metric('B · macro F1',pct(r.alternative.macroF1))+metric('Macro F1 change',points(r.macroF1Change))+
    metric('Accuracy change',points(r.delta))+'</div>'+
    table(['Stage','Observed','Scenario','A precision','B precision','A F1','B F1'],stages.map((s,i)=>[s,
      ...[r.observed[i],r.baseline.shares[i],r.baseline.precision[i],r.alternative.precision[i],r.baseline.f1[i],r.alternative.f1[i]].map(pct)]),{numeric:[1,2,3,4,5,6]})+
    '<p>Changing stage proportions affects precision and F1 even when stage recall stays fixed. The wake slider holds the mix of the four sleep stages constant.</p>';
}

export function renderSensitivity(main,sleep=false) {
  const names=sleep?sleepModels:modelNames;
  const scopes=sleep?sleepScopes:Object.fromEntries(Object.entries(cohorts).map(([k,[label]])=>[k,label]));
  main.innerHTML=pageHead('Research / Human EEG',sleep?'Sleep-stage sensitivity':'Hand-cue sensitivity',
    'Compare two models on the same cases. Inspect which classes gained or lost correct predictions, then change the class mix.',
    '<a class="btn" href="#research-labs">Laboratories</a>')+
    '<div class="actions"><a class="btn" href="#research-labs/'+(sleep?'sleep-validation':'eeg-transfer')+'">Original study</a>'+
    '<a class="btn" href="#research-labs/'+(sleep?'cue-sensitivity':'sleep-sensitivity')+'">'+(sleep?'Hand-cue sensitivity':'Sleep-stage sensitivity')+'</a></div>'+
    `<section class="card"><div class="eyebrow">Observed counts · fixed predictions</div>
      <h2>${sleep?'What do the forest totals tell us?':'Which hand cues changed?'}</h2>
      <label class="field">Evaluation group<select id="sens-group">${options(scopes)}</select></label>
      <div class="grid2"><label class="field">A · Reference model<select id="sens-a"></select></label>
        <label class="field">B · Comparison model<select id="sens-b"></select></label></div>
      <p id="sens-context"></p><div id="sens-impact" aria-live="polite"></div></section>
    ${sleep?'<section class="card" id="sens-wake" aria-live="polite"></section>'+forestPanel:''}
    <section class="card"><div class="eyebrow">Sensitivity analysis · fixed conditional rates</div>
      <h2>${sleep?'How does time awake affect the scores?':'Does the cue mix change the ranking?'}</h2>
      ${sleep?'<label class="field">Stage proportions<select id="sens-target"><option value="observed">Observed</option><option value="equal">Five equal stages</option><option value="wake">Adjust wake share</option></select></label>':''}
      <div id="sens-slider"><label for="sens-share">${sleep?'Wake':'Right-hand cues'} · <output id="sens-value" for="sens-share"></output></label>
      <input type="range" id="sens-share" min="${sleep?1:0}" max="${sleep?99:100}" step="1" value="${sleep?20:50}"></div>
      <div id="sens-scenario" aria-live="polite"></div>
      <p class="small muted">This calculation uses the published aggregate tables. It neither fits models nor estimates performance in new people. Each person can contribute many observations.</p>
    </section>
    <section class="card"><div class="eyebrow">All class proportions · observed starting point</div>
      <h2>How much would the mix have to change for an accuracy tie?</h2>
      <div id="sens-tie" aria-live="polite"></div>
      <div class="actions"><button class="btn primary" id="sens-export">Export analysis</button><button class="btn" id="sens-reset">Reset comparison</button></div>
    </section>${sleep?linearPanel+sleepPanel:''}`;
  const get=id=>$('#sens-'+id,main);
  const a=get('a'),b=get('b'),group=get('group'),share=get('share'),target=get('target');
  let report;
  function update(controls=true) {
    const key=group.value, q=Number(share.value)/100;
    get('value').textContent=pct(q);
    get('slider').hidden=sleep && target.value!=='wake';
    report=sleep?sleepReport(key,a.value,b.value,target.value,q):motorReport(key,a.value,b.value,q);
    if(controls) {
      const text={calibrated:'Personal models trained on day T. Frozen models used PhysioNet training data.',
        source:'The cue history model sees the previous cue and trial number only.',
        cho:'Muscle models use within-study validation. The EEG models transferred from PhysioNet.',
        sensitivity:'This uses the original authors’ exclusions without the extra amplitude screen.',
        sleepContext:'The subset depends on known sleep labels. It reuses the full-recording predictions.'};
      get('context').textContent=report.participants+' participants. '+(text[key]||'')+
        (sleep?' The same person may appear on two nights.':' Visual cues and instructed side coincide.');
      if(sleep)get('wake').innerHTML=wakeTable(report);
      get('tie').innerHTML=tieAnalysis(report,sleep?stages:['Left','Right']);
      get('impact').innerHTML=impact(report,sleep?stages:['Left','Right'],sleep?'windows':'trials');
    }
    if(controls){
      for(const [id,title] of [['impact','Error comparison'],['tie','Accuracy tie'],['wake','Wake comparison']]){
        const section=get(id);
        if(section)focusTables(section,title);
      }
    }
    get('scenario').innerHTML=sleep?sleepScenario(report):motorScenario(report);
    focusTables(get('scenario'),'Class proportions');
  }
  function select(changed) {
    if(a.value===b.value) {
      const other=changed===a?b:a;
      other.value=Array.from(other.options).find(o=>o.value!==changed.value).value;
    }
    update();
  }
  function reset() {
    const keys=sleep?Object.keys(names):Object.keys(cohorts[group.value][1].models);
    a.innerHTML=b.innerHTML=options(Object.fromEntries(keys.map(k=>[k,names[k]])));
    a.value=sleep?'eeg':'post';b.value=sleep?'combined':'spatial';
    share.value=sleep?'20':'50';if(sleep)target.value='observed';
    update();
  }
  group.onchange=reset;a.onchange=()=>select(a);b.onchange=()=>select(b);
  share.oninput=()=>update(false);if(sleep)target.onchange=()=>update(false);
  get('reset').onclick=reset;
  get('export').onclick=()=>download('Cerebro-'+(sleep?'Sleep':'Cue')+'-Sensitivity.json',JSON.stringify(report,null,2));
  if(sleep){wireForest(get,focusTables);wireLinear(get);wireSleepPairs(get);}
  reset();
}
