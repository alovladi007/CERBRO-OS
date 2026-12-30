import { attachNight, localPanel } from './sleep-recording.mjs';
import { $, $$, esc, pageHead, notice, table, download, logRun } from '../ui.mjs';
import { LABS, runResearchPilot, LAB_METHOD_VERSION } from '../../../lib/research-labs.mjs';
import { lineChart } from '../charts.mjs';

// Each study brings its own evidence data, so it loads only when it is opened.
const STUDIES = {
  'sleep-review-budget': async () => (await import('./sleep-review-budget.mjs')).renderSleepReviewBudget,
  'paired-followup': async () => (await import('./paired-followup.mjs')).renderPairedFollowup,
  'mri-review': async () => (await import('./mri-review.mjs')).renderMriReview,
  'session-review': async () => (await import('./session-review.mjs')).renderSessionReview,
  'cork-continuity': async () => (await import('./cork-continuity.mjs')).renderCorkContinuity,
  'camri-validation': async () => (await import('./camri-validation.mjs')).renderCamriValidation,
  'dallas-forecast': async () => (await import('./dallas-forecast.mjs')).renderDallasForecast,
  'ivygap-agreement': async () => (await import('./ivygap-agreement.mjs')).renderIvygapAgreement,
  'aneurysm-review': async () => (await import('./aneurysm-review.mjs')).renderAneurysmReview,
  'neonatal-agreement': async () => (await import('./neonatal-agreement.mjs')).renderNeonatalAgreement,
  'imagery-calibration': async () => (await import('./imagery-calibration.mjs')).renderImageryCalibration,
  'graz-b': async () => (await import('./graz-b.mjs')).renderCalibration,
  'cross-task': async () => (await import('./cross-task.mjs')).renderCrossTask,
  'masked-residual': async () => (await import('./masked-residual.mjs')).renderMaskedResidual,
  'foundation-validation': async () => (await import('./foundation-validation.mjs')).renderFoundation,
  'cue-sensitivity': async () => (await import('./eeg-sensitivity.mjs')).renderSensitivity,
  'sleep-sensitivity': async () => { const { renderSensitivity } = await import('./eeg-sensitivity.mjs'); return main => renderSensitivity(main, true); },
  'longitudinal-review': async () => (await import('./longitudinal-review.mjs')).renderLongitudinalReview,
  'state-replay': async () => (await import('./state-replay.mjs')).renderStateReplay,
  'oncology-review': async () => (await import('./oncology-review.mjs')).renderOncologyReview,
  'vascular-review': async () => (await import('./vascular-review.mjs')).renderVascularReview,
  'continuity-review': async () => (await import('./continuity-review.mjs')).renderContinuityReview,
  'pediatric-review': async () => (await import('./pediatric-review.mjs')).renderPediatricReview,
  'chb-enrichment': async () => (await import('./chb-enrichment.mjs')).renderCHBEnrichment,
  'event-review': async () => (await import('./event-review.mjs')).renderEventReview,
  'sleep-routing': async () => (await import('./sleep-routing.mjs')).renderSleepRouting,
  'routing-native': async () => (await import('./routing-native.mjs')).renderRoutingNative,
  'signal-audit': async () => (await import('./signal-audit.mjs')).renderSignalAudit,
  'sleep-transfer': async () => (await import('./sleep-transfer.mjs')).renderSleepTransfer,
  'sleep-stage-mix': async () => (await import('./sleep-stage-mix.mjs')).renderSleepStageMix,
  'sleep-transitions': async () => (await import('./sleep-transitions.mjs')).renderSleepTransitions,
  'sleep-review': async () => (await import('./sleep-review.mjs')).renderSleepReview,
  'sleep-validation': async () => (await import('./sleep-validation.mjs')).renderSleep,
  'circuit-diffusion': async () => (await import('./circuit-diffusion.mjs')).renderDiffusion,
  'atlas-alignment': async () => (await import('./atlas-alignment.mjs')).renderAlignment,
  'epi-phantom': async () => (await import('./epi-phantom.mjs')).renderEpiPhantom,
  'connectome-contrasts': async () => (await import('./connectome-contrasts.mjs')).renderContrasts,
  'connectome': async () => (await import('./connectome.mjs')).renderConnectome,
  'eeg-transfer': async () => (await import('./eeg-transfer.mjs')).renderTransfer,
  'reproduce': async () => (await import('./public-comparison.mjs')).renderPublicComparison,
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
  if (id==='sleep-transfer') return {render:main=>study(main,args.length>1?'invalid':args[0])};
  if (id==='study-inventory') return { render: main => study(main, args.length===1 ? args[0] : undefined) };
  if (id==='reproduce') return { render: main => study(main, args[0], args.slice(1)) };
  return { render: main => id==='sleep-review' ? study(main, args[0]) : study(main) };
}

