// Generated technical test input only. No clinical or study measurements.
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {maskFixture} from './lesion-masks-fixture.mjs';

export const encode=input=>new TextEncoder().encode(JSON.stringify(input));
export const fingerprint=bytes=>createHash('sha256').update(bytes).digest('hex');

export function vascularFixture(){
  const protocol={endpoint:'E001',modelSha256:'1'.repeat(64),freezeHour:500,predictByHours:24,
    targetHours:720,toleranceHours:48,threshold:.5};
  const files=[];
  function image(name,bytes){
    files.push(new File([bytes],name));
    return {name,sha256:fingerprint(bytes)};
  }
  const heldOut=Array.from({length:10},(_,i)=>{
    const onsetHour=1000+10*i;
    const reference=image('ref_'+i+'.nii',maskFixture({x:i}));
    const predicted=image('pred_'+i+'.nii',maskFixture(i<5?{x:i}:{x:i,values:[1,0,1,0,0,0,0,0]}));
    return {person:'holdout_'+i,site:i<5?'S001':'S002',scanner:i%2?'M002':'M001',
      onsetHour,scanHour:onsetHour+4,predictionHour:onsetHour+8,assessmentHour:onsetHour+720,
      probability:i<5?.1:.9,prediction:Number(i>=5),outcome:Number([3,5,6,7,9].includes(i)),reference,predicted};
  });
  const input={schema:'cerbro-vascular-input-v1',protocolSha256:fingerprint(encode(protocol)),
    sourceSha256:'2'.repeat(64),protocol,development:[{person:'development_1',lastOutcomeHour:490}],heldOut};
  return {input,files};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.argv[2])throw Error('Choose a directory for the generated regression fixture.');
  const root=resolve(process.argv[2]);
  const {input,files}=vascularFixture();
  await mkdir(root,{mode:0o700,recursive:true});
  const save=(name,bytes)=>writeFile(join(root,name),bytes,{flag:'wx',mode:0o600});
  await save('manifest.json',encode(input));
  for(const file of files)await save(file.name,new Uint8Array(await file.arrayBuffer()));
}
