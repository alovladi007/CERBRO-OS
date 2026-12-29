// Headless local replay. No outbound connection, project history or site publication.
import {openAsBlob} from 'node:fs';
import {lstat,readFile,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {protocolFingerprint,reviewVascular,VASCULAR_MAX_BYTES} from '../web/lib/vascular-review.mjs';

const requireInput=ok=>{if(!ok)throw Error('Use a private local directory and regular, single-link input files.');};
async function localFile(path,max){
  const st=await lstat(path);
  requireInput(st.isFile()&&st.nlink===1&&st.size>0&&st.size<=max);
}
async function run(mode,path){
  if(!path||!['protocol','review'].includes(mode))throw Error('Use protocol FILE.json or review PRIVATE_DIRECTORY.');
  if(mode==='protocol'){
    await localFile(path,8192);
    let data;
    try{data=JSON.parse(await readFile(path,'utf8'));}
    catch{throw Error('Expected a JSON protocol object.');}
    return protocolFingerprint(data);
  }
  const root=resolve(path);
  const status=await lstat(root);
  requireInput(status.isDirectory()&&!(status.mode&0o077));
  const manifest=join(root,'manifest.json');
  await localFile(manifest,VASCULAR_MAX_BYTES);
  const maskNames=(await readdir(root)).filter(name=>/\.nii(?:\.gz)?$/i.test(name));
  requireInput(maskNames.length<=512);
  const files=[];
  for(const name of maskNames){
    const file=join(root,name);
    await localFile(file,64*1024*1024);
    const blob=await openAsBlob(file);
    Object.defineProperty(blob,'name',{value:name});
    files.push(blob);
  }
  const result=await reviewVascular(await readFile(manifest),files);
  return JSON.stringify(result,null,2);
}
try{
  console.log(await run(...process.argv.slice(2)));
}catch(err){
  console.error(err?.constructor===Error&&!err.code?err.message:'Local review refused. Check the private inputs.');
  process.exitCode=1;
}
