// Private, per-PSG child of the Sleep Telemetry routing check. No sample,
// label, path or per-epoch statistic can leave through a success or error.
// The parent authenticates the release index, both clocks and the hypnogram.
import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs';
import {isAbsolute,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const maxInput=8192;
const maxFile=60000000;
const leads=['EEG Fpz-Cz','EEG Pz-Oz','EOG horizontal'];
const lags=[1,10,50];
function check(ok){if(!ok)throw Error('Verification failed');}

function request(bytes){
  check(bytes.length>0 && bytes.length<=maxInput);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  // Exactly two string fields. Enforce the field count even for duplicate
  // JSON keys, which would otherwise be silently overwritten by JSON.parse.
  const obj=JSON.parse(text);
  check(obj && typeof obj==='object' && !Array.isArray(obj) && Object.keys(obj).length===2 &&
    Object.hasOwn(obj,'path') && Object.hasOwn(obj,'sha256') &&
    typeof obj.path==='string' && typeof obj.sha256==='string' &&
    text.replace(/"(?:[^"\\]|\\.)*"/g,'').replace(/\s/g,'')==='{:,:}');
  check(/^[a-f0-9]{64}$/.test(obj.sha256) && isAbsolute(obj.path) && resolve(obj.path)===obj.path &&
    Buffer.byteLength(obj.path)<=4096 && !/[\0-\x1f\x7f]/.test(obj.path));
  return obj;
}

function stamp(s){
  check(s.isFile() && s.nlink===1n && s.uid===BigInt(process.geteuid()) &&
    s.size>=256n && s.size<=BigInt(maxFile));
  return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs,s.mode].join('/');
}

function intact(path,fd,original){
  check(realpathSync.native(path)===path &&
    stamp(fstatSync(fd,{bigint:true}))===original && stamp(lstatSync(path,{bigint:true}))===original);
}

function read(fd,bytes,at){
  for(let i=0;i<bytes.length;){
    const n=readSync(fd,bytes,i,bytes.length-i,at+i);
    check(n>0);
    i+=n;
  }
  return bytes;
}

function hashRange(fd,hash,scratch,start,end){
  for(let at=start;at<end;at+=scratch.length){
    hash.update(read(fd,scratch.subarray(0,Math.min(end-at,scratch.length)),at));
  }
}

function field(bytes,at,n=8){
  const b=bytes.subarray(at,at+n);
  check(b.length===n && b.every(x=>32<=x && x<=126));
  return b.toString('ascii').trim();
}

function number(text,integer=false){
  check((integer?/^[+-]?\d+$/:/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/).test(text));
  const value=Number(text);
  check(Number.isFinite(value) && (!integer || Number.isSafeInteger(value)));
  return value;
}

function layout(fd,size,hash){
  const fixed=read(fd,Buffer.alloc(256),0);
  hash.update(fixed);
  // Never decode subject, recording, date or time fields.
  check(field(fixed,0)==='0');
  const n=number(field(fixed,252,4),true),start=number(field(fixed,184),true);
  const records=number(field(fixed,236),true);
  check(n>=4 && n<=16 && start===256*(n+1) && start<size && records>=3 && records<=8640 &&
    number(field(fixed,244))===10);
  const signals=read(fd,Buffer.alloc(n*256),256);
  hash.update(signals);
  let stride=0,mixed=false;
  for(let i=0;i<n;i++){
    const col=(offset,width=8)=>field(signals,n*offset+i*width,width);
    const samples=number(col(216),true);
    check(samples>0);
    stride+=samples*2;
    if(samples!==1000)mixed=true;
    if(i>=leads.length)continue;
    check(col(0,16)===leads[i] && samples===1000 && col(96)==='uV');
    const a=number(col(104)),b=number(col(112));
    const lo=number(col(120),true),hi=number(col(128),true);
    const scale=(b-a)/(hi-lo);
    check(lo>=-32768 && lo<hi && hi<=32767 && a<b && Number.isFinite(scale) && scale>0);
  }
  check(mixed && start+records*stride===size);
  return {start,stride,records};
}

// The largest possible sum is 2999 * 65535^2, strictly below 2^44.
// Integer-valued Number addition and multiplication are exact throughout.
// Zero sums stay in the proof. The parent applies exclusions afterwards.
function append(hash,channels,bytes){
  let offset=0;
  for(const x of channels){
    for(const lag of lags){
      let sum=0;
      for(let i=lag;i<x.length;i++){
        const d=x[i]-x[i-lag];
        sum+=d*d;
      }
      check(Number.isSafeInteger(sum) && sum>=0);
      bytes.writeBigUInt64LE(BigInt(sum),offset);
      offset+=8;
    }
  }
  hash.update(bytes);
}

function compute(fd,size,expected,scratch){
  const raw=createHash('sha256'),proof=createHash('sha256');
  const {start,stride,records}=layout(fd,size,raw);
  const record=Buffer.alloc(4000),packed=Buffer.alloc(48);
  const channels=[new Int16Array(3000),new Int16Array(3000)];
  const epochs=Math.floor(records/3);
  for(let r=0;r<records;r++){
    const at=start+r*stride;
    raw.update(read(fd,record,at));
    // Digest the rest of each record without decoding any auxiliary signal.
    hashRange(fd,raw,scratch,at+record.length,at+stride);
    if(r>=3*epochs)continue; // Tail still participates in the whole-file digest.
    const base=r%3*1000;
    for(let i=0;i<1000;i++){
      channels[0][base+i]=record.readInt16LE(i*2);
      channels[1][base+i]=record.readInt16LE(2000+i*2);
    }
    if(r%3===2)append(proof,channels,packed);
  }
  check(raw.digest('hex')===expected);
  return {epochs,tailSeconds:10*(records%3),sumsSha256:proof.digest('hex')};
}

function verify(bytes){
  const {path,sha256}=request(bytes);
  check(realpathSync.native(path)===path && constants.O_NOFOLLOW && constants.O_NONBLOCK);
  const file=lstatSync(path,{bigint:true}),original=stamp(file),size=Number(file.size);
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    intact(path,fd,original);
    const first=createHash('sha256'),scratch=Buffer.alloc(256*1024);
    hashRange(fd,first,scratch,0,size);
    check(first.digest('hex')===sha256);
    intact(path,fd,original);
    const proof=compute(fd,size,sha256,scratch);
    intact(path,fd,original);
    return proof;
  }finally{closeSync(fd);}
}

// Keep pipe parsing and the failure path testable with generated streams.
// Never serialize a caught exception, even if an OS error includes the path.
export async function auditSleepRouting(input,write){
  try{
    let length=0;
    const bytes=Buffer.alloc(maxInput);
    for await(const part of input){
      check(length+part.length<=maxInput);
      length+=part.copy(bytes,length);
    }
    write(JSON.stringify(verify(bytes.subarray(0,length))));
    return 0;
  }catch{return 2;}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{
    check(process.argv.length===2);
    for(const id of [0,1]){
      const s=fstatSync(id);
      check(s.isFIFO() || s.isSocket());
    }
    process.exitCode=await auditSleepRouting(process.stdin,value=>process.stdout.write(value));
  }catch{process.exitCode=2;}
}
