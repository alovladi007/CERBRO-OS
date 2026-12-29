import { attachNight, localPanel } from './sleep-recording.mjs';
import { $, $$, esc, pageHead, notice, table, download, logRun } from '../ui.mjs';
import { LABS, runResearchPilot, LAB_METHOD_VERSION } from '../../../lib/research-labs.mjs';
import { lineChart } from '../charts.mjs';

// Each study brings its own evidence data, so it loads only when it is opened.
const STUDIES = {
  'graz-b': async () => (await import('./graz-b.mjs')).renderCalibration,
  'cross-task': async () => (await import('./cross-task.mjs')).renderCrossTask,
  'foundation-validation': async () => (await import('./foundation-validation.mjs')).renderFoundation,
  'cue-sensitivity': async () => (await import('./eeg-sensitivity.mjs')).renderSensitivity,
  'sleep-sensitivity': async () => { const { renderSensitivity } = await import('./eeg-sensitivity.mjs'); return main => renderSensitivity(main, true); },
  'longitudinal-review': async () => (await import('./longitudinal-review.mjs')).renderLongitudinalReview,
  'pediatric-review': async () => (await import('./pediatric-review.mjs')).renderPediatricReview,
  'event-review': async () => (await import('./event-review.mjs')).renderEventReview,
  'signal-audit': async () => (await import('./signal-audit.mjs')).renderSignalAudit,
  'sleep-review': async () => (await import('./sleep-review.mjs')).renderSleepReview,
  'sleep-validation': async () => (await import('./sleep-validation.mjs')).renderSleep,
  'atlas-alignment': async () => (await import('./atlas-alignment.mjs')).renderAlignment,
  'connectome': async () => (await import('./connectome.mjs')).renderConnectome,
  'eeg-transfer': async () => (await import('./eeg-transfer.mjs')).renderTransfer,
  'study-inventory': async () => (await import('./study-inventory.mjs')).renderInventory,
  'mouse-forecast': async () => (await import('./mouse-forecast.mjs')).renderMouse,
  'motor-imagery': async () => (await import('./motor-imagery.mjs')).renderImagery,
  'physionet': async () => (await import('./physionet.mjs')).renderPhysionet,
  'brainvision': async () => (await import('./brainvision.mjs')).renderBrainvision,
  'human-eeg': async () => (await import('./human-eeg.mjs')).renderHuman,
};

/** Router hook: load a study before anything is drawn, so a late import cannot overwrite a newer page. */
export async function resolve([id, ...args] = []) {
  if (!Object.hasOwn(STUDIES, id)) return { render };
  const study = await STUDIES[id]();
  return { render: main => id === 'sleep-review' ? study(main, args[0]) : study(main) };
}

