import { $, download, metric, table, notice, pageHead } from '../ui.mjs';
import { evidence as graz } from '../../../lib/eeg-transfer-evidence.mjs';

const pct=x=>(100*x).toFixed(1)+'%';
const signed=x=>(x>0?'+':'')+(100*x).toFixed(2);
const names={post:'Local EEG after cue',pre:'Local EEG before cue',sequence:'Cue history only',
  spatial:'Spatial EEG after cue',earlySpatial:'Spatial EEG before cue',eye:'Eye channels only',
  transferLocal:'Frozen local EEG',transferSpatial:'Frozen spatial EEG'};
const interval=r=>r.bootstrap95.map(pct).join(' to ');
const options=items=>Object.entries(items).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
const arms={
  external:['Graz · both days',graz.external],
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

export function renderTransfer(main) {
  const r=graz.external.models;
  main.innerHTML=pageHead('Research / Motor imagery','Does EEG transfer between laboratories?',
    'A decoder fitted on 60 PhysioNet participants was tested on nine people in Graz without adjusting it to their recordings.')
    +'<p><a href="#research-labs">All laboratories</a> · <a href="#research-labs/motor-imagery">Original benchmark</a> · <a href="#research-labs/connectome">Functional connectivity</a></p>'
    +`<section class="card"><div class="eyebrow">Graz · 2,346 trials across two days</div>
    <div class="metrics">${metric('Original decoder',pct(r.post.balancedAccuracy),'Primary transfer score')}
    ${metric('Spatial filter bank',pct(r.spatial.balancedAccuracy),'Ten EEG channels')}
    ${metric('Cue history',pct(r.sequence.balancedAccuracy),'No EEG input')}</div>
    <h2>The visual cue still matters</h2>
    <p>The original EEG model scored above 50% in ${r.post.above} of nine people. Spatial filters increased average accuracy by ${signed(graz.external.differences['spatial-post'].change)} percentage points.</p>
    <p>Refitting both models on 10,000 resamples of the training and test groups gave a difference of ${graz.refit.difference.map(signed).join(' to ')} points. That range includes zero.</p>
    ${notice('With personal calibration, the eye channels alone scored '+pct(graz.calibrated.models.eye.balancedAccuracy)+' on day E. Eye signals and visual targets may help predict the instructed hand. These scores do not establish voluntary control.','warn')}</section>
    <section class="card"><h2>Compare models</h2>
    <label class="field">Test group<select id="transfer-arm">${options(Object.fromEntries(Object.entries(arms).map(([k,v])=>[k,v[0]])))}</select></label>
    <div aria-live="polite" id="transfer-chart"></div>
    <h3>Paired changes in percentage points</h3><div id="transfer-contrast"></div></section>
    <section class="card"><h2>Inspect errors</h2>
    <label class="field">Model<select id="transfer-model"></select></label><div id="transfer-detail" aria-live="polite"></div>
    <p class="small muted">The confusion table pools trials. The study score first averages left and right recall within each person.</p></section>
    <section class="card"><h2>Study design</h2>
    <p>Of 2,592 hand cues, 246 were marked as artifacts. The other 2,592 cues instructed tongue or foot imagery. Personal calibration uses the first day for training and the second day for testing.</p>
    <p>The local model uses left–right power differences near C3 and C4. The spatial model learns common spatial patterns in three bands from 8 to 30 Hz. Neither uses the eye channels.</p>
    <p>Uses <a href="https://doi.org/10.13026/C28G6P">Schalk, PhysioNet EEGMMIDB 1.0.0</a> under <a href="https://physionet.org/content/eegmmidb/view-license/1.0.0/">ODC-By 1.0</a> and
    <a href="https://bnci-horizon-2020.eu/database/data-sets">Brunner et al., Graz University of Technology, BNCI 001-2014</a> under <a href="https://creativecommons.org/licenses/by-nd/4.0/">CC BY-ND 4.0</a>.</p>
    <button class="btn" id="transfer-export">Export Graz results</button></section>`;
  const group=$('#transfer-arm',main);
  group.onchange=()=>details(main,group.value);group.onchange();
  $('#transfer-export',main).onclick=()=>download('Cerebro-Graz-Transfer.json',JSON.stringify(graz,null,2));
}
