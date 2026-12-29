// Local pipe only. The parent sends a lossless binary crop and adjusted affine for one verified mask.
// No path, person, date, reference image or original header is required.
import { createInterface } from 'node:readline';
import { parseLesionMask, compareLesionMasks, MASK_MAX_VOXELS } from '../web/lib/lesion-masks.mjs';

const check=ok=>{if(!ok)throw Error('Invalid crop control');};

function evaluate({shape,space,affine,points}) {
  check(Array.isArray(shape)&&shape.length===3&&shape.every(x=>Number.isInteger(x)&&x>0&&x<=32767));
  const n=shape[0]*shape[1]*shape[2];
  check(n<=MASK_MAX_VOXELS&&Number.isInteger(space)&&space>=1&&space<=5);
  check(Array.isArray(affine)&&affine.length===3&&affine.every(row=>row.length===4&&row.every(Number.isFinite)));
  check(Array.isArray(points)&&points.length>0&&points.length<=1e6);
  const bytes=new Uint8Array(352+n), header=new DataView(bytes.buffer);
  header.setInt32(0,348,true);
  header.setInt16(40,3,true);
  header.setInt16(70,2,true);
  header.setInt16(72,8,true);
  header.setFloat32(108,352,true);
  header.setUint8(123,2);
  header.setInt16(254,space,true);
  header.setUint32(344,0x6e2b3100,false);
  for(let axis=0;axis<3;axis++) {
    header.setInt16(42+2*axis,shape[axis],true);
    header.setFloat32(80+4*axis,Math.hypot(...affine.map(row=>row[axis])),true);
    for(let j=0;j<4;j++) header.setFloat32(280+16*axis+4*j,affine[axis][j],true);
  }
  const strides=[1,shape[0],shape[0]*shape[1]];
  function paint(axis,sign) {
    const step=strides[axis];
    bytes.fill(0,352);
    for(const index of points) {
      check(Number.isSafeInteger(index)&&index>=0&&index<n);
      const coordinate=Math.floor(index/step)%shape[axis];
      if(coordinate+sign>=0&&coordinate+sign<shape[axis]) bytes[352+index+sign*step]=1;
    }
  }
  paint(0,0);
  const reference=parseLesionMask(bytes);
  const identity=compareLesionMasks(reference,reference);
  check(identity.dice===1&&identity.iou===1&&identity.tp===points.length);
  const results=[];
  let rejected=0;
  for(let axis=0;axis<3;axis++) {
    for(const sign of [-1,1]) {
      paint(axis,sign);
      const pair=compareLesionMasks(reference,parseLesionMask(bytes));
      results.push([pair.tp,pair.fp,pair.fn,pair.dice,pair.iou]);
    }
    paint(0,0);
    for(let row=0;row<3;row++) header.setFloat32(292+16*row,affine[row][3]+affine[row][axis],true);
    const other=parseLesionMask(bytes);
    try {
      compareLesionMasks(reference,other);
    } catch(error) {
      if(!error.message.startsWith('The paired masks use different grids')) throw error;
      ++rejected;
    } finally {
      for(let row=0;row<3;row++) header.setFloat32(292+16*row,affine[row][3],true);
    }
  }
  check(rejected===3);
  return {identity:identity.tp,results,rejected};
}

for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
  try {
    check(line.length<=12_000_000);
    process.stdout.write(JSON.stringify(evaluate(JSON.parse(line)))+'\n');
  } catch {
    process.stdout.write('{"error":"Failed crop check"}\n');
  }
}
