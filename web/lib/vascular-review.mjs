// Offline, retrospective research review. No model fitting, network calls or participant outputs.
import {readLesionMask,compareLesionMasks,MASK_MAX_BYTES} from './lesion-masks.mjs';

export const VASCULAR_INPUT='cerbro-vascular-input-v1';
export const VASCULAR_SCHEMA='cerbro-vascular-review-v1';
export const VASCULAR_MAX_BYTES=2*1024*1024;
const MAX_PEOPLE=256;
const MIN_GROUP=5;
const DIGEST=/^[a-f0-9]{64}$/;
const protocolKeys=['endpoint','modelSha256','freezeHour','predictByHours','targetHours','toleranceHours','threshold'];
const check=(ok,message)=>{if(!ok)throw Error(message);};
const sha=value=>typeof value==='string'&&DIGEST.test(value);
const opaque=(value,pattern)=>typeof value==='string'&&pattern.test(value);
const hour=value=>Number.isSafeInteger(value)&&value>=0&&value<=10_000_000;
const probability=value=>Number.isFinite(value)&&value>=0&&value<=1;
const divide=(n,d)=>d?n/d:null;

function fields(obj,keys) {
  check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&
    keys.every(k=>Object.hasOwn(obj,k)), 'Use the exact manifest fields. Exclude names, dates, notes and identifiers.');
}

