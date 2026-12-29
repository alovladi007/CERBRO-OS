import {reviewVascular,VASCULAR_MAX_BYTES} from './vascular-review.mjs';

self.onmessage=async({data})=>{
  try{
    const {manifest,files}=data;
    if(!(manifest instanceof Blob)||!manifest.size||manifest.size>VASCULAR_MAX_BYTES)
      throw Error('Choose a JSON manifest up to 2 MiB.');
    const bytes=new Uint8Array(await manifest.arrayBuffer());
    const result=await reviewVascular(bytes,files,{onProgress:(done,total)=>self.postMessage({done,total})});
    self.postMessage({result});
  }catch(error){
    self.postMessage({error:error?.constructor===Error?error.message:'Unable to read the selected local study.'});
  }
};
