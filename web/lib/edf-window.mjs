// Local random access for recording-replay.mjs. Never decode the EDF subject, date or event text.
const handles=new WeakMap();
const KiB=1024,MiB=1024*KiB;
const scope='edf-window-v1';
const encoder=new TextEncoder();
const valid=(test,message)=>{if(!test) throw Error(message);};
const timingError='Invalid or unsupported EDF+ event timing.';
const clockError='Invalid or discontinuous EDF+ record clock.';
const readError='Could not read an exact local EDF range.';
const rangeError='This window needs too many scattered reads. Shorten the range or choose closer channels.';
const freeze=Object.freeze;

async function digest(input) {
  const bytes=typeof input==='string'?encoder.encode(input):input;
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}

async function range(file,start,end) {
  valid(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start>=0 && end>start &&
    end<=file.size && end-start<=512*KiB,readError);
  try {
    const chunk=file.slice(start,end);
    valid(chunk.size===end-start,readError);
    const data=await chunk.arrayBuffer();
    valid(data instanceof ArrayBuffer && data.byteLength===end-start,readError);
    return new Uint8Array(data);
  } catch {
    // Browser errors and custom file adapters may include private filenames.
    throw Error(readError);
  }
}

function field(data,offset,width,unit=false) {
  const bytes=data.subarray(offset,offset+width);
  valid(bytes.length===width && bytes.every(b=>(b>=32 && b<=126) || (unit && b===181)),
    'Invalid EDF signal field.');
  return String.fromCharCode(...bytes).trim();
}

function integer(s) {
  valid(/^[+-]?\d+$/.test(s) && Number.isSafeInteger(+s),'Invalid EDF integer field.');
  return +s;
}

function physical(s) {
  valid(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) && Number.isFinite(+s),
    'Invalid EDF physical calibration.');
  return +s;
}

// Exact decimal time comparisons prevent rounding an event onto the wrong side of a frame boundary.
function nanoseconds(text,sign,message) {
  valid(text.length<=24 && (sign?/^[+-](?:\d+(?:\.\d{0,9})?|\.\d{1,9})$/:
    /^(?:\d+(?:\.\d{0,9})?|\.\d{1,9})$/).test(text),message);
  const [whole,part='']=text.replace(/^[+-]/,'').split('.');
  const n=BigInt((whole||'0')+part.padEnd(9,'0'));
  valid(n<=9007199254740991n*1000000n,message);
  return text.startsWith('-')?-n:n;
}

async function layout(file) {
  const size=file?.size;
  valid(Number.isSafeInteger(size) && size>=512 && typeof file.slice==='function',
    'Choose a local 16-bit EDF recording.');
  // Skip all patient, recording, date/time, transducer, filter and vendor-reserved signal fields.
  valid(field(await range(file,0,8),0,8)==='0','Expected a 16-bit EDF recording.');
  const fixed=await range(file,184,256);
  const mode=field(fixed,8,44);
  valid(!mode.startsWith('EDF+D'),'Discontinuous EDF+ requires segmented replay.');
  valid(mode==='' || mode==='EDF+C','Unsupported EDF layout.');
  const plus=mode==='EDF+C',format=plus?'EDF+C':'EDF';
  const header=integer(field(fixed,0,8)),n=integer(field(fixed,68,4));
  valid(n>=1 && n<=256+Number(plus) && header===256*(n+1) && header<size,'Invalid EDF signal header.');
  const declared=integer(field(fixed,52,8));
  const recordNs=nanoseconds(field(fixed,60,8),false,'Invalid EDF record duration.');
  valid(recordNs>0n,'EDF record duration must be positive.');
  const recordSeconds=Number(recordNs)/1e9;
  const labels=await range(file,256,256+16*n);
  const calibration=await range(file,256+96*n,256+136*n);
  const samples=await range(file,256+216*n,256+224*n);
  const signals=new Map(),columns=[];
  let stride=0,annotation=null;
  for(let i=0;i<n;i++) {
    const name=field(labels,16*i,16),per=integer(field(samples,8*i,8));
    valid(per>0 && stride+per*2<=8*MiB,'Invalid EDF sample count or record over 8 MiB.');
    const offset=stride;
    stride+=2*per;
    if(name==='EDF Annotations') {
      valid(plus && !annotation && per*2<=64*KiB,'Expected one continuous EDF+ annotation channel up to 64 KiB.');
      annotation={offset,bytes:per*2};
      columns.push([name,per]);
      continue;
    }
    valid(name && !signals.has(name),'EDF channels require unique, nonempty labels.');
    const unit=field(calibration,8*i,8,true);
    const val=k=>field(calibration,8*(n*k+i),8);
    const low=physical(val(1)),high=physical(val(2)),lo=integer(val(3)),hi=integer(val(4));
    const scale=(high-low)/(hi-lo);
    valid(lo>=-32768 && hi<=32767 && lo<hi && Number.isFinite(scale) && scale!==0,
      'Invalid EDF channel calibration.');
    signals.set(name,{name,unit,per,offset,lo,hi,low,scale});
    columns.push([name,unit,per,low,high,lo,hi]);
  }
  valid(signals.size>0 && (!plus || annotation),'Missing EDF data or continuous record clock.');
  const records=(size-header)/stride;
  valid(Number.isSafeInteger(records) && records>=1 && records<=99999999 &&
    (declared===-1 || declared===records),'EDF record count and payload length disagree.');
  const channels=freeze(Array.from(signals.values(),s=>freeze({
    name:s.name,unit:s.unit,hz:s.per/recordSeconds,samples:s.per*records,samplesPerRecord:s.per
  })));
  const durationSeconds=records*recordSeconds;
  valid(Number.isSafeInteger(size) && size===file.size && durationSeconds*1000<=Number.MAX_SAFE_INTEGER,
    'Unsupported EDF duration or changing file size.');
  const layoutSha256=await digest(JSON.stringify(['edf-layout-v1',format,records,recordNs.toString(),columns]));
  const handle=freeze({format,channels,durationSeconds,records,recordSeconds,layoutSha256});
  return {handle,file,size,header,stride,signals,annotation,recordNs};
}

