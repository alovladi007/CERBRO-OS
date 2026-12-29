// Private, descriptive scanner summaries. Never retain participant or image rows.
import {readLesionMask,MASK_MAX_BYTES} from './lesion-masks.mjs';
import {BOUNDARY_METHOD,createBoundaryComparison,checkBoundaryTolerance} from './lesion-boundaries.mjs';
import {VASCULAR_INPUT,decodeVascularManifest,validateVascularInput,vascularDigest} from './vascular-review.mjs';

export const BOUNDARY_INPUT='cerbro-boundary-pairs-v1';
export const BOUNDARY_SCHEMA='cerbro-scanner-boundaries-v1';
const MIN=5;
const valid=(ok,msg)=>{if(!ok)throw Error(msg);};
const matches=(value,regex)=>typeof value==='string'&&regex.test(value);
const sha=value=>matches(value,/^[a-f0-9]{64}$/);
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
const ratio=(n,d)=>d?n/d:null;
function fields(obj,keys){
  valid(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&
    keys.every(k=>Object.hasOwn(obj,k)),'Use the exact boundary manifest fields without notes or identifying details.');
}

function compactPairs(input,toleranceMm){
  fields(input,['schema','sourceSha256','toleranceMm','pairs']);
  valid(input.schema===BOUNDARY_INPUT&&sha(input.sourceSha256),
    'Check the boundary manifest schema and source inventory digest.');
  valid(input.toleranceMm===toleranceMm,'The tolerance must match the mask-only manifest.');
  valid(Array.isArray(input.pairs)&&input.pairs.length>=MIN&&input.pairs.length<=256,
    'Use one mask pair for each of 5–256 people.');
  const people=new Set();
  for(const row of input.pairs){
    fields(row,['person','scanner','reference','predicted']);
    valid(matches(row.person,/^[a-zA-Z0-9_-]{1,64}$/)&&matches(row.scanner,/^M[0-9]{3}$/),
      'Use nonidentifying person codes and scanner codes such as M001.');
    const id=row.person.toLowerCase();
    valid(!people.has(id),'Use one pair per distinct person.');
    people.add(id);
  }
  return input.pairs;
}

function bindPairs(rows,files){
  const required=new Set(),folded=new Set(),assigned=new Map();
  for(const row of rows)for(const f of [row.reference,row.predicted]){
    fields(f,['name','sha256']);
    valid(matches(f.name,/^[A-Za-z0-9_-]{1,96}\.nii(?:\.gz)?$/)&&sha(f.sha256),
      'Use coded mask basenames and SHA-256 digests of the original files.');
    valid(!folded.has(f.name.toLowerCase()),'Give each mask a distinct basename, ignoring case.');
    required.add(f.name);
    folded.add(f.name.toLowerCase());
  }
  valid(files.length===required.size,'Choose exactly the set of listed mask files.');
  let size=0;
  for(const file of files){
    valid(file instanceof Blob&&required.delete(file.name)&&file.size>0&&file.size<=MASK_MAX_BYTES,
      'Missing, duplicate, oversized or unrelated mask file.');
    size+=file.size;
    assigned.set(file.name,file);
  }
  valid(size<=2**30,'Boundary review accepts at most 1 GiB of mask files.');
  return assigned;
}

// Do not publish summary values supported by 1–4 people, even if there are
// many points. A zero denominator has no estimate, never an ideal score.
const small=n=>n>0&&n<MIN;
function summarize(rows){
  const n=rows.length,count=status=>rows.filter(r=>r.status===status).length;
  const sum=key=>rows.reduce((s,r)=>s+(r[key]??0),0);
  const bothEmpty=count('bothEmpty'),predictionEmpty=count('predictionEmpty'),referenceEmpty=count('referenceEmpty');
  const definedDice=n-bothEmpty,definedHd95=count('measured');
  const referencePeople=definedDice-referenceEmpty,predictedPeople=definedDice-predictionEmpty;
  const referencePoints=sum('referencePoints'),predictedPoints=sum('predictedPoints');
  const missedPoints=sum('missedPoints'),excessPoints=sum('excessPoints');
  const pointSupport=[referencePeople,predictedPeople].every(k=>!small(k));
  return {people:n,bothEmpty,referenceEmpty,predictionEmpty,definedDice,definedHd95,referencePeople,predictedPeople,
    meanSurfaceDice:definedDice>=MIN?sum('surfaceDice')/definedDice:null,
    meanVoxelDice:definedDice>=MIN?sum('voxelDice')/definedDice:null,
    meanHd95Mm:definedHd95>=MIN?sum('hd95Mm')/definedHd95:null,
    points:pointSupport?{referencePoints,predictedPoints,missedPoints,excessPoints,
      missedFraction:ratio(missedPoints,referencePoints),excessFraction:ratio(excessPoints,predictedPoints),
      pooledSurfaceDice:ratio(referencePoints+predictedPoints-missedPoints-excessPoints,
        referencePoints+predictedPoints)}:null};
}

