// Generated signals only. Exercise the same request and result boundary as
// the private child without launching another runtime or requiring a cache.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {linkSync,mkdtempSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {auditSleepRouting} from '../scripts/sleep-routing-audit.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const count=5,header=256*(count+1);
function set(bytes,offset,text,width=8){
  bytes.write(String(text).padEnd(width),offset,width,'ascii');
}
const field=(offset,lead=0)=>256+count*offset+8*lead;

function generate(records=8,aux=10){
  const widths=[1000,1000,1000,aux,aux];
  const stride=2*widths.reduce((a,b)=>a+b);
  const file=Buffer.alloc(header+records*stride);
  file.fill(32,0,header);
  for(const [at,x] of [[0,0],[184,header],[236,records],[244,'10.0'],[252,count]])set(file,at,x,at===252?4:8);
  for(const [i,name] of ['EEG Fpz-Cz','EEG Pz-Oz','EOG horizontal'].entries()){
    set(file,256+16*i,name,16);
    for(const [offset,x] of [[96,'uV'],[104,-100],[112,100],[120,-32768],[128,32767]]){
      set(file,field(offset,i),x);
    }
  }
  widths.forEach((value,i)=>set(file,field(216,i),value));
  // The first epoch has maximal lag-1 differences in one channel and
  // a ramp in the other. The next epoch includes a perfectly flat lead.
  const samples=Array.from({length:2},(_,c)=>Int16Array.from({length:records*1000},(_,j)=>{
    if(j<3000)return c?j-1700:j%2===0?-32768:32767;
    if(c===1 && j<6000)return -33;
    return (j*157+c*149+j%17*101)%65536-32768;
  }));
  const view=new DataView(file.buffer,file.byteOffset,file.byteLength);
  for(let j=0;j<records*1000;j++){
    const at=header+Math.floor(j/1000)*stride+2*(j%1000);
    view.setInt16(at,samples[0][j],true);
    view.setInt16(at+2000,samples[1][j],true);
    view.setInt16(at+4000,j%250,true);
  }
  return {file,samples,stride};
}

// Independent BigInt reference on the original generated time series.
// Explicit byte packing avoids using the verifier's Buffer writer.
function reference(samples){
  const sums=[];
  for(let start=0;start+3000<=samples[0].length;start+=3000){
    for(const a of samples){
      for(const k of [1,10,50]){
        let total=0n;
        for(let j=start;j<start+3000-k;j++){
          const diff=BigInt(a[j])-BigInt(a[j+k]);
          total+=diff**2n;
        }
        sums.push(total);
      }
    }
  }
  const bytes=new Uint8Array(sums.length*8);
  const view=new DataView(bytes.buffer);
  sums.forEach((x,i)=>view.setBigUint64(8*i,x,true));
  return {sums,bytes};
}

function fixture(t){
  const base=realpathSync(mkdtempSync(join(tmpdir(),'generated-routing-')));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const path=join(base,'local file, "test"');
  return (data,sha256=hash(data))=>{
    writeFileSync(path,data,{mode:0o600});
    return {path,sha256};
  };
}

async function invoke(request,expected){
  const b=Buffer.from(typeof request==='string'?request:JSON.stringify(request));
  const writes=[];
  const exit=await auditSleepRouting([b.subarray(0,7),b.subarray(7)],text=>writes.push(text));
  if(!expected){
    assert.equal(exit,2);
    assert.deepEqual(writes,[]);
    return;
  }
  assert.equal(exit,0);
  assert.equal(writes.length,1);
  assert.deepEqual(JSON.parse(writes[0]),expected);
}

test('mixed-rate records retain within-epoch cross-record differences and exact 64-bit sums',async t=>{
  const save=fixture(t);
  for(const records of [3,7,8,48]){
    const {file,samples}=generate(records);
    const {sums,bytes}=reference(samples);
    assert.deepEqual(sums.slice(0,6),[2999n*65535n**2n,0n,0n,2999n,2990n*100n,2950n*2500n]);
    if(records>=6)assert.deepEqual(sums.slice(9,12),[0n,0n,0n]);
    await invoke(save(file),{epochs:Math.floor(records/3),tailSeconds:records%3*10,sumsSha256:hash(bytes)});
  }
});

test('auxiliary and partial records enter the file digest but never enter EEG features',async t=>{
  const save=fixture(t);
  const {file,samples,stride}=generate(5);
  const proof={epochs:1,tailSeconds:20,sumsSha256:hash(reference(samples).bytes)};
  const before=save(file);
  await invoke(before,proof);
  file[header+4000]^=1;
  await invoke(save(file,before.sha256));
  await invoke(save(file),proof);
  const digest=hash(file);
  file[header+3*stride]^=1;
  await invoke(save(file,digest));
  await invoke(save(file),proof);
  set(file,field(104,1),-250);
  set(file,field(112,1),310);
  await invoke(save(file),proof);
});

test('matching whole-file digests cannot excuse bad layout, units, labels or calibration',async t=>{
  const save=fixture(t),{file}=generate();
  for(const [at,value] of [[0,1],[184,header+1],[236,-1],[236,9],[244,'10.0x'],[244,30],[252,3],
    [256,'EEG Pz-O'],[272,'Other'],[field(96,1),'mV'],[field(104),'NaN'],[field(112),-100],
    [field(120,1),-32769],[field(128),32768],[field(128),-32768],
    [field(216),999],[field(216,3),0]]){
    const changed=Buffer.from(file);
    set(changed,at,value,at===252?4:8);
    await invoke(save(changed));
  }
  for(const data of [file.subarray(0,-1),Buffer.concat([file,Buffer.of(0)]),generate(3,1000).file,generate(2).file]){
    await invoke(save(data));
  }
});

test('malformed requests, alternate paths and unavailable files produce no output',async t=>{
  const {path,sha256}=fixture(t)(generate(3).file);
  for(const request of ['', ' '.repeat(8193), '{', null, [path,sha256], {path}, {path,sha256,extra:true},
    {path:'local.edf',sha256}, {path:path+'.missing',sha256}, {path,sha256:sha256.toUpperCase()},
    '{"path":"duplicate",'+JSON.stringify({path,sha256}).slice(1)]){
    await invoke(request);
  }
  symlinkSync(path,path+'.symlink');
  await invoke({path:path+'.symlink',sha256});
  linkSync(path,path+'.link');
  await invoke({path,sha256});
});
