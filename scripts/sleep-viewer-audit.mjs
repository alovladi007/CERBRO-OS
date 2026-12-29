// Private child process of verify_telemetry_viewer.py. Its stdout is a pipe, never a public report.
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {endianness} from 'node:os';
import {openNight, spectrum} from '../web/lib/sleep-epoch.mjs';

function check(ok){if(!ok)throw Error('Verification failed');}
async function input(path) {
  const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try {
    const s=await fd.stat();
    check(s.isFile() && s.nlink===1 && s.size>0 && s.size<=60000000);
    const raw=await fd.readFile();
    check(raw.byteLength===s.size);
    return {size:s.size,arrayBuffer:async()=>raw.buffer.slice(raw.byteOffset,raw.byteOffset+s.size)};
  }finally{await fd.close();}
}
async function inspect(){
  check(endianness()==='LE' && process.versions.node.split('.')[0]==='24' && !process.stdout.isTTY);
  const list=JSON.parse(await new Promise((resolve,reject)=>{
    let text='';
    process.stdin.setEncoding('utf8').on('data',chunk=>{
      text+=chunk;
      if(text.length>8192)reject(Error('Invalid input'));
    }).on('end',()=>resolve(text)).on('error',reject);
  }));
  check(Array.isArray(list) && list.length===2 && list.every(x=>typeof x==='string'));
  const night=await openNight([await input(list[0]),await input(list[1])]);
  check(night.group==='Telemetry' && night.recordSeconds===10);
  const sampleHash=createHash('sha256'),metaHash=createHash('sha256');
  const labels={'?':-1,M:-2,W:0,'1':1,'2':2,'3':3,'4':3,R:4};
  const totals={retained:0,unknown:0,movement:0,amplitude:0};
  const kept=[],support=[0,0,0,0,0];
  const meta=Buffer.alloc(26);
  for(let i=0;i<night.labels.length;i++){
    const {label,reason,retained,leads}=night.epoch(i);
    check(Object.hasOwn(labels,label) && Object.hasOwn(totals,reason) && retained===(reason==='retained'));
    totals[reason]++;
    if(retained){kept.push(i);support[labels[label]]++;}
    meta.writeInt8(labels[label],0);
    meta.writeUInt8(Number(retained),1);
    for(const [k,lead] of leads.entries()){
      meta.writeDoubleLE(lead.span,2+8*k);
      sampleHash.update(lead.data);
    }
    metaHash.update(meta);
  }
  check(kept.length>=3);
  const features=[kept[0],kept[Math.floor(kept.length/2)],kept.at(-1)].map(i=>{
    const values=night.epoch(i).leads.flatMap(lead=>{
      const bands=spectrum(lead.data);
      return [...bands.map(b=>b.log),...bands.map(b=>b.fraction)];
    });
    check(values.length===36 && values.every(Number.isFinite));
    return {i,values};
  });
  return {sample:sampleHash.digest('hex'),meta:metaHash.digest('hex'),epochs:night.labels.length,
    tail:night.trailingSeconds,totals,support,features};
}
try{process.stdout.write(JSON.stringify(await inspect()));}
catch{process.exitCode=2;}
