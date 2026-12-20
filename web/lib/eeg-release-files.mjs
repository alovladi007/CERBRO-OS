// Filter names only on the main thread. The worker still verifies the complete
// pinned index and each reconstructed EDF before it uses any samples.
const INDEX='SHA256SUMS.txt';
const LIMIT=5_000_000;

export function releaseNames(kind){
  if(!['imagery','baseline'].includes(kind))throw Error('Unknown EEG study.');
  const runs=kind==='imagery'?[4,8,12]:[1,2];
  return Array.from({length:109},(_,i)=>runs.map(run=>
    'S'+String(i+1).padStart(3,'0')+'R'+String(run).padStart(2,'0')+'.edf')).flat();
}

export function chooseRelease(files,kind,{folder=false}={}){
  const names=releaseNames(kind), allow=new Set([INDEX,...names]);
  if(kind==='imagery')for(const name of names)allow.add(name+'.z');
  const found=new Map();
  for(const file of files){
    if(!allow.has(file.name)){
      if(folder)continue;
      throw Error('Select only the required release files or use the folder option.');
    }
    if(found.has(file.name))throw Error('Repeated study filename. Choose a single release folder.');
    found.set(file.name,file);
  }
  if(!found.has(INDEX))throw Error('Select SHA256SUMS.txt and the required recordings together.');
  const chosen=names.map(name=>found.get(name)??found.get(name+'.z'));
  const missing=chosen.filter(f=>!f).length;
  if(missing)throw Error('Missing '+missing+' of '+names.length+' required recordings.');
  // Prefer the original even if it will later fail checksum verification.
  return [found.get(INDEX),...chosen];
}

// Packed format used by scripts/packed_imagery.py. Delta coding of the
// complete EDF byte stream as little-endian uint16, then one zlib stream.
export async function unpackImagery(file){
  if(!Number.isSafeInteger(file.size) || file.size<1 || file.size>LIMIT)
    throw Error('Invalid compressed recording size.');
  const reader=file.stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const bytes=new Uint8Array(LIMIT);
  let pos=0;
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      if(pos+value.byteLength>LIMIT)throw Error('Expanded recording too large.');
      bytes.set(value,pos);
      pos+=value.byteLength;
    }
  }catch(error){
    try{await reader.cancel();}catch{}
    throw error;
  }finally{reader.releaseLock();}
  if(!pos || pos%2)throw Error('Invalid delta encoding.');
  const words=new DataView(bytes.buffer,0,pos);
  let sample=0;
  for(let i=0;i<pos;i+=2){
    sample=(sample+words.getUint16(i,true))&65535;
    words.setUint16(i,sample,true);
  }
  return bytes.buffer.slice(0,pos);
}

// Adapt compressed files to openRelease. Only the restored digest is accepted.
// No restored files or paths are persisted or posted to the UI.
export function imageryInputs(files) {
  return chooseRelease(files,'imagery').map(file=>file.name.endsWith('.edf.z')?
    {name:file.name.slice(0,-2),size:file.size,arrayBuffer:()=>unpackImagery(file)}:file);
}
