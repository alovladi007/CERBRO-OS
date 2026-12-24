import { $, table, notice, download } from '../ui.mjs';
import { readEncoderFile, inspectEncoder } from '../../../lib/encoder-report.mjs';
import { evaluation } from '../../../lib/encoder-evaluation.mjs';

const names={source:'PhysioNet holdout',graz:'Graz',cho:'Cho'};
const percent=x=>(100*x).toFixed(2)+'%';
const change=x=>(x>0?'+':'')+(100*x).toFixed(2);
const format=d=>change(d.change)+' ('+d.bootstrap95.map(change).join(' to ')+')';
const published=()=>`<section class="card" id="encoder-published"><div class="eyebrow">Complete evaluation · December 24, 2026</div>
  <h2>Does the learned encoder beat the simple spatial model?</h2>
  <p>All 100 pre-specified fits finished before any held-out recording was scored. The table compares them with the original spatial model on the same people.</p>
  <p><strong>Only on the dataset it was trained on.</strong> On held-out PhysioNet people the encoder scored higher than the spatial model. On the Graz and Cho recordings, made with other equipment, it performed at chance while the simpler model still worked. This encoder does not transfer and should not replace the spatial model.</p>
  ${render(inspectEncoder(evaluation))}
  <p class="small muted">Directional cues can affect accuracy. Exploratory: the protocol was written after the Graz spatial results were known. No outside laboratory has repeated it.</p></section>`;
export const encoderPanel=()=>published()+`<section class="card"><div class="eyebrow">Local analysis · trained encoder</div>
  <h2>Inspect a held-out evaluation</h2>
  <p>Choose the aggregate JSON from <code>eeg_encoder_score.py</code>. The inspector checks the frozen protocol, 100 completed fits, three evaluation cohorts and each original spatial baseline. It never reads recordings or model weights.</p>
  <p class="small muted">Use this to compare your own complete run with the published one above. The file stays in memory on this device.</p>
  <label class="field">Evaluation JSON · up to 64 KiB<input type="file" id="encoder-file" accept=".json,application/json"></label>
  <div id="encoder-check" role="status"></div>
  <div id="encoder-results"></div>
  <div class="actions"><button class="btn" id="encoder-save" disabled>Export inspection</button>
  <button class="btn" id="encoder-clear">Clear evaluation</button></div>
</section>`;

function render(result) {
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
    '<p>Each start combines five folds. These are repeated training runs on the same source cohort. Their range measures training variability.</p></details>';
}

export function wireEncoder(main) {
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
      results.innerHTML=render(report)+
        notice('This is a consistency check on a local report. It cannot authenticate input files or prove model training. Directional cues can affect accuracy.','warn');
      current=report;save.disabled=false;
      status.textContent='Local report consistent with the reviewed design · 50 paired starts · 3 cohorts.';
    } catch {
      if(generation===id && input.isConnected)
        status.textContent='Evaluation rejected. Choose a complete three-cohort scoring report from the reviewed code, up to 64 KiB.';
    }
  };
}