export async function inspectEdf(file) {
  const state=await layout(file);
  handles.set(state.handle,state);
  return state.handle;
}

function timingToken(bytes,from,to,sign,message) {
  valid(to>from && to-from<=24,message);
  return nanoseconds(String.fromCharCode(...bytes.subarray(from,to)),sign,message);
}

// Read the mandatory timekeeping TAL then a sequence of terminated event TALs.
// One event per timing list, irrespective of the number of text fields. Never return the text.
function annotationBlock(bytes,record,clock) {
  const sep=bytes.indexOf(20);
  valid(sep>0 && bytes[sep+1]===20 && bytes[sep+2]===0,clockError);
  const stamp=timingToken(bytes,0,sep,true,clockError);
  if(record===0) {
    valid(stamp>=0n && stamp<1000000000n,clockError);
    clock.origin=stamp;
  }
  valid(clock.origin!==null && stamp===clock.origin+BigInt(record)*clock.recordNs,clockError);
  clock.checked++;
  for(let pos=sep+3;pos<bytes.length;) {
    if(bytes[pos]===0) {
      valid(bytes.subarray(pos).every(b=>b===0),timingError);
      break;
    }
    valid(++clock.lists<=10000,'Too many EDF+ events. Choose a shorter window.');
    const end=bytes.indexOf(0,pos),first=bytes.indexOf(20,pos);
    valid(end>pos && first>pos && first<end-1 && bytes[end-1]===20,timingError);
    const durationAt=bytes.subarray(pos,first).indexOf(21);
    const signedEnd=durationAt<0?first:pos+durationAt;
    const at=timingToken(bytes,pos,signedEnd,true,timingError)-clock.origin;
    const duration=durationAt<0?null:timingToken(bytes,signedEnd+1,first,false,timingError);
    let previous=first;
    for(let i=first+1;i<end;i++) {
      if(bytes[i]===20) {
        valid(i>previous+1,timingError);
        previous=i;
      } else valid(bytes[i]>=32 && bytes[i]!==127,timingError);
    }
    const position=at*clock.per;
    if(position>=clock.left && position<clock.right)
      clock.events.push({onsetMs:Number(at)/1e6,durationMs:duration===null?null:Number(duration)/1e6});
    pos=end+1;
  }
}

function* segments(state,columns,window) {
  const {header,stride,annotation}=state;
  const {firstRecord:first,lastRecord:last,per,start,count}=window;
  const timing=record=>{
    const at=header+record*stride+annotation.offset;
    return {at,end:at+annotation.bytes,record};
  };
  if(annotation && first>0) {
    yield timing(0);
    if(first>1) yield timing(first-1);
  }
  const order=columns.map((c,index)=>({offset:c.offset,index}));
  if(annotation) order.push({offset:annotation.offset,index:-1});
  order.sort((a,b)=>a.offset-b.offset);
  for(let record=first;record<=last;record++) {
    const frame=record*per,from=Math.max(0,start-frame),to=Math.min(per,start+count-frame);
    for(const {offset,index} of order) {
      if(index<0) yield timing(record);
      else {
        const at=header+record*stride+offset+2*from;
        yield {at,end:at+2*(to-from),index,out:frame+from-start};
      }
    }
  }
}