// Keep just the catalogue here. Numeric arrays and parsers load only when selected.
const catalog = [
  ['signal-reliability','Signal reliability','Public + local','109 participants · 64 channels',
    'Inspect native EEG, compare injected faults with controls and check channel routing against a synchronized reference.',
    [['signal-audit','Inspect signal quality'],['routing-native','Compare routing rules'],['sleep-routing','Identify leads across nights'],['physionet','Open EEG benchmark'],['mouse-forecast','View mouse benchmark']]],
  ['foundation','Brain foundation models','Public study','2,692 trials · development study',
    'Examine missing-sensor reconstruction and training exposure. Compare methods against explicit baselines.',
    [['foundation-validation','Explore foundation model validation'],['study-inventory/rebuild','Rebuilt EEG model'],['study-inventory/probability','Probability checks'],['masked-residual','Neural correction study'],['eeg-transfer','Transfer controls']]],
  ['bci','Brain–computer interfaces','Public study','Hand imagery · five-session calibration',
    'Separate cue timing and eye movement from the intended task. Compare frozen and individually calibrated decoders.',
    [['eeg-transfer','Explore EEG transfer'],['graz-b','Explore calibration'],['imagery-calibration','Personal and donor models'],['cross-task','Compare motor tasks'],['motor-imagery','Open motor imagery'],['#research-labs/cue-sensitivity','Hand-cue sensitivity']]],
  ['sleep','Sleep and circadian rhythms','Public + local','153 cassette nights · 44 transfer nights',
    'Explore sleep-stage errors, align an original EDF night to technician labels and send an aggregate review for reproduction.',
    [['sleep-validation','Explore sleep validation'],['sleep-transfer','Compare sleep studies'],['sleep-routing','Compare EEG leads'],['sleep-review','Review sleep results'],['sleep-review-budget','Compare review strategies'],['sleep-transitions','Explore stage changes'],['sleep-stage-mix','Match sleep stages'],['#research-labs/sleep-sensitivity','Sleep-stage sensitivity']]],
  ['multimodal','Multimodal brain research','Public + local','72 people · four imaging centers',
    'Compare simultaneous EEG and fMRI, simulate diffusion on two cortical maps or load local regional time series.',
    [['connectome','Explore connectivity'],['session-review','Compare repeat scans'],['mri-review','Review MRI quality'],['connectome-contrasts','Compare held-out centers'],['epi-phantom','Water phantom MRI'],['camri-validation','Check mouse MRI files'],['atlas-alignment','Group map alignment'],['circuit-diffusion','Simulate network diffusion'],['human-eeg','View human EEG evidence'],['brainvision','Plan a BrainVision study']]],
  ['digital-twin','Brain digital twins','Public + local','Session variation · device calibration',
    'Replay a withheld session from 26 people, test drift and compare against personal history. Device calibration remains separate.',
    [['state-replay','Compare session forecasts'],['connectome','Inspect repeat sessions'],['#twin-registry','Device registry'],['#device-qualification','Equipment checks'],['signal-audit','Routing controls']]],
  ['epilepsy','Epilepsy and seizure research','Public + local','198 annotated intervals · CHB-MIT',
    'Audit the annotation index and match local reference events to alarms. Account for missed events, timing and gaps.',
    [['event-review','Review events'],['chb-enrichment','Check sampling bias']]],
  ['critical-care','Neurocritical care','Public + local','169 EEG hours · separate observer study',
    'Measure the fraction of usable signal, low-amplitude intervals and disagreements with independent annotations.',
    [['cork-continuity','Compare quiet intervals'],['continuity-review','Inspect continuity'],['neonatal-agreement','Compare neonatal ratings'],['event-review','Event matching']]],
  ['pediatric','Pediatric neuroscience','Public + local','Age coverage · CHB-MIT metadata',
    'Inspect enrollment bands or measure usable recording time in a local study with families kept together.',
    [['pediatric-review','Review pediatric coverage'],['neonatal-agreement','Compare neonatal ratings'],['event-review','Annotation coverage']]],
  ['degeneration','Neurodegeneration','Public + local','Repeated visits · voice, memory and MRI',
    'Compare forecasts across repeated visits, check dropout and align imaging and cognitive measures from a local study.',
    [['dallas-forecast','Compare recall and MRI forecasts'],['longitudinal-review','Review repeated visits'],['paired-followup','Compare paired follow-up']]],
  ['stroke','Stroke and vascular research','Public + local','198 aneurysm masks · local outcomes',
    'Explore the Lausanne masks. Review local NIfTI lesion masks and check outcome calibration by site and scanner.',
    [['aneurysm-review','Measure mask displacement'],['vascular-review','Review vascular outcomes']]],
  ['oncology','Neuro-oncology','Public + local','Paired tumor measurements · 29 people',
    'Compare IvyGAP measurements or link local NIfTI tumor masks with molecular findings and follow-up. Check censoring before comparing survival.',
    [['ivygap-agreement','Compare tumor segmentations'],['oncology-review','Review linked outcomes']]],
];

