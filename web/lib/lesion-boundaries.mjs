// Exact six-face boundary voxel centres. Only scalar summaries leave the comparison.
import {compareLesionMasks} from './lesion-masks.mjs';

export const BOUNDARY_METHOD='cerbro-voxel-centre-boundaries-v1';
export const BOUNDARY_POINT_LIMIT=150_000;
const PAIR_WORK=32_000_000;
const MAX_POINTS=2_000_000;
const MAX_VALUES=512_000_000;
const MAX_WORK=120_000_000;

export function checkBoundaryTolerance(toleranceMm) {
  if(!Number.isFinite(toleranceMm)||toleranceMm<0||toleranceMm>100)
    throw Error('Specify a boundary tolerance from 0 to 100 millimeters.');
}

// Remove the same physical origin from both point sets *before* multiplying.
// Do not snap almost-aligned masks together or lose small steps at a huge offset.
function boundary(mask,origin) {
  if(!mask.positiveVoxels)return new Float64Array();
  const [nx,ny,nz]=mask.shape, plane=nx*ny;
  const a=mask.affine, v=mask.voxels;
  const out=new Float64Array(3*Math.min(BOUNDARY_POINT_LIMIT,mask.positiveVoxels));
  let at=0;
  for(let i=0;i<v.length;i++){
    if(!v[i])continue;
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/plane);
    if(x>0&&x<nx-1&&y>0&&y<ny-1&&z>0&&z<nz-1&&
       v[i-1]&&v[i+1]&&v[i-nx]&&v[i+nx]&&v[i-plane]&&v[i+plane])continue;
    if(at>=out.length)throw Error('A mask exceeds 150,000 boundary points. No subsampling is applied.');
    for(let axis=0;axis<3;axis++){
      const row=a[axis];
      out[at++]=row[0]*x+row[1]*y+row[2]*z+(row[3]-origin[axis]);
    }
  }
  return out.subarray(0,at);
}

// Balanced spatial index in physical coordinates. Median selection uses a
// three-way partition so entire repeated planes can be resolved in one pass.
// Each implicit median owns the tight box for its whole contiguous subtree.
function index(points,charge) {
  const n=points.length/3, ids=new Uint32Array(n), bounds=new Float64Array(n*6);
  for(let i=0;i<n;i++)ids[i]=3*i;
  function partition(lo,hi,mid,axis){
    while(hi-lo>1){
      charge(hi-lo);
      const pivot=points[ids[(lo+hi)>>1]+axis];
      let i=lo,left=lo,right=hi;
      while(i<right){
        const id=ids[i],value=points[id+axis];
        if(value<pivot){ids[i++]=ids[left];ids[left++]=id;}
        else if(value>pivot){ids[i]=ids[--right];ids[right]=id;}
        else i++;
      }
      if(mid<left)hi=left;
      else if(mid>=right)lo=right;
      else return;
    }
  }
  function build(lo,hi){
    if(lo===hi)return;
    charge(hi-lo);
    const mid=(lo+hi)>>1, start=6*mid;
    for(let k=0;k<3;k++){
      bounds[start+k]=Infinity;
      bounds[start+3+k]=-Infinity;
    }
    for(let i=lo;i<hi;i++)for(let k=0;k<3;k++){
      const v=points[ids[i]+k];
      if(v<bounds[start+k])bounds[start+k]=v;
      if(v>bounds[start+3+k])bounds[start+3+k]=v;
    }
    let axis=0,span=-1;
    for(let k=0;k<3;k++){
      const width=bounds[start+3+k]-bounds[start+k];
      if(width>span){span=width;axis=k;}
    }
    partition(lo,hi,mid,axis);
    build(lo,mid);
    build(mid+1,hi);
  }
  build(0,n);
  function lower(lo,hi,x,y,z){
    if(lo===hi)return Infinity;
    const s=6*((lo+hi)>>1);
    const dx=Math.max(bounds[s]-x,x-bounds[s+3],0);
    const dy=Math.max(bounds[s+1]-y,y-bounds[s+4],0);
    const dz=Math.max(bounds[s+2]-z,z-bounds[s+5],0);
    return dx*dx+dy*dy+dz*dz;
  }
  function search(lo,hi,x,y,z,best){
    charge(1);
    const mid=(lo+hi)>>1,k=ids[mid],dx=points[k]-x,dy=points[k+1]-y,dz=points[k+2]-z;
    best=Math.min(best,dx*dx+dy*dy+dz*dz);
    if(!best||hi-lo===1)return best;
    const left=lower(lo,mid,x,y,z),right=lower(mid+1,hi,x,y,z);
    if(left<right){
      if(left<best)best=search(lo,mid,x,y,z,best);
      if(right<best)best=search(mid+1,hi,x,y,z,best);
    }else{
      if(right<best)best=search(mid+1,hi,x,y,z,best);
      if(left<best)best=search(lo,mid,x,y,z,best);
    }
    return best;
  }
  return (x,y,z)=>Math.sqrt(search(0,n,x,y,z,Infinity));
}

function directed(from,to,toleranceMm,charge){
  const nearest=index(to,charge);
  const distances=new Float64Array(from.length/3);
  let outside=0;
  for(let i=0;i<distances.length;i++){
    const d=nearest(from[3*i],from[3*i+1],from[3*i+2]);
    if(d>toleranceMm)outside++;
    distances[i]=d;
  }
  distances.sort();
  return {outside,p95:distances[Math.ceil(19*distances.length/20)-1]};
}

// Retain counters only, so a scanner batch can discard both masks after each pair.
export function createBoundaryComparison(){
  let valuesLeft=MAX_VALUES,pointsLeft=MAX_POINTS,workLeft=MAX_WORK;
  return function compare(reference,prediction,toleranceMm){
    checkBoundaryTolerance(toleranceMm);
    const {voxels,dice}=compareLesionMasks(reference,prediction);
    if((valuesLeft-=2*voxels)<0)throw Error('Boundary review exceeds 512 million decoded voxel values.');
    const origin=reference.affine.slice(0,3).map((r,i)=>Math.min(r[3],prediction.affine[i][3]));
    const ref=boundary(reference,origin),pred=boundary(prediction,origin);
    const r=ref.length/3,p=pred.length/3;
    if((pointsLeft-=r+p)<0)throw Error('Boundary review exceeds two million boundary points.');
    const base={method:BOUNDARY_METHOD,toleranceMm,voxels,voxelDice:dice,referencePoints:r,predictedPoints:p};
    if(!r||!p)return {...base,status:r?'predictionEmpty':p?'referenceEmpty':'bothEmpty',
      missedPoints:r,excessPoints:p,reference95Mm:null,predicted95Mm:null,
      hd95Mm:null,surfaceDice:r+p?0:null};
    let pairLeft=PAIR_WORK;
    function charge(steps){
      pairLeft-=steps;
      workLeft-=steps;
      if(pairLeft<0||workLeft<0)throw Error('Exact boundary search exceeds the local work limit.');
    }
    const a=directed(ref,pred,toleranceMm,charge),b=directed(pred,ref,toleranceMm,charge);
    return {...base,status:'measured',missedPoints:a.outside,excessPoints:b.outside,
      reference95Mm:a.p95,predicted95Mm:b.p95,hd95Mm:Math.max(a.p95,b.p95),
      surfaceDice:(r+p-a.outside-b.outside)/(r+p)};
  };
}

export function compareLesionBoundaries(reference,prediction,toleranceMm){
  return createBoundaryComparison()(reference,prediction,toleranceMm);
}
