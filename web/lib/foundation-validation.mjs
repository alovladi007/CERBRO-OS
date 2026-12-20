// Task definitions are reference metadata only. No weights, inference or data import.
import {cohorts, modelNames, sleepModels} from './eeg-sensitivity.mjs';
import {evidence as sleep} from './sleep-evidence.mjs';

export const revision = '8bb91c7dfe6336eb3839436aee4568d4b9bad0ed';
const base = 'https://github.com/facebookresearch/universal-brain/blob/'+revision+'/';
const docs = 'https://facebookresearch.github.io/neuroai/stable/neuralbench/tasks/eeg/';
export const references = {
  'Universal Brain Model paper': base+'paper/universal_brain_model.pdf',
  'EEG training configuration': base+'universal_brain/configs/eeg.yaml',
  'XTiny model card': 'https://huggingface.co/facebook/universal-brain-xtiny',
  'Motor imagery protocol': docs+'motor_imagery.html',
  'Sleep staging protocol': docs+'sleep_stage.html',
  'Dreyer study': 'https://doi.org/10.1038/s41597-023-02445-z'
};

export const protocols = {
  source: {name:'PhysioNet · motor imagery', study:'Schalk2004Bci2000', listed:true,
    ours:'Two hands, 0.75–2.75 s after the cue. Frozen training split with 43 other people for testing.',
    mismatch:'NeuralBench uses a different primary study. The Schalk alternative has four classes. Cue history can predict the label without EEG.',
    route:'motor-imagery'},
  graz: {name:'Graz · external transfer', study:'Tangermann2012Review', listed:true,
    ours:'Left and right hands, 1–3 s after the cue. Both days, with the PhysioNet model fixed.',
    mismatch:'Selecting two of the four imagery classes changes the task. Our transfer split cannot establish a holdout for a pretrained model.',
    route:'eeg-transfer'},
  cho: {name:'Cho · external transfer', study:'Cho2017Supporting', listed:true,
    ours:'Two hand classes in separate blocks. Gain correction, exclusions and external transfer follow the local protocol.',
    mismatch:'Hand order and muscle activity can predict instructions. Check the muscle and before-cue controls. The upstream alternative is unvalidated.',
    route:'eeg-transfer'},
  dreyer: {name:'Dreyer · event controls', study:'Dreyer2023Large', listed:false,
    ours:'The cue-only analysis uses 19,312 event rows. No local EEG scores. Verify channel locations and identity across sessions before decoding.',
    mismatch:'The primary recipe excludes six repeated identifiers among 87, leaving 81 before other checks. Dreyer2026Proteus is a different entry. Check actual overlap separately.',
    route:null},
  sleepContext: {name:'Sleep Cassette · 30-minute margins', study:'Kemp2000Analysis', listed:false,
    ours:'30-second epochs. Five stages with wake trimmed to 30 minutes around sleep. Pooled predictions from participant folds.',
    mismatch:'Similar cropping does not establish identical included epochs or participants. Verify bipolar sensor positions, split and epoch exclusions.',
    route:'sleep-validation'},
  full: {name:'Sleep Cassette · full recordings', study:'Kemp2000Analysis', listed:false,
    ours:'All retained epochs from 153 nights. Full recordings contain long stretches of wake.',
    mismatch:'NeuralBench crops prolonged wake. Both the evaluated population of epochs and the partition differ.',
    route:'sleep-validation'}
};

function requireValid(condition) {
  if (!condition) throw new Error('Invalid foundation comparison inputs');
}

export function scoreTable(matrix) {
  const k = matrix?.length;
  requireValid(Array.isArray(matrix) && [2,5].includes(k) &&
    matrix.every(row=>Array.isArray(row) && row.length===k &&
      row.every(v=>Number.isSafeInteger(v) && v>=0)));
  const sum = values=>values.reduce((a,b)=>a+b,0);
  const counts=matrix.map(sum), n=sum(counts);
  requireValid(Number.isSafeInteger(n) && counts.every(v=>v>0));
  const hit=matrix.map((row,i)=>row[i]);
  const columns=hit.map((_,i)=>sum(matrix.map(row=>row[i])));
  return {n,accuracy:sum(hit)/n,balanced:sum(hit.map((v,i)=>v/counts[i]))/k,
    macroF1:sum(hit.map((v,i)=>2*v/(counts[i]+columns[i])))/k};
}

export function compareTask(key) {
  requireValid(Object.hasOwn(protocols,key));
  const meta = protocols[key], staging = ['full','sleepContext'].includes(key);
  const group = staging ? sleep[key] : key==='dreyer' ? null : cohorts[key][1];
  const names = staging ? sleepModels : modelNames;
  const models = !group ? [] : Object.entries(group.models).map(([method,row])=>{
    const stats = scoreTable(row.confusion);
    requireValid(names[method] && stats.n===(staging ? group.epochs : group.trials));
    return {method,label:names[method],...stats};
  });
  return {...meta,models,unit:staging?'epochs':'trials',
    participants:staging?sleep.participants:group?.participants??null,
    exposure:meta.listed?'Possible pretraining overlap':'Exposure unresolved',
    comparable:false,
    reference:staging
      ? 'Kemp · five stages, 30 s, up to 30 minutes of wake on either side.'
      : 'Dreyer · two hands, 0.5–4.5 s after the cue.',
    split:'NeuralBench uses participant splits with validation and test ratios each set to 0.2, seed 33. Its metric is balanced accuracy.'};
}

// Input planning only. Counts describe the unmasked grid before any model-specific padding.
export const devices = {
  EEG:{hz:200,seconds:8,patch:.5,unit:'electrodes',geometry:'MNI305 electrode positions in metres.'},
  MEG:{hz:200,seconds:8,patch:.5,unit:'sensors',geometry:'MNI305 sensor positions, orientation and sensor type.'},
  iEEG:{hz:500,seconds:8,patch:.5,unit:'contacts',geometry:'Head-frame positions in metres with the published 4.348 scaling.'},
  fNIRS:{hz:5,seconds:16,patch:2,unit:'accepted pairs',geometry:'Adjacent HbO and HbR channels per pair with MNI305 midpoints. Exclude separations under 15 mm. Apply the 5 s stimulus delay.'},
  fMRI:{hz:1,seconds:16,patch:2,unit:'parcels and subcortical units',geometry:'CIFTI fs_LR 91k time series in standard order. Connectivity matrices lack the required samples. Apply the 5 s stimulus delay.'}
};

export function planWindow(device, count) {
  requireValid(Object.hasOwn(devices,device) && Number.isSafeInteger(count) && count>0 && count<=100000);
  const d=devices[device], steps=d.seconds/d.patch;
  return {...d,steps,samples:d.hz*d.seconds,perPatch:d.hz*d.patch,tokens:count*steps,
    inputChannels:device==='fMRI'?null:count*(device==='fNIRS'?2:1)};
}
