// Private binary pipe only. No path, original header or person information.
// Python sends the independent signed foreground offsets for literal comparison.
// Responses contain scalar checks only and never leave the parent process.
import {readSync,writeSync} from 'node:fs';
import {parseLesionMask,compareLesionMasks,MASK_MAX_VOXELS} from '../web/lib/lesion-masks.mjs';
import {compareLesionBoundaries} from '../web/lib/lesion-boundaries.mjs';

const check=ok=>{if(!ok)throw Error('Boundary control failed');};
const read=n=>{
  const data=Buffer.allocUnsafe(n);
  let i=0;
  while(i<n){
    const count=readSync(0,data,i,n-i,null);
    check(count>0);
    i+=count;
  }
  return data;
};
function reply(data){
  const line=Buffer.from(JSON.stringify(data)+'\n');
  check(line.length<4096&&writeSync(1,line)===line.length);
}

function referenceGrid(header){
  const shape=[0,4,8].map(k=>header.readUInt32LE(k));
  const n=shape[0]*shape[1]*shape[2],space=header.readUInt32LE(12),count=header.readUInt32LE(16);
  check(n<=MASK_MAX_VOXELS&&shape.every(v=>v>0&&v<32768)&&space>=1&&space<=5);
  check(count>0&&count<=Math.min(n,1_000_000));
  const affine=Array.from({length:3},(_,i)=>[0,1,2,3].map(j=>header.readDoubleLE(20+32*i+8*j)));
  check(affine.flat().every(Number.isFinite));
  const bytes=Buffer.alloc(352+n);
  bytes.writeInt32LE(348,0);
  bytes.writeInt16LE(3,40);
  bytes.writeInt16LE(2,70);
  bytes.writeInt16LE(8,72);
  bytes.writeFloatLE(352,108);
  bytes[123]=2;
  bytes.writeInt16LE(space,254);
  bytes.writeUInt32BE(0x6e2b3100,344);
  for(let axis=0;axis<3;axis++){
    bytes.writeInt16LE(shape[axis],42+2*axis);
    bytes.writeFloatLE(Math.hypot(...affine.map(row=>row[axis])),80+4*axis);
    for(let j=0;j<4;j++)bytes.writeFloatLE(affine[axis][j],280+16*axis+4*j);
  }
  const points=read(4*count);
  let last=-1;
  for(let i=0;i<count;i++){
    const offset=points.readUInt32LE(4*i);
    check(offset<n&&offset>last);
    bytes[352+offset]=1;
    last=offset;
  }
  const ref=parseLesionMask(bytes);
  check(ref.positiveVoxels===count&&ref.spaceCode===space);
  check(affine.every((row,i)=>row.every((v,j)=>Math.fround(v)===ref.affine[i][j])));
  return {ref,bytes,points,affine,shape,count};
}

function identity({ref,bytes,affine}){
  const result=compareLesionBoundaries(ref,ref,.5);
  let rejected=0;
  for(let axis=0;axis<3;axis++){
    for(let j=0;j<3;j++)bytes.writeFloatLE(affine[j][3]+affine[j][axis],292+16*j);
    const other=parseLesionMask(bytes);
    try{
      compareLesionBoundaries(ref,other,.5);
    }catch(e){
      check(e.message.startsWith('The paired masks use different grids'));
      rejected++;
    }
    for(let j=0;j<3;j++)bytes.writeFloatLE(affine[j][3],292+16*j);
  }
  check(rejected===3);
  return {identity:result,rejected};
}

function shift({ref,bytes,points,shape,count},axis,sign){
  const size=read(4).readUInt32LE();
  check(size>0&&size<=count);
  const expected=read(4*size);
  const stride=[1,shape[0],shape[0]*shape[1]][axis];
  bytes.fill(0,352);
  let retained=0;
  for(let i=0;i<count;i++){
    const offset=points.readUInt32LE(4*i);
    const moved=Math.floor(offset/stride)%shape[axis]+sign;
    if(moved<0||moved>=shape[axis])continue;
    const target=offset+sign*stride;
    check(retained<size&&target===expected.readUInt32LE(4*retained));
    retained++;
    bytes[352+target]=1;
  }
  check(retained===size);
  const prediction=parseLesionMask(bytes);
  const {tp,fp,fn}=compareLesionMasks(ref,prediction);
  check(tp+fn===count&&tp+fp===retained);
  const forward=compareLesionBoundaries(ref,prediction,.5);
  const reverse=compareLesionBoundaries(prediction,ref,.5);
  return {forward,reverse,overlap:[tp,fp,fn],clipped:count-retained};
}

function candidate(){
  const grid=referenceGrid(read(116));
  reply(identity(grid));
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
    if(grid.bytes.length>2_000_000)globalThis.gc?.();
    reply(shift(grid,axis,sign));
  }
  return grid.bytes.length;
}

try{
  for(;;){
    const kind=read(1)[0];
    if(kind===68){reply({done:true});break;}
    check(kind===67);
    if(candidate()>2_000_000)globalThis.gc?.();
  }
}catch{
  // A malformed frame or failed comparison cannot disclose details or a partial receipt.
  process.exitCode=1;
}
