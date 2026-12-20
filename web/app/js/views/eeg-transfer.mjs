import {transferSection,wireTransferPairs} from './transfer-pairs.mjs';
import { evidence as gaze } from '../../../lib/gaze-evidence.mjs';
import { $, download, metric, table, notice, pageHead } from '../ui.mjs';
import { evidence as graz } from '../../../lib/eeg-transfer-evidence.mjs';

import { evidence as cho } from '../../../lib/cho-evidence.mjs';

const pct=x=>(100*x).toFixed(1)+'%';
const signed=x=>(x>0?'+':'')+(100*x).toFixed(2);
const names={muscle:'Muscle after cue',musclePre:'Muscle before cue',post:'Local EEG after cue',pre:'Local EEG before cue',sequence:'Cue history only',
  spatial:'Spatial EEG after cue',earlySpatial:'Spatial EEG before cue',eye:'Eye channels only',
  transferLocal:'Frozen local EEG',transferSpatial:'Frozen spatial EEG'};
const interval=r=>r.bootstrap95.map(pct).join(' to ');
const options=items=>Object.entries(items).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
const arms={
  external:['Graz · both days',graz.external],
  cho:['Cho · gain-corrected',cho.external],sensitivity:['Cho · authors’ exclusions only',cho.sensitivity],
  T:['Graz · day T',graz.byDay.T],E:['Graz · day E',graz.byDay.E],
  calibrated:['Graz · personal calibration',graz.calibrated],source:['PhysioNet · source holdout',graz.sourceTest]
};

function forest(models) {
  const x=v=>164+v*540;
  const ticks=[.3,.4,.5,.6,.7,.8,.9,1];
  const height=38*Object.keys(models).length+47;
  return `<div class="transfer-plot"><svg viewBox="0 0 800 ${height}" role="img" aria-label="Person-mean balanced accuracy and 95 percent participant intervals">
  ${ticks.map(t=>`<path d="M${x(t)} 8V${height-27}" stroke="currentColor" opacity="${t===.5?.7:.16}" stroke-dasharray="${t===.5?'3 3':'none'}"/>
  <text x="${x(t)}" y="${height-6}" text-anchor="middle">${Math.round(t*100)}%</text>`).join('')}
  ${Object.entries(models).map(([key,r],i)=>`<g transform="translate(0 ${27+38*i})">
    <text y="5">${names[key]}</text>
    <path d="M${x(r.bootstrap95[0])} 0H${x(r.bootstrap95[1])}" stroke="currentColor" stroke-width="2.5"/>
    <circle cx="${x(r.balancedAccuracy)}" r="6" fill="var(--accent)"/>
    <text x="794" y="5" text-anchor="end">${pct(r.balancedAccuracy)}</text></g>`).join('')}
  </svg></div>`;
}

function details(main,arm) {
  const result=arms[arm][1], select=$('#transfer-model',main);
  const current=select.value;
  select.innerHTML=options(Object.fromEntries(Object.keys(result.models).map(k=>[k,names[k]])));
  if(result.models[current])select.value=current;
  $('#transfer-chart',main).innerHTML=forest(result.models)
    +`<p>${result.participants} people · ${result.trials.toLocaleString('en-US')} trials. Each person counts equally. The dashed line marks 50%. Intervals resample people while holding fitted models fixed.</p>`
    +(arm==='cho'?notice('Muscle controls train on the other Cho participants. Only the EEG classifiers transfer from PhysioNet. The source files group trials by instructed hand, so trial order is excluded.'):'')
    +(arm==='calibrated'?notice('Personal models trained on day T of the same person and tested on day E. The two frozen references use only PhysioNet training data.','warn'):'');
  $('#transfer-contrast',main).innerHTML=table(['Paired comparison','Difference','95% interval'],
    Object.entries(result.differences).map(([key,d])=>[key.split('-').map(k=>names[k]).join(' minus '),signed(d.change)+' pp',d.bootstrap95.map(signed).join(' to ')+' pp']),{numeric:[1,2]});
  function inspect(){
    const r=result.models[select.value];
    $('#transfer-detail',main).innerHTML=`<div class="metrics">${metric('Balanced accuracy',pct(r.balancedAccuracy))}
      ${metric('95% interval',interval(r))}${metric('Above / tied / below 50%',[r.above,r.tied,r.below].join(' / '))}</div>`
      +table(['Instructed','Predicted left','Predicted right','Pooled recall'],r.confusion.map((v,i)=>
        [i?'Right':'Left',...v,pct(v[i]/(v[0]+v[1]))]),{numeric:[1,2,3]});
  }
  select.onchange=inspect;inspect();
}

