import { checkPolicy, verifyFile } from './pipeline.mjs';

// A successful HEAD cannot verify the bytes and a cache key alone says nothing about its value.
export async function inspectInstallation(registry, id, {read, probe, loaded=false}) {
  const model=registry.models.find(m=>m.id===id);
  if(!model) throw Error('Unknown model.');
  checkPolicy(registry,model);
  if(!model.files.some(f=>f.name.endsWith('.onnx')) ||
     new Set(model.files.map(f=>f.name)).size!==model.files.length)throw Error('Missing weights or duplicate model files.');
  const files={};
  for(const file of model.files) {
    let data;
    try {data=await read(file);}
    catch {files[file.name]='unavailable';continue;}
    if(data!==null){
      try {await verifyFile(file,data);files[file.name]='cached';}
      catch {files[file.name]='rejected';}
      continue;
    }
    try {
      const {status,bytes}=await probe(file);
      files[file.name]=status===404?'missing':status!==200?'unavailable':
        (bytes!==null&&bytes!==file.bytes?'wrong-size':'hosted');
    } catch {files[file.name]='unavailable';}
  }
  const states=Object.values(files);
  const verified=states.filter(s=>s==='cached').length;
  const cache=states.includes('rejected')?'rejected':verified===states.length?'verified':
    verified?'partial':states.includes('unavailable')?'unknown':'empty';
  return {id,revision:model.source.revision,files,cache,loaded,verified,count:states.length};
}

export function installationRecord(model,state) {
  if(state?.id!==model.id || state.revision!==model.source.revision)throw Error('Refresh model status first.');
  return {
    schema:'cerebro-model-inventory-v1',id:model.id,version:model.version,
    source:{repo:model.source.repo,revision:model.source.revision,baseModel:model.source.baseModel},
    license:model.license,task:model.task,runtime:model.runtime,
    training:model.trainingData,evaluation:model.evaluatedOn,limitations:[...model.limitations],
    cache:state.cache,loaded:state.loaded,files:model.files.map(f=>({
      name:f.name,bytes:f.bytes,expectedSha256:f.sha256,status:state.files[f.name]
    })),
    limits:'Only files marked cached passed a full local byte check at inspection. A hosted response is a hint. This record does not establish model accuracy, data rights or training-set independence.'
  };
}