function scanners(groups){
  const summaries=[];
  for(const code of [...groups.keys()].sort()){
    const s=summarize(groups.get(code));
    // Suppress the entire partition to avoid recoverable small complementary groups.
    if([s.people,s.definedDice,s.definedHd95,s.referencePeople,s.predictedPeople].some(small))return null;
    summaries.push({code,...s});
  }
  return summaries;
}

export async function reviewBoundaryStudy(bytes,files,{toleranceMm,signal,onProgress,requireHoldout=false}={}){
  signal?.throwIfAborted();
  checkBoundaryTolerance(toleranceMm);
  valid(Array.isArray(files)&&files.length<=512,'Choose at most 512 masks.');
  // Snapshot the original bytes before async work, so the receipt matches what was decoded.
  valid(bytes instanceof Uint8Array&&bytes.length<=2*1024*1024,'Choose a JSON manifest up to 2 MiB.');
  const original=new Uint8Array(bytes),selected=files.slice();
  const input=decodeVascularManifest(original);
  const holdout=input?.schema===VASCULAR_INPUT;
  valid(!requireHoldout||holdout,'Choose the full vascular holdout manifest above.');
  if(holdout)await validateVascularInput(input,selected);
  const rows=holdout?input.heldOut:compactPairs(input,toleranceMm);
  const assigned=bindPairs(rows,selected);
  const manifestSha256=await vascularDigest(original);
  const analysisSha256=await vascularDigest(encode({method:BOUNDARY_METHOD,manifestSha256,toleranceMm}));
  const groups=new Map(),scores=[],seenReferences=new Set();
  const read=f=>readLesionMask(assigned.get(f.name),{sha256:f.sha256,signal});
  const compare=createBoundaryComparison();
  let voxelValues=0;
  for(const row of rows){
    signal?.throwIfAborted();
    const reference=await read(row.reference);
    if(reference.positiveVoxels){
      // Match decoded labels and geometry despite different gzip or integer encodings.
      const key=JSON.stringify([reference.shape,reference.spaceCode,reference.affine,
        await vascularDigest(reference.voxels)]);
      valid(!seenReferences.has(key),'Repeated nonempty reference grid and labels across people.');
      seenReferences.add(key);
    }
    const prediction=await read(row.predicted);
    signal?.throwIfAborted();
    const result=compare(reference,prediction,toleranceMm);
    scores.push(result);
    if(!groups.has(row.scanner))groups.set(row.scanner,[]);
    groups.get(row.scanner).push(result);
    voxelValues+=2*result.voxels;
    onProgress?.(scores.length,rows.length);
  }
  signal?.throwIfAborted();
  return {schema:BOUNDARY_SCHEMA,method:BOUNDARY_METHOD,inputSchema:input.schema,toleranceMm,
    toleranceSource:holdout?'separate setting outside the vascular protocol':'mask-only manifest',
    sourceSha256:input.sourceSha256,protocolSha256:holdout?input.protocolSha256:null,manifestSha256,analysisSha256,
    maskFiles:assigned.size,voxelValues,overall:summarize(scores),byScanner:scanners(groups),
    policy:'Six-face foreground boundary voxel centres. Euclidean millimeters at or below tolerance count. Surface Dice weights points. HD95 is the larger directional nearest-rank 95th percentile. Person means exclude two empty masks and HD95 requires two positive masks. One empty mask scores zero Dice.',
    suppression:'Scores need five contributors. Point totals need five per nonempty direction. All scanner rows withheld for any 1–4 person group or metric support. Empty counts are descriptive.',
    limitations:'Declared scanner and person codes. Header checks cannot verify anatomical registration, identities or model independence. No validation or clinical use. Review aggregate disclosure risk before sharing.'};
}