export function render(main,{params=[]}={}) {
  const selected=LABS.find(l=>l.id===params[0]);
  main.innerHTML=pageHead('Research','Neuroscience laboratories','Explore studies of public recordings, analyze your own signals locally or run twelve synthetic experiments.', '<a class="btn" href="#research-labs/study-inventory">Study inventory</a>')
    +(!selected || ['signal-reliability','digital-twin','bci'].includes(selected.id) ? `<section class="card">
      <div class="eyebrow">PhysioNet · Engineering study</div><h2>EEG quality and channel routing</h2>
      <p>Inspect native EEG measurements from 109 people. Compare simulated routing faults with controls or check a synchronized local recording.</p>
      <a class="btn primary" href="#research-labs/signal-audit">Inspect signal quality</a></section>` : '')
    +(!selected || selected.id==='degeneration' ? `<section class="card">
      <div class="eyebrow">Longitudinal research · 42 people</div><h2>Change across visits</h2>
      <p>Compare forecasts from repeated voice measurements or align imaging and cognitive observations from a local study.</p>
      <a class="btn primary" href="#research-labs/longitudinal-review">Review repeated visits</a></section>` : '')
    +(!selected || selected.id==='pediatric' ? `<section class="card">
      <div class="eyebrow">Pediatric research · Recording coverage</div><h2>Coverage by age and family</h2>
      <p>Inspect the public CHB-MIT age bands or measure usable recording time with family members kept in the same study group.</p>
      <a class="btn primary" href="#research-labs/pediatric-review">Review pediatric coverage</a></section>` : '')
    +(!selected || ['epilepsy','critical-care','pediatric'].includes(selected.id) ? `<section class="card">
      <div class="eyebrow">Epilepsy · Annotation review</div><h2>Events and false alarms</h2>
      <p>Audit CHB-MIT annotation coverage or match local reference events to alarms. Inspect missed events, timing differences and gaps in monitoring.</p>
      <a class="btn primary" href="#research-labs/event-review">Review events</a></section>` : '')
    +(!selected || ['foundation','multimodal'].includes(selected.id) ? `<section class="card">
      <div class="eyebrow">Human EEG · Development study</div><h2>Foundation model validation</h2>
      <p>Explore a missing-sensor test on 2,692 trials, check pretraining overlap and compare task definitions with NeuralBench.</p>
      <a class="btn primary" href="#research-labs/foundation-validation">Explore foundation model validation</a></section>` : '')
    +(!selected || ['signal-reliability','bci','multimodal','foundation'].includes(selected.id) ? `<div class="grid2">
      <section class="card"><div class="eyebrow">Independent EEG study</div><h2>Transfer across laboratories</h2>
        <p>Compare frozen and personally calibrated models for hand imagery with timing and eye-channel controls.</p>
        <a class="btn primary" href="#research-labs/eeg-transfer">Explore EEG transfer</a> <a class="btn" href="#research-labs/cue-sensitivity">Hand-cue sensitivity</a></section>
      <section class="card"><div class="eyebrow">Simultaneous EEG and fMRI</div><h2>Functional connectivity</h2>
        <p>Inspect two atlases, compare four imaging centers or analyze regional time series locally.</p>
        <a class="btn primary" href="#research-labs/connectome">Explore connectivity</a> <a class="btn" href="#research-labs/atlas-alignment">Group map alignment</a></section></div>` : '')
    +(!selected || ['sleep','signal-reliability','multimodal'].includes(selected.id) ? `<section class="card">
      <div class="eyebrow">Sleep physiology · 153 nights</div><h2>Sleep-stage agreement</h2>
      <p>Inspect stage errors in 78 held-out participants and explore original Sleep Cassette waveforms locally.</p>
      <a class="btn primary" href="#research-labs/sleep-validation">Explore sleep validation</a> <a class="btn" href="#research-labs/sleep-review">Review sleep results</a> <a class="btn" href="#research-labs/sleep-sensitivity">Sleep-stage sensitivity</a></section>` : '')
    +(!selected || selected.id==='signal-reliability' || selected.id==='bci' ? '<section class="card"><div class="eyebrow">Human EEG · Motor tasks</div><h2>Movement and imagery</h2><p>Compare left and right fists or both fists and feet. Test whether models transfer between actual and imagined movement, and inspect cue order across the full PhysioNet release.</p><a class="btn primary" href="#research-labs/cross-task">Compare motor tasks</a> <a class="btn" href="#research-labs/motor-imagery">Open motor imagery study</a></section><section class="card"><div class="eyebrow">Human EEG · Graz 2b</div><h2>EEG calibration across days</h2><p>Compare six training plans across five recording sessions. Inspect left and right errors and test what the model can predict before the cue.</p><a class="btn primary" href="#research-labs/graz-b">Explore calibration</a></section>' : '')
    +(!selected || selected.id==='signal-reliability' ? '<section class="card"><div class="eyebrow">Human EEG · PhysioNet</div><h2>Eyes open or closed?</h2><p>Explore 218 verified recordings, compare three models and rerun the exploratory analysis locally.</p><a class="btn primary" href="#research-labs/physionet">Open EEG benchmark</a></section>' : '')
    +(!selected || selected.id==='signal-reliability' || selected.id==='multimodal' ? '<section class="card"><div class="eyebrow">Human EEG · EMN-2</div><h2>Before or after meditation?</h2><p>Inspect 80 recordings, compare EEG with cardiac measures and see how artifact screening affects the sample.</p><a class="btn primary" href="#research-labs/human-eeg">View human EEG evidence</a> <a class="btn" href="#research-labs/brainvision">Plan a BrainVision study</a></section>' : '')
    +(!selected || selected.id==='signal-reliability' ? '<section class="card"><div class="eyebrow">Public data benchmark · Mouse electrophysiology</div><h2>Waveform forecasting</h2><p>Compare two frozen models on 1,422 new sweeps. Explore why performance changed across three mouse studies.</p><a class="btn" href="#research-labs/mouse-forecast">View mouse benchmark</a></section>' : '')
    +(selected?.id==='sleep'?localPanel:'')
    +notice('The twelve pilot experiments below use synthetic data. No clinical use or restricted-data access.','warn')
    +(selected?'<section class="card" id="research-experiment"></section>':'')
    +`<div class="grid3" style="margin-top:18px">${LABS.map(l=>`<article class="card"><div class="eyebrow">Synthetic experiment</div><h3>${esc(l.name)}</h3><p>${esc(l.description)}</p><p class="small muted">Candidate sources: ${esc(l.sources)} (authorization pending where required)</p><div class="actions"><a class="btn primary" href="#research-labs/${l.id}">Open experiment</a><a class="btn small" href="#${l.route}">Existing tools</a></div></article>`).join('')}</div>`;
  if(!selected)return;
  if(selected.id==='sleep')attachNight(main);
  const box=$('#research-experiment',main);
  box.innerHTML=`<h2>${esc(selected.name)}</h2><p>${esc(selected.experiment)}</p><label class="field">Synthetic challenge<select id="lab-challenge"><option value="0">Reference</option><option value="1">Moderate change</option><option value="2">Stronger change</option></select></label><div class="actions"><button class="btn primary" id="lab-run">Run synthetic experiment</button><button class="btn" id="lab-export" disabled>Export synthetic result</button></div><p id="lab-status" role="status"></p><div id="lab-result"></div>`;
  let last=null;
  const run=$('#lab-run',box), exp=$('#lab-export',box), status=$('#lab-status',box), result=$('#lab-result',box), challenge=$('#lab-challenge',box);
  challenge.onchange=()=>{last=null;exp.disabled=true;result.replaceChildren();status.textContent='Parameters changed; run again.';};
  run.onclick=async()=>{
    run.disabled=true;exp.disabled=true;challenge.disabled=true;last=null;status.textContent='Computing…';
    try {
      const input={lab:selected.id,challenge:Number(challenge.value),classification:'synthetic'};
      const data=runResearchPilot(input.lab,input.challenge), record=await logRun('research-pilot-'+input.lab,input,data.metrics,{methodVersion:LAB_METHOD_VERSION,resultData:data});
      last={...data,provenance:record};
      result.innerHTML=table(['Metric','Result'],Object.entries(data.metrics).map(([k,v])=>[esc(k),esc(Array.isArray(v)?v.map(x=>x.toFixed(4)).join(', '):v===null?'Not defined':typeof v==='number'?Number(v.toFixed(5)):v)]))
        +lineChart([{label:'Reference / label',points:data.series.labels.map((x,i)=>[x,data.series.reference[i]])},{label:'Observed / prediction',points:data.series.labels.map((x,i)=>[x,data.series.observed[i]]),c:2}],{title:'Synthetic experiment',xLabel:'Index / time',yLabel:'Synthetic units'});
      status.textContent=record.persistence==='local'?'Completed; provenance saved locally.':'Completed; provenance not saved durably. Export your result.';
      exp.disabled=false;
    }catch(e){status.textContent=e.message;result.replaceChildren();}
    finally{run.disabled=false;challenge.disabled=false;}
  };
  exp.onclick=()=>{if(last)download('cerebro-'+selected.id+'-synthetic.json',JSON.stringify(last,null,2));};
}
