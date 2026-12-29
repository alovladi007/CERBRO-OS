// Aggregate inspection for the offline scorer. Never render input strings or
// reuse arbitrary fields. A valid file does not prove the training took place.
import { evidence as graz } from './eeg-transfer-evidence.mjs';
import { evidence as cho } from './cho-evidence.mjs';
import { inventory, replaySummary } from './study-inventory.mjs';
import { pairedErrors } from './paired-errors.mjs';

const {cpuReplay, audit} = inventory();
const groups = {source:graz.sourceTest, graz:graz.external, cho:cho.external};
const windows = ['pre','post'];
const trainingPins = {
  'eeg_encoder.py':'dcc83990aec0ce01e25686e834eee254d4c9bcdc827a98935760c38b36608c7a',
  ...Object.fromEntries(['eeg_transfer.py','physionet_baseline.py','physionet_fetch.py','physionet_imagery.py']
    .map(k=>[k,graz.sha256[k]]))
};
const scoringPins = {
  'eeg_encoder_score.py':'d3e08be4b45c1c88e3eed9c591832dcb49654726a50b4689ecc519ef78b02cb8',
  'eeg_validation_replay.py':'91740232d1e96feb65775849393adf18d12545228e3f40e1b5b7f257044ea8b4',
  'eeg_training_cache.py':'24f7837e6b67b9bd502f9893efff157de92093ab72afe4b4162aabc52a212fb1',
  'eeg_fit_audit.py':'04c1a555bed75c6f5eef9026fa817cd682a485ae4adac4f6278bc3922311f0b0',
  'packed_imagery.py':'fa258a5e05a020be2be51adc188055ca7b16edbe69bf3c67f971a501b5326eef',
  'cho_study.py':cho.sha256['cho_study.py'],
  'cho-2017.lock.json':cho.sha256['cho-2017.lock.json'],
  'graz-2a.lock.json':graz.sha256['graz-2a.lock.json']
};