function decode(bytes) {
  check(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=VASCULAR_MAX_BYTES,
    'Choose a nonempty JSON manifest up to 2 MiB.');
  let text,input;
  try{
    text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    input=JSON.parse(text);
  }catch{throw Error('Use valid UTF-8 JSON for the study manifest.');}
  // All permitted string fields are restricted ASCII codes without escaping.
  check(!text.includes('\\'),'Do not escape manifest keys or values.');
  let count=0;
  function inspect(x,depth){
    check(depth<8,'Unsupported JSON nesting.');
    if(!x||typeof x!=='object')return;
    if(!Array.isArray(x))count+=Object.keys(x).length;
    for(const v of Object.values(x))inspect(v,depth+1);
  }
  inspect(input,0);
  check((text.match(/"[^"]*"\s*:/g)||[]).length===count,'Duplicate manifest keys.');
  return input;
}

async function digest(bytes) {
  check(globalThis.crypto?.subtle,'Use HTTPS or localhost for local file verification.');
  const value=await globalThis.crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('');
}

export async function protocolFingerprint(policy) {
  fields(policy,protocolKeys);
  check(opaque(policy.endpoint,/^E[0-9]{3}$/)&&sha(policy.modelSha256),
    'Supply the reviewed endpoint code and model SHA-256.');
  check([policy.freezeHour,policy.predictByHours,policy.targetHours,policy.toleranceHours].every(hour)&&
    policy.freezeHour>0&&policy.targetHours-policy.toleranceHours>policy.predictByHours&&
    probability(policy.threshold)&&policy.threshold>0&&policy.threshold<1,
    'The prediction deadline must precede the outcome window. Freeze the threshold strictly between zero and one.');
  const canonical=Object.fromEntries(protocolKeys.map(k=>[k,policy[k]]));
  return digest(new TextEncoder().encode(JSON.stringify(canonical)));
}

function validateStudy(input,files) {
  const {development,heldOut,protocol:p}=input;
  check(Array.isArray(development)&&development.length>0&&development.length<=10000&&
    Array.isArray(heldOut)&&heldOut.length>=MIN_GROUP&&heldOut.length<=MAX_PEOPLE,
    'Declare 1–10,000 development participants and 5–256 held-out participants.');
  const people=new Set(),needed=new Set();
  function enroll(person){
    check(opaque(person,/^[a-zA-Z0-9_-]{1,64}$/),'Use stable, nonidentifying person codes.');
    const key=person.toLowerCase();
    check(!people.has(key),'Repeated person or development and holdout overlap.');
    people.add(key);
  }
  function bind(file){
    fields(file,['name','sha256']);
    check(opaque(file.name,/^[A-Za-z0-9_-]{1,96}\.nii(?:\.gz)?$/)&&sha(file.sha256),
      'Each mask needs a short coded .nii or .nii.gz basename and the original file SHA-256.');
    check(!needed.has(file.name),'Use a distinct file name for each image.');
    needed.add(file.name);
  }
  for(const row of development){
    fields(row,['person','lastOutcomeHour']);
    enroll(row.person);
    check(hour(row.lastOutcomeHour)&&row.lastOutcomeHour<p.freezeHour,
      'All development outcomes must be available strictly before the protocol freeze.');
  }
  for(const row of heldOut){
    fields(row,['person','site','scanner','onsetHour','scanHour','predictionHour','assessmentHour',
      'probability','prediction','outcome','reference','predicted']);
    enroll(row.person);
    check(opaque(row.site,/^S[0-9]{3}$/)&&opaque(row.scanner,/^M[0-9]{3}$/),
      'Use coded site and scanner groups such as S001 and M001.');
    const {onsetHour:onset,scanHour:scan,predictionHour:prediction,assessmentHour:assessment}=row;
    check([onset,scan,prediction,assessment].every(hour)&&p.freezeHour<onset&&onset<=scan&&
      scan<=prediction&&prediction-onset<=p.predictByHours&&prediction<assessment&&
      Math.abs(assessment-onset-p.targetHours)<=p.toleranceHours,
      'Holdout onset, scan, prediction or assessment violates the frozen study clock.');
    check(probability(row.probability)&&[0,1].includes(row.outcome)&&
      row.prediction===Number(row.probability>=p.threshold),
      'Use observed binary outcomes, probabilities in [0, 1] and binary predictions at the frozen threshold.');
    bind(row.reference);
    bind(row.predicted);
  }
  check(files.length===needed.size,'Select the complete set of reviewed pairs without extra files.');
  let size=0;
  const assigned=new Map();
  for(const f of files){
    check(f instanceof Blob&&needed.delete(f.name)&&f.size>0&&f.size<=MASK_MAX_BYTES,
      'Missing, duplicate, oversized or unrelated image in the selected masks.');
    size+=f.size;
    assigned.set(f.name,f);
  }
  check(size<=2**31,'Total mask file size exceeds 2 GiB.');
  return assigned;
}

function summarize(rows) {
  let tp=0,tn=0,fp=0,fn=0,expected=0,brier=0,early=0,acquired=0,followup=0;
  let dice=0,iou=0,bothEmpty=0,missed=0,extra=0,volumeAbsoluteError=0;
  let intersection=0,union=0;
  const bins=Array.from({length:5},(_,i)=>({lower:i/5,upper:(i+1)/5,count:0,expected:0,positive:0}));
  for(const {row,mask} of rows){
    const {prediction,outcome,probability:p}=row;
    if(prediction){if(outcome)tp++;else fp++;}
    else if(outcome)fn++;else tn++;
    brier+=(p-outcome)**2;
    expected+=p;
    const bin=bins[Math.min(4,Math.floor(5*p))];
    bin.count++;bin.expected+=p;bin.positive+=outcome;
    acquired+=row.scanHour-row.onsetHour;
    early+=row.predictionHour-row.onsetHour;
    followup+=row.assessmentHour-row.onsetHour;
    if(mask.dice===null)bothEmpty++;
    else{dice+=mask.dice;iou+=mask.iou;}
    if(mask.referenceVoxels&&!mask.predictedVoxels)missed++;
    if(!mask.referenceVoxels&&mask.predictedVoxels)extra++;
    volumeAbsoluteError+=Math.abs(mask.referenceMl-mask.predictedMl);
    intersection+=mask.tp;
    union+=mask.tp+mask.fp+mask.fn;
  }
  const n=rows.length,defined=n-bothEmpty;
  const groups=bins.filter(bin=>bin.count>0);
  const calibration=groups.map(bin=>({lower:bin.lower,upper:bin.upper,people:bin.count,
    meanProbability:bin.expected/bin.count,observedRate:bin.positive/bin.count}));
  return {
    people:n,
    timing:{meanScanHours:acquired/n,meanPredictionHours:early/n,meanAssessmentHours:followup/n},
    overlap:{defined,bothEmpty,missed,extra,meanDice:divide(dice,defined),meanIoU:divide(iou,defined),
      pooledVoxelDice:divide(2*intersection,intersection+union),meanAbsoluteVolumeErrorMl:volumeAbsoluteError/n},
    outcome:{tp,fp,tn,fn,sensitivity:divide(tp,tp+fn),specificity:divide(tn,tn+fp),
      meanProbability:expected/n,observedRate:(tp+fn)/n,calibrationGap:(expected-(tp+fn))/n,
      brier:brier/n,expectedCalibrationError:groups.reduce((s,b)=>s+Math.abs(b.expected-b.positive),0)/n,
      bins:groups.every(b=>b.count>=MIN_GROUP)?calibration:null}
  };
}

function stratify(rows,key) {
  const groups=new Map();
  for(const item of rows){
    const code=item.row[key];
    if(!groups.has(code))groups.set(code,[]);
    groups.get(code).push(item);
  }
  // Do not make the complement of a tiny group available by subtracting from the total.
  if([...groups.values()].some(group=>group.length<MIN_GROUP))return null;
  return [...groups.keys()].sort().map(code=>({code,...summarize(groups.get(code))}));
}

// A separate local boundary review can reuse these exact gates without
// running or exposing the outcome analysis.
export {decode as decodeVascularManifest,digest as vascularDigest};
export async function validateVascularInput(input,files) {
  fields(input,['schema','sourceSha256','protocolSha256','protocol','development','heldOut']);
  check(input.schema===VASCULAR_INPUT&&sha(input.sourceSha256)&&sha(input.protocolSha256),
    'Check the manifest schema, source digest and frozen protocol digest.');
  const policy=input.protocol;
  check(await protocolFingerprint(policy)===input.protocolSha256,
    'Protocol digest mismatch. Use the original approved settings.');
  return validateStudy(input,files);
}

export async function reviewVascular(bytes,files,{signal,onProgress}={}) {
  signal?.throwIfAborted();
  const input=decode(bytes);
  const assigned=await validateVascularInput(input,files);
  const policy=input.protocol;
  const rows=[],references=new Set();
  let voxelValues=0;
  const read=entry=>readLesionMask(assigned.get(entry.name),{sha256:entry.sha256,signal});
  for(const row of input.heldOut){
    signal?.throwIfAborted();
    const reference=await read(row.reference);
    const predicted=await read(row.predicted);
    const mask=compareLesionMasks(reference,predicted);
    voxelValues+=2*mask.voxels;
    check(voxelValues<=1_000_000_000,'Mask pairs exceed the one-billion-value review limit.');
    if(mask.referenceVoxels){
      check(!references.has(row.reference.sha256),'Repeated nonempty reference image across held-out people.');
      references.add(row.reference.sha256);
    }
    rows.push({row,mask});
    onProgress?.(rows.length,input.heldOut.length);
  }
  signal?.throwIfAborted();
  // Never copy manifest rows, person codes, image digests or absolute study times into the export.
  return {schema:VASCULAR_SCHEMA,sourceSha256:input.sourceSha256,protocolSha256:input.protocolSha256,
    manifestSha256:await digest(bytes),modelSha256:policy.modelSha256,endpoint:policy.endpoint,
    threshold:policy.threshold,predictByHours:policy.predictByHours,targetHours:policy.targetHours,
    toleranceHours:policy.toleranceHours,developmentPeople:input.development.length,
    holdoutPeople:rows.length,maskFiles:assigned.size,voxelValues,
    overall:summarize(rows),bySite:stratify(rows,'site'),byScanner:stratify(rows,'scanner'),
    policy:'One pair per held-out person. Scores at or above threshold count positive. Both-empty pairs are excluded from mean overlap. Five fixed probability bins. Group tables require at least five people per nonempty group.',
    limitations:'Declared split and timing only. Header geometry cannot prove anatomical registration. Review disclosure risk before sharing. Research use only.'};
}
