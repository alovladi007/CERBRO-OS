import { encoder } from '../../../lib/encoder-results.mjs';
import { $, table, notice, download } from '../ui.mjs';
import { readEncoderFile } from '../../../lib/encoder-report.mjs';

const names={source:'PhysioNet holdout',graz:'Graz',cho:'Cho'};
const percent=x=>(100*x).toFixed(2)+'%';
const change=x=>(x>0?'+':'')+(100*x).toFixed(2);
const format=d=>change(d.change)+' ('+d.bootstrap95.map(change).join(' to ')+')';
export const encoderPanel=published()+`<section class="card"><div class="eyebrow">Local analysis · trained encoder</div>
  <h2>Inspect a held-out evaluation</h2>
  <p>Choose the aggregate JSON from <code>eeg_encoder_score.py</code>. The inspector checks the frozen protocol, 100 completed fits, three evaluation cohorts and each original spatial baseline. It never reads recordings or model weights.</p>
  <p class="small muted">A separate, complete local run is required. The built-in training snapshot alone cannot supply these scores. The file stays in memory on this device.</p>
  <label class="field">Evaluation JSON · up to 64 KiB<input type="file" id="encoder-file" accept=".json,application/json"></label>
  <div id="encoder-check" role="status"></div>
  <div id="encoder-results"></div>
  <div class="actions"><button class="btn" id="encoder-save" disabled>Export inspection</button>
  <button class="btn" id="encoder-clear">Clear evaluation</button></div>
</section>`;

function render(result,builtIn=false) {
  const groups=Object.entries(result.studies);
  return table(['Cohort','People','Trials','Before cue','After cue','Spatial EEG'],
    groups.map(([k,r])=>[names[k],r.participants,r.trials.toLocaleString('en-US'),
      ...['pre','post','spatial'].map(key=>percent(r.models[key].balancedAccuracy))]),{numeric:[1,2,3,4,5]})+
    '<p>Balanced accuracy gives each participant equal weight. The same people supply all three scores in a row.</p>'+
    '<h3>Paired changes in percentage points</h3>'+
    table(['Cohort','After minus before · 95% interval','After minus spatial · 95% interval'],
      groups.map(([k,r])=>[names[k],format(r.differences['post-pre']),format(r.differences['post-spatial'])]),{numeric:[1,2]})+
    '<details><summary>Variation across ten training starts</summary>'+
    table(['Cohort','Window','Minimum','Mean','Maximum'],groups.flatMap(([k,r])=>['pre','post'].map(key=>{
      const v=r.starts[key];
      return [names[k],key==='pre'?'Before cue':'After cue',percent(v.min),percent(v.mean),percent(v.max)];
    })),{numeric:[2,3,4]})+
    '<p>Each start combines five folds. These are repeated training runs on the same source cohort. Their range measures training variability.</p></details>'+
    (builtIn ? notice('Exploratory side prediction. Directional cues can affect accuracy. No inference about intent or clinical performance.','warn') :
    notice('This is a consistency check on a local report. It cannot authenticate input files or prove model training. Directional cues can affect accuracy.','warn'));
}

export function wireEncoder(main) {
  $('#encoder-export',main).onclick=()=>download('Cerebro-Encoder-Results.json',JSON.stringify(encoder,null,2));
  for(const el of main.querySelectorAll('#encoder-evidence .table-wrap')){
    el.tabIndex=0;
    el.setAttribute('role','region');
    el.setAttribute('aria-label',Array.from(el.querySelectorAll('th'),th=>th.textContent).join(', '));
  }
  const input=$('#encoder-file',main),status=$('#encoder-check',main),results=$('#encoder-results',main);
  const save=$('#encoder-save',main);
  let generation=0, current;
  function reset(){
    generation++;
    current=null;save.disabled=true;
    status.replaceChildren();results.replaceChildren();
  }
  $('#encoder-clear',main).onclick=()=>{reset();input.value='';};
  save.onclick=()=>{if(current)download('Cerebro-Encoder-Inspection.json',JSON.stringify(current,null,2));};
  input.onchange=async()=>{
    reset();
    const id=generation,file=input.files[0];
    if(!file)return;
    status.textContent='Checking evaluation…';
    try {
      const report=await readEncoderFile(file);
      if(generation!==id || !input.isConnected)return;
      results.innerHTML=render(report);
      current=report;save.disabled=false;
      status.textContent='Local report consistent with the reviewed design · 50 paired starts · 3 cohorts.';
    } catch {
      if(generation===id && input.isConnected)
        status.textContent='Evaluation rejected. Choose a complete three-cohort scoring report from the reviewed code, up to 64 KiB.';
    }
  };
}

function published() {
  const rows=Object.entries(encoder.studies);
  return `<section class="card" id="encoder-evidence">
    <div class="eyebrow">Completed independent rebuild · 100 fits</div>
    <h2>Does the encoder transfer across studies?</h2>
    <p>This run started from the verified training recordings. We fitted all 50 pairs again, separately from both historical snapshots. NumPy and PyTorch reproduced all 100 validation losses.</p>
    <p>The post-cue encoder outperformed spatial EEG on the PhysioNet holdout. Spatial EEG performed better in both external studies, Graz and Cho.</p>
    ${render(encoder,true)}
    <details id="encoder-joint"><summary>Inspect same-trial decisions</summary>
    <p>Each row compares the post-cue ensemble with a baseline on identical trials. Corrections and losses are observed decisions. We count every trial here, while the balanced scores above give each person and each side equal weight.</p>
    ${table(['Study','Baseline','Both correct','Corrected','Lost','Both wrong'],rows.flatMap(([key])=>
      ['pre','spatial'].map(k=>{
        const v=encoder.joint[key]['post-'+k];
        return [names[key],k==='pre'?'Before cue':'Spatial EEG',v.bothCorrect,v.corrected,v.lost,v.bothWrong];
      })),{numeric:[2,3,4,5]})}
    <p>Both scoring passes agreed. Intervals resample people 10,000 times while holding the trained models fixed.</p></details>
    <button class="btn" id="encoder-export">Export aggregate evidence</button>
  </section>`;
}