function requireValue(ok) {
  if (!ok) throw Error('Aggregate encoder report does not match the reviewed design');
}
function shape(x,keys) {
  requireValue(x && typeof x==='object' && !Array.isArray(x) &&
    Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k)));
}
function pinned(input,expected) {
  shape(input,Object.keys(expected));
  requireValue(Object.entries(expected).every(([k,v])=>input[k]===v));
}
const near = (a,b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<=1e-12;
const count = n => Number.isSafeInteger(n) && n>=0;
const unit = x => Number.isFinite(x) && x>=0 && x<=1;
function interval(x,low=0) {
  requireValue(Array.isArray(x) && x.length===2 && x.every(Number.isFinite) &&
    x[0]>=low && x[1]<=1 && x[0]<=x[1]);
  return [...x];
}

function checkModel(row,ref,n,spatial) {
  shape(row,['above','below','tied','balancedAccuracy','confusion','bootstrap95']);
  const {above,below,tied,balancedAccuracy:score,confusion}=row;
  requireValue([above,below,tied].every(count) && above+below+tied===n && unit(score));
  requireValue(score+1e-12 >= (above+tied)*.5/n && score-1e-12 <= (above+(below+tied)*.5)/n);
  const counts=pairedErrors(ref.confusion,confusion);
  if (spatial) {
    requireValue(counts.rows.every(row=>row.net===0) && near(score,ref.balancedAccuracy) &&
      above===ref.above && tied===ref.tied && below===ref.below);
  }
  // Rows are true left/right. Extreme tables constrain every person's score.
  const perfect=counts.rows.every(r=>r.alternative===r.support);
  const opposite=counts.rows.every(r=>r.alternative===0);
  if (perfect || opposite) requireValue(near(score,perfect?1:0));
  const bootstrap95=interval(row.bootstrap95);
  const threshold=1e-12;
  if (!above) requireValue(bootstrap95[1]<=.5+threshold);
  if (!below) requireValue(bootstrap95[0]>=.5-threshold);
  return {balancedAccuracy:score,bootstrap95,above,below,tied,confusion:confusion.map(r=>[...r])};
}

export function checkStudy(data,ref) {
  shape(data,['participants','trials','models','differences','starts']);
  requireValue(data.participants===ref.participants && data.trials===ref.trials);
  shape(data.models,['pre','post','spatial']);
  shape(data.differences,['post-pre','post-spatial']);
  shape(data.starts,windows);
  const models={}, differences={}, starts={};
  for (const k of ['pre','post','spatial'])
    models[k]=checkModel(data.models[k],ref.models.spatial,ref.participants,k==='spatial');
  for (const k of ['pre','spatial']) {
    const key='post-'+k;
    const d=data.differences[key];
    shape(d,['change','bootstrap95']);
    requireValue(near(d.change,models.post.balancedAccuracy-models[k].balancedAccuracy));
    differences[key]={change:d.change,bootstrap95:interval(d.bootstrap95,-1)};
  }
  for (const k of windows) {
    const v=data.starts[k];
    requireValue(Array.isArray(v) && v.length===10 && Array.from(v).every(unit));
    starts[k]={min:Math.min(...v),max:Math.max(...v),mean:v.reduce((a,b)=>a+b,0)/10};
  }
  return {participants:ref.participants,trials:ref.trials,models,differences,starts};
}

export function inspectEncoder(data) {
  shape(data,['schema','training','validation','referenceSha256','innerReplay','studies','protocol',
    'fits','files','sha256','attribution','limitations']);
  requireValue(data.schema==='cerbro-encoder-transfer-v1' && data.fits===100 && data.files===397 &&
    data.protocol===cpuReplay.protocol && typeof data.attribution==='string' && typeof data.limitations==='string');
  shape(data.training,['protocol','torch','threads','source','hashes']);
  const t=data.training;
  requireValue(t.protocol===data.protocol && t.torch==='2.8.0+cpu' && t.threads===1 &&
    t.source===audit.studies.phys.indexSha256);
  pinned(t.hashes,trainingPins);
  pinned(data.sha256,scoringPins);
  shape(data.referenceSha256,['transfer','cho']);
  const {transfer,cho:choHash}=data.referenceSha256;
  for (const digest of [transfer,choHash]) requireValue(typeof digest==='string' && /^[0-9a-f]{64}$/.test(digest));
  requireValue(transfer!==choHash);
  const summary=replaySummary(data.innerReplay);
  requireValue(summary.engine==='PyTorch' && summary.total===100 && summary.pairs===50);
  shape(data.validation,windows);
  const validation={};
  for (const k of windows) {
    const item=data.validation[k];
    shape(item,['epochs','meanLoss']);
    requireValue(Number.isFinite(item.meanLoss) && item.meanLoss>=0 && Array.isArray(item.epochs) &&
      item.epochs.length===50 && Array.from(item.epochs).every(e=>count(e) && e>=1 && e<=40));
    validation[k]={minEpoch:Math.min(...item.epochs),maxEpoch:Math.max(...item.epochs),meanLoss:item.meanLoss};
  }
  shape(data.studies,Object.keys(groups));
  const studies={};
  for (const [k,ref] of Object.entries(groups)) studies[k]=checkStudy(data.studies[k],ref);
  return {schema:'cerbro-encoder-inspection-v1',protocol:cpuReplay.protocol,
    trainingSha256:cpuReplay.trainingSha256,referenceSha256:{transfer,cho:choHash},
    fits:summary.total,pairs:summary.pairs,maxAbsoluteError:data.innerReplay.maxAbsoluteError,
    validation,studies,attribution:[...graz.attribution,cho.attribution],
    limitations:'Local consistency check only. Reference digests are supplied by the operator. Training, source bytes and participant-level results were not authenticated. Directional cues confound interpretation. No clinical use.'};
}

export async function readEncoderFile(file) {
  requireValue(file && count(file.size) && file.size>0 && file.size<=65536);
  return inspectEncoder(JSON.parse(await file.text()));
}
