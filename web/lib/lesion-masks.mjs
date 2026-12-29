// Offline binary-mask reader. Only accept unambiguous 3-D, single-file NIfTI-1 grids.
export const MASK_MAX_BYTES=64*1024*1024;
export const MASK_MAX_VOXELS=32_000_000;
const check=(ok,message)=>{ if(!ok)throw Error(message); };
const parsed=new WeakMap();
const ratio=(n,d)=>d?n/d:null;
const finite=Number.isFinite;

function sameGrid(a,b,shape) {
  // Compare the physical location of all corners. Include a basis step on singleton axes.
  for(let corner=0;corner<8;corner++){
    const point=shape.map((n,i)=>(corner&(1<<i))?Math.max(1,n-1):0).concat(1);
    for(let i=0;i<3;i++){
      const delta=point.reduce((sum,v,j)=>sum+v*(a[i][j]-b[i][j]),0);
      if(!finite(delta)||Math.abs(delta)>.001)return false;
    }
  }
  return true;
}

function quaternion(f,spacing) {
  let b=f(256), c=f(260), d=f(264);
  const norm=b*b+c*c+d*d, qfac=f(76);
  check(finite(norm)&&norm<=1+4e-7&&[-1,0,1].includes(qfac),'Invalid NIfTI quaternion.');
  let a=Math.sqrt(Math.max(0,1-norm));
  if(1-norm<4e-7){
    const s=Math.sqrt(norm);
    a=0;b/=s;c/=s;d/=s;
  }
  const r=[
    [a*a+b*b-c*c-d*d,2*(b*c-a*d),2*(b*d+a*c)],
    [2*(b*c+a*d),a*a+c*c-b*b-d*d,2*(c*d-a*b)],
    [2*(b*d-a*c),2*(c*d+a*b),a*a+d*d-c*c-b*b]
  ];
  const scale=[spacing[0],spacing[1],spacing[2]*(qfac||1)];
  return r.map((row,i)=>row.map((v,j)=>v*scale[j]).concat(f(268+4*i)));
}

function transform(f,i16,shape) {
  const spacing=[80,84,88].map(f);
  check(spacing.every(x=>x>=.01&&x<=100),'Invalid NIfTI voxel spacing in millimeters.');
  const q=i16(252),s=i16(254);
  check(q>=0&&q<=5&&s>=0&&s<=5&&(q||s)&&(!q||!s||q===s),
    'A consistent coded NIfTI reference space is required.');
  const qform=q?quaternion(f,spacing):null;
  const sform=s?Array.from({length:3},(_,i)=>[0,4,8,12].map(j=>f(280+16*i+j))):null;
  check(!qform||!sform||sameGrid(qform,sform,shape),'Conflicting NIfTI spatial transforms.');
  const matrix=sform||qform;
  check(matrix.flat().every(finite),'Nonfinite NIfTI transform.');
  for(let j=0;j<3;j++){
    const norm=Math.hypot(...matrix.map(r=>r[j]));
    check(Math.abs(norm-spacing[j])<=.0001,'Spatial transform and voxel sizes disagree.');
  }
  const [[a,b,c],[d,e,g],[h,i,j]]=matrix;
  const volume=Math.abs(a*(e*j-g*i)-b*(d*j-g*h)+c*(d*i-e*h));
  check(finite(volume)&&volume>.0001*spacing[0]*spacing[1]*spacing[2],
    'Degenerate NIfTI transform.');
  const affine=Object.freeze([...matrix,[0,0,0,1]].map(row=>Object.freeze(row)));
  return {affine,spaceCode:s||q,voxelVolumeMm3:volume};
}

