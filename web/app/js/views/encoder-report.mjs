import { probabilityPanel, wireProbability } from './encoder-probability.mjs';
import { cohortPanel, wireCohort } from './encoder-cohort.mjs';
import { $, table, notice, download } from '../ui.mjs';
import { readEncoderFile } from '../../../lib/encoder-report.mjs';
import { recoverReferences } from '../../../lib/encoder-references.mjs';
import { comparison } from '../../../lib/encoder-comparison.mjs';
const {workbench:encoder}=comparison.runs;

const names={source:'PhysioNet holdout',graz:'Graz',cho:'Cho'};
const percent=x=>(100*x).toFixed(2)+'%';
const change=x=>(x>0?'+':'')+(100*x).toFixed(2);
const format=d=>change(d.change)+' ('+d.bootstrap95.map(change).join(' to ')+')';
const published=()=>`<section class="card" id="encoder-published">
    <div class="eyebrow">EEG transfer · two runs of 100 fits each</div>
    <h2>How well did the encoder transfer?</h2>
    <p>Both runs beat the spatial model on held-out PhysioNet participants. On Graz and Cho, the spatial model performed better and both encoder intervals included chance (50%).</p>
    <div id="encoder-comparison">
      ${table(['Cohort','Spatial EEG','Dec 23 · workbench','Dec 24 · main','Main minus workbench (pp)'],
      Object.entries(comparison.cohorts).map(([k,r])=>[names[k],percent(r.spatial),percent(r.workbench),percent(r.main),change(r.main-r.workbench)]),{numeric:[1,2,3,4]})}
    </div>
    <p class="small muted">Post-cue balanced accuracy, weighted equally by person. Differences use unrounded scores. The two runs reuse the same cohorts. Directional cues can affect performance.</p>
    <details id="encoder-lineage"><summary>What matched between runs?</summary>
      <p>The protocol, training fingerprint, cohort sizes, class counts and spatial confusion matrices match. The latest selected pre-cue epoch was ${encoder.validation.pre.maxEpoch} in the workbench and ${comparison.runs.main.validation.pre.maxEpoch} in the main run. The prediction differences remain unexplained.</p>
      <h3>Why do the reference files have different fingerprints?</h3>
      <p>The workbench transfer file includes four extra fields for display and attribution. In the Cho report, the same gain and probability use different number formats. All scientific values in both pairs agree. These reports contain group summaries, without weights or individual predictions.</p>
      <div class="actions"><button class="btn" id="encoder-ref-check">Rebuild four reference files</button></div>
      <p class="small" role="status" id="encoder-ref-status">Compare each file with the SHA-256 stored in its original evaluation.</p>
      <div id="encoder-ref-files"></div>
      ${table(['Published','Commit','Pre-cue mean loss','Post-cue mean loss'],['workbench','main'].map(k=>[
        comparison.publications[k].date,comparison.publications[k].commit.slice(0,7),
        ...['pre','post'].map(w=>comparison.runs[k].validation[w].meanLoss.toFixed(8))
      ]),{numeric:[2,3]})}
      <p>Both studies used the same training and evaluation design. Neither establishes independent laboratory replication or voluntary control.</p>
    </details>
    <div class="actions"><button class="btn" id="encoder-compare-export">Export both runs and provenance</button></div>
    <details><summary>December 24 · main evaluation · e629428</summary>${render(comparison.runs.main)}</details>
  </section>`;
export const encoderPanel=()=>published()+probabilityPanel()+cohortPanel()+workbench()+`<section class="card"><div class="eyebrow">Local analysis · trained encoder</div>
  <h2>Inspect a held-out evaluation</h2>
  <p>Choose the aggregate JSON from <code>eeg_encoder_score.py</code>. The inspector checks the frozen protocol, 100 completed fits, three evaluation cohorts and each original spatial baseline. It never reads recordings or model weights.</p>
  <p class="small muted">Use this to compare your own complete run with the two published runs. The file stays in memory on this device.</p>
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
  wireCohort(main,render);
  wireProbability(main);
  const verify=$('#encoder-ref-check',main),out=$('#encoder-ref-files',main),note=$('#encoder-ref-status',main);
  verify.onclick=async()=>{
    verify.disabled=true;
    note.textContent='Checking the four reference files…';
    out.replaceChildren();
    try {
      const files=await recoverReferences();
      if (!out.isConnected) return;
      out.innerHTML=table(['Publication','Reference','Bytes','SHA-256 prefix','File'],files.map((r,i)=>[
        r.publication==='main'?'Dec 24':'Dec 23',r.study==='transfer'?'PhysioNet and Graz':'Cho',
        r.bytes,r.digest.slice(0,12),'<button class="btn" data-recovered="'+i+'" aria-label="Download '+r.publication+' '+r.study+' JSON">JSON</button>'
      ]),{numeric:[2]});
      for (const btn of out.querySelectorAll('[data-recovered]')) {
        const r=files[Number(btn.dataset.recovered)];
        btn.onclick=()=>download('Cerebro-'+r.publication+'-'+r.study+'.json',r.text);
      }
      note.textContent='All four files match their published fingerprints. Scientific values agree across both runs.';
    } catch {
      out.replaceChildren();
      note.textContent='At least one file could not be verified. Downloads are withheld.';
    } finally { verify.disabled=false; }
  };
  $('#encoder-compare-export',main).onclick=()=>download('CERBRO-Encoder-Comparison.json',JSON.stringify(comparison,null,2));
  $('#encoder-export',main).onclick=()=>download('CERBRO-Encoder-Workbench-3dffa24.json',JSON.stringify(encoder,null,2));
  for(const el of main.querySelectorAll('#encoder-published .table-wrap, #encoder-evidence .table-wrap')){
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

function workbench() {
  const rows=Object.entries(encoder.studies);
  return `<section class="card" id="encoder-evidence">
    <div class="eyebrow">December 23 · workbench · 3dffa24 · 100 fits</div>
    <h2>Which decisions changed against the spatial model?</h2>
    <p>This run started from the verified training recordings. We fitted all 50 pairs again, separately from both historical snapshots. NumPy and PyTorch reproduced all 100 validation losses.</p>

    <details><summary>Workbench scores and intervals</summary>${render(encoder)}</details>
    <details id="encoder-joint"><summary>Inspect same-trial decisions</summary>
    <p>Each row compares the post-cue ensemble with a baseline on identical trials. Corrections and losses are observed decisions. We count every trial here, while the balanced scores above give each person and each side equal weight.</p>
    ${table(['Study','Baseline','Both correct','Corrected','Lost','Both wrong'],rows.flatMap(([key])=>
      ['pre','spatial'].map(k=>{
        const v=encoder.joint[key]['post-'+k];
        return [names[key],k==='pre'?'Before cue':'Spatial EEG',v.bothCorrect,v.corrected,v.lost,v.bothWrong];
      })),{numeric:[2,3,4,5]})}
    <p>Both scoring passes agreed. Intervals resample people 10,000 times while holding the trained models fixed.</p></details>
    <button class="btn" id="encoder-export">Export December 23 evidence</button>
  </section>`;
}
