import { reviewSessions, SESSION_LIMITS } from './session-review.mjs';

self.onmessage=async({data})=>{
  try {
    const {manifest,files}=data;
    if(!(manifest instanceof Blob)||!manifest.size||manifest.size>SESSION_LIMITS.manifestBytes)
      throw Error('Choose a nonempty manifest up to 128 KiB.');
    const bytes=new Uint8Array(await manifest.arrayBuffer());
    const result=await reviewSessions(bytes,files,{onProgress:(done,total)=>self.postMessage({done,total})});
    self.postMessage({result});
  } catch(error) {
    self.postMessage({error:error?.constructor===Error?error.message:'Unable to read the selected study. Review the source files privately.'});
  }
};