export function parseLesionMask(input) {
  const data=input instanceof ArrayBuffer?new Uint8Array(input):input;
  check(data instanceof Uint8Array&&data.byteLength>=353&&data.byteLength<=MASK_MAX_BYTES,
    'Each decompressed NIfTI must fit within 64 MiB.');
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const le=view.getInt32(0,true)===348;
  const i16=offset=>view.getInt16(offset,le);
  const f=offset=>view.getFloat32(offset,le);
  check(view.getInt32(0,le)===348&&view.getUint32(344,false)===0x6e2b3100&&
    f(108)===352&&view.getUint32(348,false)===0,'Use single-file NIfTI-1 with no header extensions.');
  const shape=Object.freeze([42,44,46].map(i16));
  const n=shape[0]*shape[1]*shape[2];
  check(i16(40)===3&&shape.every(k=>k>0)&&n<=MASK_MAX_VOXELS&&
    [48,50,52,54].every(k=>[0,1].includes(i16(k))),'Use a 3-D mask of at most 32 million voxels.');
  const width=i16(72)/8;
  check(((i16(70)===2&&width===1)||(i16(70)===4&&width===2))&&
    [0,1].includes(f(112))&&f(116)===0,'Use unscaled uint8 or int16 labels.');
  check(data.byteLength===352+n*width,'Unexpected NIfTI payload length.');
  check((view.getUint8(123)&7)===2,'Set NIfTI spatial units to millimeters.');
  const grid=transform(f,i16,shape);
  const voxels=new Uint8Array(n);
  let positiveVoxels=0;
  for(let k=0;k<n;k++){
    const value=width===1?data[k+352]:i16(352+2*k);
    if(value!==0&&value!==1)throw Error('Masks must contain binary labels 0 and 1 only.');
    voxels[k]=value;
    positiveVoxels+=value;
  }
  const result=Object.freeze({...grid,shape,get voxels(){return voxels.slice();},positiveVoxels,
    volumeMl:positiveVoxels*grid.voxelVolumeMm3/1000});
  parsed.set(result,voxels);
  return result;
}

async function inflate(bytes,signal) {
  check(typeof DecompressionStream==='function','Use uncompressed NIfTI in this browser.');
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader=stream.getReader();
  let length=0;
  const parts=[];
  try{
    while(true){
      signal?.throwIfAborted();
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.length;
      check(length<=MASK_MAX_BYTES,'Decompressed mask exceeds 64 MiB.');
      parts.push(value);
    }
  }catch{
    await reader.cancel().catch(()=>{});
    signal?.throwIfAborted();
    throw Error('Invalid gzip data or decompressed mask exceeds 64 MiB.');
  }finally{reader.releaseLock();}
  const out=new Uint8Array(length);
  let pos=0;
  for(const part of parts){out.set(part,pos);pos+=part.length;}
  return out;
}

export async function readLesionMask(file,{sha256,signal}={}) {
  signal?.throwIfAborted();
  check(file instanceof Blob&&file.size>0&&file.size<=MASK_MAX_BYTES,'Select a NIfTI file up to 64 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  if(sha256!==undefined){
    check(typeof sha256==='string'&&/^[0-9a-f]{64}$/.test(sha256)&&globalThis.crypto?.subtle,
      'Local SHA-256 verification requires HTTPS or localhost and a valid digest.');
    const actual=new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes));
    check(Array.from(actual,b=>b.toString(16).padStart(2,'0')).join('')===sha256,
      'Mask bytes do not match the reviewed digest.');
  }
  const gzip=bytes[0]===31&&bytes[1]===139;
  if(file.name!==undefined)check((gzip?/\.nii\.gz$/i:/\.nii$/i).test(file.name),
    'Mask data and .nii or .nii.gz file extension disagree.');
  const payload=gzip?await inflate(bytes,signal):bytes;
  signal?.throwIfAborted();
  return parseLesionMask(payload);
}

export function compareLesionMasks(reference,prediction) {
  check(parsed.has(reference)&&parsed.has(prediction),'Select two parsed binary masks.');
  check(reference.spaceCode===prediction.spaceCode&&reference.shape.every((v,i)=>v===prediction.shape[i])&&
    sameGrid(reference.affine,prediction.affine,reference.shape),
    'The paired masks use different grids or reference spaces. Verify alignment before review.');
  const ref=parsed.get(reference),pred=parsed.get(prediction),voxels=ref.length;
  let tp=0,fp=0,fn=0;
  for(let i=0;i<voxels;i++){
    const a=ref[i],b=pred[i];
    if(a===1){ if(b===1)tp++;else fn++; }
    else if(b===1)fp++;
  }
  return {voxels,referenceVoxels:tp+fn,predictedVoxels:tp+fp,
    referenceMl:reference.volumeMl,predictedMl:prediction.volumeMl,
    tp,fp,tn:voxels-tp-fp-fn,fn,dice:ratio(2*tp,2*tp+fp+fn),iou:ratio(tp,tp+fp+fn),
    sensitivity:ratio(tp,tp+fn),precision:ratio(tp,tp+fp)};
}