async function collect(state,columns,window,clock) {
  // Coalesce nearby spans without allocating full records or holding the range plan for a long window.
  const codes=new Uint8Array(2*columns.length*window.count);
  let first=0,end=0,reads=0,total=0,filled=0;
  const batch=[];
  async function flush() {
    total+=end-first;
    valid(++reads<=4096 && total<=32*MiB,rangeError);
    const bytes=await range(state.file,first,end);
    for(const part of batch) {
      const offset=part.at-first;
      if(part.record!==undefined) annotationBlock(bytes.subarray(offset,part.end-first),part.record,clock);
      else {
        let dest=2*(part.out*columns.length+part.index);
        for(let j=offset;j<part.end-first;j+=2) {
          codes[dest]=bytes[j];
          codes[dest+1]=bytes[j+1];
          dest+=2*columns.length;
          filled+=2;
        }
      }
    }
    batch.length=0;
  }
  for(const part of segments(state,columns,window)) {
    if(batch.length && (part.at-end>128 || part.end-first>512*KiB || batch.length>=1024)) await flush();
    if(!batch.length) first=part.at;
    end=part.end;
    batch.push(part);
  }
  if(batch.length) await flush();
  valid(filled===codes.length && state.file.size===state.size,readError);
  return codes;
}

export async function readEdfWindow(handle,{channels,start=0,count}={}) {
  const state=handles.get(handle);
  valid(state,'Inspect this local EDF recording before selecting a window.');
  valid(Array.isArray(channels) && channels.length>=1 && channels.length<=64,'Choose 1–64 signal channels.');
  const names=Array.from(channels),columns=names.map(name=>state.signals.get(name));
  valid(new Set(names).size===names.length && columns.every(Boolean),'Select unique, available EDF labels.');
  const {per,unit}=columns[0],hz=per/handle.recordSeconds;
  valid(unit && columns.every(c=>c.per===per && c.unit===unit),'Choose one native sample rate and a shared nonempty unit.');
  valid(Number.isSafeInteger(start) && start>=0 && Number.isInteger(count) && count>=2 && count<=100000 &&
    count*columns.length<=240000 && start<=handle.records*per-count,
    'Choose 2–100,000 frames within the recording, with at most 240,000 channel values.');
  const firstRecord=Math.floor(start/per),lastRecord=Math.floor((start+count-1)/per);
  const required=state.annotation?lastRecord-firstRecord+1+Math.min(2,firstRecord):0;
  valid(!state.annotation || required*state.annotation.bytes<=8*MiB,'Timing data exceeds 8 MiB. Choose a shorter window.');
  valid((await layout(state.file)).handle.layoutSha256===handle.layoutSha256,'EDF signal layout changed. Inspect it again.');
  const {recordNs}=state;
  const clock={recordNs,origin:null,per:BigInt(per),checked:0,lists:0,events:[],
    left:BigInt(start)*recordNs,right:BigInt(start+count)*recordNs};
  const codes=await collect(state,columns,{start,count,per,firstRecord,lastRecord},clock);
  valid(clock.checked===required,clockError);
  const events=clock.events.sort((a,b)=>a.onsetMs-b.onsetMs);
  const windowSha256=await digest(JSON.stringify([scope,handle.layoutSha256,names,start,count,
    clock.origin?.toString()??null,clock.checked,events,await digest(codes)]));
  const data=new DataView(codes.buffer),rows=new Array(count);
  for(let j=0;j<count;j++) {
    const row=new Array(columns.length+1);
    row[0]=1000*(start+j)/hz;
    valid(Number.isFinite(row[0]) && (!j || row[0]>rows[j-1][0]),'The selected sample clock cannot be represented.');
    for(let i=0;i<columns.length;i++) {
      const s=columns[i],digital=data.getInt16(2*(j*columns.length+i),true);
      row[i+1]=s.low+(digital-s.lo)*s.scale;
      valid(Number.isFinite(row[i+1]),'Nonfinite EDF measurement.');
    }
    rows[j]=row;
  }
  const weights=names.map((_,i)=>Number(i===0));
  return {channels:names,unit,rows,tolerance:0,
    baseline:{version:'reference',delaySamples:0,weights},
    candidate:{version:'candidate',delaySamples:0,weights:[...weights]},
    format:handle.format,hz,start,count,firstRecord,lastRecord,clockRecords:clock.checked,events,
    integrityScope:scope,layoutSha256:handle.layoutSha256,windowSha256};
}