function plotCurve(root, study) {
  const {sizes, ranges}=cho.curves;
  const colors=['var(--chart-2)','var(--chart-1)'];
  const series=[ranges.post[study], ranges.spatial[study]];
  const bottom=Math.min(.45,Math.floor(Math.min(...series.flat(2))*20)/20);
  const top=Math.max(.7,Math.ceil(Math.max(...series.flat(2))*20)/20);
  const x=i=>68+sizes[i]*13, y=v=>24+205*(top-v)/(top-bottom);
  const coords=(rows,k)=>rows.map((v,i)=>x(i)+','+y(v[k]));
  const band=values=>pct(values[1])+' ('+pct(values[0])+' – '+pct(values[2])+')';
  root.innerHTML=`<div class="transfer-plot"><svg viewBox="0 0 765 290" role="img" aria-label="Performance by training participant count. All values available in the table.">
    ${Array.from({length:1+Math.round((top-bottom)*20)},(_,i)=>bottom+i*.05).map(v=>
      `<path d="M70 ${y(v)}H726" stroke="currentColor" opacity=".18"/><text x="6" y="${y(v)+5}">${Math.round(v*100)}%</text>`).join('')}
    ${sizes.map((n,i)=>`<text x="${x(i)}" y="253" text-anchor="middle">${n}</text>`).join('')}
    ${series.map((rows,j)=>`<g fill="${colors[j]}">
      <polygon points="${coords(rows,0).concat(coords(rows,2).reverse()).join(' ')}" opacity=".15"/>
      <polyline fill="none" points="${coords(rows,1).join(' ')}" stroke="${colors[j]}" stroke-width="3" stroke-dasharray="${j?'none':'7 5'}"/>
      ${rows.map((v,i)=>`<circle cx="${x(i)}" cy="${y(v[1])}" r="4"/>`).join('')}</g>`).join('')}
    <text x="385" y="282" text-anchor="middle">Training participants</text></svg></div>
    <p class="small">Solid green shows spatial EEG. Dashed blue shows local EEG.</p>`
    +table(['Training people','Local median and range','Spatial median and range'],
      sizes.map((n,i)=>[n,...series.map(rows=>band(rows[i]))]),{numeric:[0,1,2]});
}

function gazeDetails(main,window){
  const labels={original:'Original spatial EEG',residual:'Residual EEG',shared:'Shared component',eye:'Eye channels',combined:'Residual EEG and eyes'};
  const label=k=>labels[k.split('_')[1]]+(k.startsWith('pre')?' before cue':' after cue');
  const rows=Object.entries(labels).map(([k,name])=>{
    const r=gaze.models[window+'_'+k];
    return [name,pct(r.balancedAccuracy),interval(r),r.above+' of 9'];
  });
  const contrasts=Object.entries(gaze.differences).filter(([k])=>k.startsWith(window+'_'));
  $('#gaze-result',main).innerHTML=table(['Model','Balanced accuracy','95% interval','Above 50%'],rows,{numeric:[1,2,3]})
    +'<p>On average, the projection removed '+pct(gaze.fractionRemoved[window])+' of the centered EEG sum of squares on the second day.</p>'
    +table(['Paired comparison','Change','95% interval'],contrasts.map(([key,v])=>[key.split('-').map(label).join(' minus '),
        signed(v.change)+' pp',v.bootstrap95.map(signed).join(' to ')+' pp']),{numeric:[1,2]});
}

