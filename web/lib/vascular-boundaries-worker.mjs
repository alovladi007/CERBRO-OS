import {VASCULAR_MAX_BYTES} from './vascular-review.mjs';
import {readLesionMask} from './lesion-masks.mjs';
import {checkBoundaryTolerance,compareLesionBoundaries} from './lesion-boundaries.mjs';
import {reviewBoundaryStudy} from './vascular-boundaries.mjs';

self.onmessage=async({data})=>{
  try{
    const {mode,manifest,files,toleranceMm}=data;
    checkBoundaryTolerance(toleranceMm);
    if(mode==='single'){
      if(!Array.isArray(files)||files.length!==2)throw Error('Choose one reference and one predicted mask.');
      const reference=await readLesionMask(files[0]);
      const prediction=await readLesionMask(files[1]);
      self.postMessage({pair:compareLesionBoundaries(reference,prediction,toleranceMm)});
      return;
    }
    if(mode!=='batch'&&mode!=='holdout')throw Error('Select a boundary review mode.');
    if(!(manifest instanceof Blob)||!manifest.size||manifest.size>VASCULAR_MAX_BYTES)
      throw Error('Choose a JSON manifest up to 2 MiB.');
    const bytes=new Uint8Array(await manifest.arrayBuffer());
    const result=await reviewBoundaryStudy(bytes,files,{toleranceMm,requireHoldout:mode==='holdout',
      onProgress:(done,total)=>self.postMessage({done,total})});
    self.postMessage({result});
  }catch(error){
    self.postMessage({error:error?.constructor===Error?error.message:'Unable to review the selected local masks.'});
  }
};