// Include common study and file names without loading the evidence modules.
const searchTerms={
  'signal-reliability':'EEGMMIDB PhysioNet Telemetry EDF CSV montage electrodes',
  foundation:'EEGMMIDB PhysioNet Dreyer representation learning ridge',
  bci:'PhysioNet BNCI Graz 2a 2b Cho cues EEGMMIDB',
  sleep:'Sleep-EDF Expanded Cassette Telemetry stage mix night viewer PSG Hypnogram EOG EEG REM',
  multimodal:'BOLD EPI CAMRI OpenNeuro Zenodo brainvision cortical fMRI',
  'digital-twin':'fMRI personal history calibration drift',
  epilepsy:'CHB-MIT PhysioNet scalp EEG seizures',
  'critical-care':'Cork neonatal EEG observer labels',
  pediatric:'CHB-MIT neonatal EEG observer labels',
  degeneration:'Dallas Lifespan Brain Study hippocampus recall voice',
  stroke:'NIfTI-1 .nii .nii.gz aneurysm segmentation',
  oncology:'NIfTI-1 .nii .nii.gz glioblastoma segmentation'
};
const normalize=text=>text.normalize('NFKC').toLowerCase().replace(/[-–—]/g,' ');

function directoryCard(row, i, selected) {
  const [id,title,scope,subtitle,description,links] = row;
  const lab = LABS.find(l=>l.id===id);
  const actions = links.map(([route,label],n)=>{
    const dest = route.startsWith('#') ? route : '#research-labs/'+route;
    return '<a class="'+(n ? 'lab-link':'btn primary')+'" href="'+dest+'">'+esc(label)+'</a>';
  }).join('');
  return '<article class="lab-directory-item" data-lab="'+id+'" data-scope="'+scope+'">' +
    '<div class="lab-directory-meta"><span>Lab '+String(i+1).padStart(2,'0')+'</span><span>'+scope+'</span></div>'+
    '<h2>'+esc(title)+'</h2><div class="lab-source">'+esc(subtitle)+'</div><p>'+esc(description)+'</p>'+
    '<div class="lab-directory-links">'+actions+'</div>'+
    (selected ? '' : '<footer><span>Synthetic exercise</span><a href="#research-labs/'+id+'">Open experiment</a></footer>')+
    (selected ? '<footer><span>Related workspace</span><a href="#'+esc(lab.route)+'">Existing tools</a></footer>' : '')+
    '</article>';
}

function renderDirectory(main) {
  main.innerHTML=pageHead('Research','Neuroscience laboratories',
    'Explore published studies and analyze your own files locally. Each lab also includes a synthetic exercise for learning the method.',
    '<a class="btn" href="#research-labs/study-inventory">Study inventory</a>'+
    '<a class="btn" href="#research-labs/reproduce">Reproduce public results</a>')+
    '<section class="lab-directory-tools" aria-label="Find a laboratory">'+
    '<label class="field">Find a lab or method<input id="lab-query" type="search" placeholder="Search by study, signal or method"></label>'+
    '<label class="field">Data source<select id="lab-scope"><option value="">All laboratories</option><option value="Public">Includes public evidence</option><option value="local">Accepts local inputs</option></select></label>'+
    '<div role="status" id="lab-tally"></div></section>'+
    '<div class="lab-directory">'+catalog.map((row,i)=>directoryCard(row,i,false)).join('')+'</div>'+
    '<div id="lab-empty" hidden><p>No labs match your search.</p><button type="button" class="btn">Clear filters</button></div>'+
    '<p class="small muted">Research use only. The same participant may appear in several studies. Counts across laboratories overlap.</p>';
  const input=$('#lab-query',main), filter=$('#lab-scope',main), empty=$('#lab-empty',main);
  const update=()=>{
    const words=normalize(input.value).trim().split(/\s+/);
    let count=0;
    for (const card of $$('.lab-directory-item',main)) {
      const text=normalize([card.textContent,card.dataset.lab,searchTerms[card.dataset.lab]].join(' '));
      card.hidden= !card.dataset.scope.toLowerCase().includes(filter.value.toLowerCase()) || !words.every(word=>text.includes(word));
      if (!card.hidden) count++;
    }
    $('#lab-tally',main).textContent=count+' of '+catalog.length+' labs';
    empty.hidden=count>0;
  };
  input.oninput=filter.onchange=update;
  $('button',empty).onclick=()=>{input.value=filter.value='';update();input.focus();};
  update();
}

export function render(main,{params=[]}={}) {
  const selected=LABS.find(l=>l.id===params[0]);
  if(!selected)return renderDirectory(main);
  const index=catalog.findIndex(row=>row[0]===selected.id);
  main.innerHTML=pageHead('Research','Neuroscience laboratories','Use the study tools below or explore the method with synthetic data.',
    '<a class="btn" href="#research-labs">All laboratories</a>')+
    directoryCard(catalog[index],index,true)+(selected.id==='sleep'?localPanel:'')+
    notice('The exercise below uses synthetic data. Its results do not measure performance on actual recordings.','warn')+
    '<section class="card" id="research-experiment"></section>';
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