export function renderTransfer(main) {
  const r=graz.external.models;
  main.innerHTML=pageHead('Research / Motor imagery','Does EEG transfer between laboratories?',
    'A model trained on 60 people was tested without recalibration on nine people in Graz and 50 in the Cho study.')
    +'<p><a href="#research-labs">All laboratories</a> · <a href="#research-labs/cue-sensitivity">Hand-cue sensitivity</a> · <a href="#research-labs/motor-imagery">Original benchmark</a> · <a href="#research-labs/connectome">Functional connectivity</a></p>'
    +`<section class="card"><div class="eyebrow">Graz · 2,346 trials across two days</div>
    <div class="metrics">${metric('Original decoder',pct(r.post.balancedAccuracy),'Primary transfer score')}
    ${metric('Spatial filter bank',pct(r.spatial.balancedAccuracy),'Ten EEG channels')}
    ${metric('Cue history',pct(r.sequence.balancedAccuracy),'No EEG input')}</div>
    <h2>The visual cue still matters</h2>
    <p>The original EEG model scored above 50% in ${r.post.above} of nine people. Spatial filters increased average accuracy by ${signed(graz.external.differences['spatial-post'].change)} percentage points.</p>
    <p>Refitting both models on 10,000 resamples of the training and test groups gave a difference of ${graz.refit.difference.map(signed).join(' to ')} points. That range includes zero.</p>
    ${notice('With personal calibration, the eye channels alone scored '+pct(graz.calibrated.models.eye.balancedAccuracy)+' on day E. Eye signals and visual targets may help predict the instructed hand. These scores do not establish voluntary control.','warn')}</section>
    <section class="card">
    <div class="eyebrow">Cho et al. · 9,676 trials · 50 eligible people</div>
    <h2>Spatial filters improved performance in a second cohort</h2>
    <div class="metrics">${metric('Local EEG',pct(cho.external.models.post.balancedAccuracy))}
      ${metric('Spatial EEG',pct(cho.external.models.spatial.balancedAccuracy),'95% interval '+interval(cho.external.models.spatial))}
      ${metric('Muscle only',pct(cho.external.models.muscle.balancedAccuracy),'Within-study control')}</div>
    <p>The spatial model scored above 50% in ${cho.external.models.spatial.above} of ${cho.external.participants} people. After refitting on resampled training participants, its advantage over local EEG ranged from ${cho.refit.difference.map(signed).join(' to ')} percentage points (95% interval).</p>
    <details><summary>Why the quality check stopped the first run</summary>
    <p>Reading the stored numbers as microvolts left no eligible participants. Before scoring, we documented a gain of 32 reported in a <a href="https://www.frontiersin.org/api/v4/articles/1134869/file/Data_Sheet_1.pdf/1134869_supplementary-materials_datasheets_1_pdf/2">published comparison</a> and divided EEG values by 32. Keeping only the authors’ exclusions gave a spatial score of ${pct(cho.sensitivity.models.spatial.balancedAccuracy)}.</p>
    <p>The source supplied 10,520 trials. The authors’ flags removed 775. Amplitude checks excluded 32 more and the minimum trials per hand excluded two people with 37 remaining trials.</p></details></section>
    ${transferSection}
    <section class="card"><h2>Compare models</h2>
    <label class="field">Test group<select id="transfer-arm">${options(Object.fromEntries(Object.entries(arms).map(([k,v])=>[k,v[0]])))}</select></label>
    <div aria-live="polite" id="transfer-chart"></div>
    <h3>Paired changes in percentage points</h3><div id="transfer-contrast"></div></section>
    <section class="card"><h2>Inspect errors</h2>
    <label class="field">Model<select id="transfer-model"></select></label><div id="transfer-detail" aria-live="polite"></div>
    <p class="small muted">The confusion table pools trials. The study score first averages left and right recall within each person.</p></section>
    <section class="card"><div class="eyebrow">Exploratory · Graz · 1,183 second-day trials</div>
    <h2>How much does the EEG track the eye channels?</h2>
    <p>For each person we used the first day to estimate which EEG activity tracked the three eye channels. We subtracted that component and compared the remaining EEG with the original signals on the second day.</p>
    <label class="field">Two-second window<select id="gaze-window"><option value="post">After cue</option><option value="pre">Before cue</option></select></label>
    <div id="gaze-result" aria-live="polite"></div>
    <p>Each interval resamples the nine participants 10,000 times. The combined model uses residual EEG and eye summaries. Its advantage over eye summaries alone remains uncertain.</p>
    <p class="small muted">The projection can remove brain activity and leave eye activity behind. Visual instructions still coincide with the requested hand.</p>
    <button class="btn" id="gaze-export">Export eye-channel analysis</button></section>
    <section class="card"><h2>How many training participants?</h2>
    <p>For each sample size, 2,000 random subsets of the training cohort were tested on the same external participants. Points show median balanced accuracy. Shading spans the middle 95% of training subsets.</p>
    <label class="field">External cohort<select id="curve-study"><option value="cho">Cho · 50 people</option><option value="graz">Graz · 9 people</option></select></label>
    <div id="curve" aria-live="polite"></div>
    <p class="small muted">These ranges show sensitivity to training composition. They do not measure uncertainty in new participants.</p></section>
    <section class="card"><h2>Study design</h2>
    <p>Of 2,592 hand cues, 246 were marked as artifacts. The other 2,592 cues instructed tongue or foot imagery. Personal calibration uses the first day for training and the second day for testing.</p>
    <p>The local model uses left–right power differences near C3 and C4. The spatial model learns common spatial patterns in three bands from 8 to 30 Hz. Neither uses the eye channels.</p>
    <p>Uses <a href="https://doi.org/10.13026/C28G6P">Schalk, PhysioNet EEGMMIDB 1.0.0</a> under <a href="https://physionet.org/content/eegmmidb/view-license/1.0.0/">ODC-By 1.0</a> and
    <a href="https://bnci-horizon-2020.eu/database/data-sets">Brunner et al., Graz University of Technology, BNCI 001-2014</a> under <a href="https://creativecommons.org/licenses/by-nd/4.0/">CC BY-ND 4.0</a>.</p>
    <p>Additional analysis of <a href="https://doi.org/10.5524/100295">Cho, Ahn, Ahn, Kwon and Jun (2017), GigaDB</a>. See the <a href="https://doi.org/10.1093/gigascience/gix034">study description</a>.</p>
    <div class="row"><button class="btn" id="transfer-export">Export Graz results</button>
    <button class="btn" id="cho-export">Export Cho results</button></div></section>`;
  const windowSelect=$('#gaze-window',main);
  windowSelect.onchange=()=>gazeDetails(main,windowSelect.value);
  windowSelect.onchange();
  $('#gaze-export',main).onclick=()=>download('Cerebro-Eye-Control.json',JSON.stringify(gaze,null,2));
  const curve=$('#curve-study',main);
  curve.onchange=()=>plotCurve($('#curve',main),curve.value);curve.onchange();
  $('#cho-export',main).onclick=()=>download('Cerebro-Cho-Transfer.json',JSON.stringify(cho,null,2));
  wireTransferPairs(key=>$('#tp-'+key,main));
  const group=$('#transfer-arm',main);
  group.onchange=()=>details(main,group.value);group.onchange();
  $('#transfer-export',main).onclick=()=>download('Cerebro-Graz-Transfer.json',JSON.stringify(graz,null,2));
}
