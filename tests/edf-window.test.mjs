import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectEdf,readEdfWindow} from '../web/lib/edf-window.mjs';
import {replayRecording} from '../web/lib/recording-replay.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const blob=bytes=>new Blob([bytes]);
const timings='EDF Annotations';
const ordinary=[{name:'Left',per:4},{name:'Slow',per:1,unit:'C'},
  {name:'Right',per:4,value:i=>-i},{name:'Other',per:4,unit:'mV'}];
const put=(bytes,pos,text)=>{for(const c of String(text)) bytes[pos++]=c.charCodeAt(0);};
function fixture({channels=ordinary,records=6,seconds='1',format='',declared=records,annotation}={}) {
  const n=channels.length,header=256*(1+n),stride=2*channels.reduce((sum,c)=>sum+c.per,0);
  const bytes=new Uint8Array(header+stride*records),view=new DataView(bytes.buffer);
  bytes.fill(32,0,header);
  put(bytes,0,0); put(bytes,8,'Hidden patient'); put(bytes,88,'Private recording');
  put(bytes,168,'01.02.3312.34.56'); put(bytes,184,header); put(bytes,192,format);
  put(bytes,236,declared); put(bytes,244,seconds); put(bytes,252,n);
  const field=(i,offset,width,val)=>{
    const at=256+offset*n+width*i;
    assert.ok(String(val).length<=width);
    bytes.fill(32,at,at+width);
    put(bytes,at,val);
  };
  let offset=0;
  for(const [i,c] of channels.entries()) {
    field(i,0,16,c.name);
    field(i,16,80,'Private transducer'); field(i,136,80,'Hidden filters');
    field(i,96,8,c.unit??'uV');
    field(i,104,8,c.low??-1000); field(i,112,8,c.high??1000);
    field(i,120,8,c.lo??-1000); field(i,128,8,c.hi??1000);
    field(i,216,8,c.per);
    for(let r=0;r<records;r++) {
      const base=header+r*stride+offset;
      if(c.name===timings) {
        const raw=annotation?.(r)??('+'+(r*Number(seconds)+.25)+'\x14\x14\0');
        assert.ok(raw.length<=2*c.per);
        put(bytes,base,raw);
      } else for(let j=0;j<c.per;j++) {
        const q=r*c.per+j;
        view.setInt16(base+2*j,c.value?c.value(q):q%1000,true);
      }
    }
    offset+=c.per*2;
  }
  return {bytes,header,stride,field};
}

const read=(handle,channels=['Left'],start=0,count=2)=>readEdfWindow(handle,{channels,start,count});
const open=sample=>inspectEdf(blob(sample.bytes));
const plus=(annotation,per=64)=>fixture({format:'EDF+C',channels:[ordinary[0],{name:timings,per},...ordinary.slice(1)],annotation});
const clock=r=>'+'+(r+.25)+'\x14\x14\0';

function adapter(sample) {
  const ranges=[];
  const file={size:sample.bytes.length,slice(a,b) {
    ranges.push([a,b]);
    return blob(sample.bytes.subarray(a,b));
  },arrayBuffer(){throw Error('Must not read the whole file');}};
  return {file,ranges};
}

test('mixed native rates allow a common selection in any order with absolute elapsed times',async()=>{
  const sample=fixture({seconds:'.5',declared:-1});
  const h=await open(sample);
  assert.deepEqual(h.channels[0],{name:'Left',unit:'uV',hz:8,samples:24,samplesPerRecord:4});
  assert.deepEqual(h.channels[1],{name:'Slow',unit:'C',hz:2,samples:6,samplesPerRecord:1});
  assert.deepEqual([h.format,h.durationSeconds,h.recordSeconds,h.records],['EDF',3,.5,6]);
  assert.ok(Object.isFrozen(h) && Object.isFrozen(h.channels) && h.channels.every(Object.isFrozen));
  assert.throws(()=>{h.channels[0].samples=99;});
  const names=['Right','Left'],promise=read(h,names,3,5);
  names[0]='Other';
  const result=await promise;
  assert.deepEqual(result.channels,['Right','Left']);
  assert.deepEqual(result.rows,[[375,-3,3],[500,-4,4],[625,-5,5],[750,-6,6],[875,-7,7]]);
  assert.deepEqual([result.hz,result.firstRecord,result.lastRecord,result.clockRecords],[8,0,1,0]);
  assert.deepEqual(result.events,[]);
  assert.equal(replayRecording(result).passed,true);
  result.candidate.weights[1]=1;
  assert.deepEqual(result.baseline.weights,[1,0]);
  assert.deepEqual(replayRecording(result).intervals,[{startIndex:0,endIndex:4,startMs:375,endMs:875}]);
  assert.deepEqual((await read(h,['Slow'],3,3)).rows,[[1500,3],[2000,4],[2500,5]]);
  const defaultStart=await readEdfWindow(h,{channels:['Left'],count:2});
  assert.deepEqual(defaultStart.rows,[[0,0],[125,1]]);
});

test('unaligned 100 Hz frames and affine calibration over four 10-second records',async()=>{
  const channels=['EEG Fpz-Cz','EEG Pz-Oz','EOG horizontal'].map((name,k)=>
    ({name,per:1000,lo:-32768,hi:32767,low:-517.25,high:319.75,value:i=>i*3-k*11}));
  channels.splice(1,0,{name:'Status',per:10,unit:''});
  channels.push({name:'Temp',per:10,unit:'C'});
  const h=await open(fixture({channels,records:4,seconds:'10'}));
  const names=['EEG Fpz-Cz','EEG Pz-Oz','EOG horizontal'];
  const r=await read(h,names,975,3000);
  assert.deepEqual([r.firstRecord,r.lastRecord,r.hz,r.unit],[0,3,100,'uV']);
  for(let j=0;j<3000;j++) {
    assert.equal(r.rows[j][0],10*(j+975));
    for(let k=0;k<3;k++) assert.equal(r.rows[j][k+1],-517.25+((975+j)*3-k*11+32768)*(837/65535));
  }
  await assert.rejects(read(h,['Status']),/unit/);
  const reversed=await open(fixture({channels:[{name:'A',unit:'µV',per:2,low:1,high:-1,lo:0,hi:2}]}));
  assert.deepEqual((await read(reversed,['A'])).rows,[[0,1],[500,0]]);
});

test('only locally inspected handles and bounded, unique, compatible columns can be used',async()=>{
  const h=await open(fixture());
  await assert.rejects(read({...h}),/Inspect/);
  for(const names of [[],['Missing'],['Left','Left'],new Array(2),[timings],['Left','Other'],
    ['Left','Slow'],'Left',Array(65).fill('Left')]) await assert.rejects(read(h,names));
  for(const [start,count] of [[-1,2],[0,1],[1.5,3],[2,3.1],[0,100001],[23,2],['1',4],[0,Infinity],[0,NaN]])
    await assert.rejects(read(h,['Left'],start,count),/frames/);
  const bad=fixture({channels:[{name:'A',per:8},{name:'B',per:4}]});
  await assert.rejects(read(await open(bad),['A','B']),/rate/);
});

test('EDF+C excludes text and checks the origin, predecessor and all intersected clocks',async()=>{
  const entries=[
    '', '', '+3.75\x150.2\x14Hidden patient\x14second label\x14\0',
    '+4.25\x14private\x14\0+3.74\x14earlier\x14\0',
    '+4.50\x150\x14one\x14\0+4.75\x14at end\x14\0',''
  ];
  const sample=plus(i=>clock(i)+entries[i]);
  const h=await open(sample);
  assert.equal(h.channels.length,4);
  assert.equal(h.format,'EDF+C');
  const r=await read(h,['Left'],14,4);
  assert.deepEqual(r.rows,[[3500,14],[3750,15],[4000,16],[4250,17]]);
  assert.equal(r.clockRecords,4);
  assert.deepEqual(r.events,[{onsetMs:3500,durationMs:200},{onsetMs:4000,durationMs:null},{onsetMs:4250,durationMs:0}]);
  assert.doesNotMatch(JSON.stringify([h,r]),/Hidden|private|patient|label|01\.02\.33|12\.34\.56|transducer|filter/i);
  assert.equal((await read(h)).rows[0][0],0);
  assert.equal((await read(h,['Left'],4,2)).clockRecords,2);
  for(const broken of [0,2,3,4]) {
    const corrupt=await open(plus(i=>i===broken?clock(i+1):clock(i)));
    await assert.rejects(read(corrupt,['Left'],14,4),/clock/);
  }
  // Unchecked clocks remain outside this window. Reading the faulty range must still fail.
  const far=await open(plus(i=>i===1?clock(4):clock(i)));
  assert.equal((await read(far,['Left'],14,4)).clockRecords,4);
  await assert.rejects(read(far,['Left'],4,2),/clock/);
});

test('fractional records and nanosecond boundary tests do not round in an extra event',async()=>{
  const channels=[{name:'Left',per:3},{name:timings,per:128}];
  const sample=fixture({format:'EDF+C',channels,seconds:'.1',records:3,annotation:r=>{
    const base=['+.001','+.101','+.201'][r]+'\x14\x14\0';
    return r!==1?base:base+'+.100999999\x14a\x14\0+.101\x14b\x14\0+.167666666\x14c\x14\0+.167666667\x14d\x14\0';
  }});
  const r=await read(await open(sample),['Left'],3,2);
  assert.deepEqual(r.events,[{onsetMs:100,durationMs:null},{onsetMs:166.666666,durationMs:null}]);
  assert.equal(r.hz,30);
});

test('unsupported timing, broken padding and excess events fail without showing any labels',async()=>{
  for(const tal of ['not-clock\0','+0.25\x14Private\x14\0',clock(0)+'+1\x15-1\x14Private\x14\0',
    clock(0)+'+0\x14\x14\0',clock(0)+'+0\x14Private\0',clock(0)+'\0+0\x14Private\x14\0',
    clock(0)+'0\x14Private\x14\0',clock(0)+'+0\x14bad\x15Private\x14\0',clock(0)+'+'.repeat(120)]) {
    const h=await open(plus(i=>i===0?tal:clock(i)));
    await assert.rejects(read(h),err=>/clock|timing/.test(err.message) && !/Private/.test(err.message));
  }
  const many=await open(plus(i=>clock(i)+'+0\x14X\x14\0'.repeat(10001),32000));
  await assert.rejects(read(many),/Too many/);
});

test('semantic integrity covers chosen digital values, order, layout and visible event timing only',async()=>{
  const sample=fixture();
  const h=await open(sample);
  const r=await read(h,['Right','Left'],3,3);
  const cols=ordinary.map(c=>[c.name,c.unit??'uV',c.per,-1000,1000,-1000,1000]);
  const expectedLayout=hash(JSON.stringify(['edf-layout-v1','EDF',6,'1000000000',cols]));
  const digital=Buffer.alloc(12);
  [-3,3,-4,4,-5,5].forEach((v,i)=>digital.writeInt16LE(v,i*2));
  assert.equal(h.layoutSha256,expectedLayout);
  assert.equal(r.integrityScope,'edf-window-v1');
  assert.equal(r.windowSha256,hash(JSON.stringify(['edf-window-v1',expectedLayout,['Right','Left'],3,3,
    null,0,[],hash(digital)])));
  assert.equal('sourceSHA256' in r,false);
  for(const other of [await read(h,['Left','Right'],3,3),await read(h,['Right','Left'],2,3),
    await read(h,['Right','Left'],3,4)]) assert.notEqual(other.windowSha256,r.windowSha256);
  const check=async()=> (await read(await open(sample),['Right','Left'],3,3)).windowSha256;
  sample.bytes[8]++;
  sample.bytes[sample.header]++;
  sample.bytes[sample.header+8]++;
  assert.equal(await check(),r.windowSha256);
  sample.bytes[sample.header+6]++;
  assert.notEqual(await check(),r.windowSha256);
  sample.bytes[sample.header+6]--;
  sample.field(1,112,8,300);
  assert.notEqual(await check(),r.windowSha256);
  const event=async(time,label)=>{
    const h=await open(plus(i=>clock(i)+(i?'':'+'+time+'\x14'+label+'\x14\0')));
    return (await read(h)).windowSha256;
  };
  assert.equal(await event('.3','A'),await event('.3','secret'));
  assert.notEqual(await event('.3','A'),await event('.4','A'));
});

test('a virtual recording over 4 GiB reads the final three frames, skipping private EDF fields',async()=>{
  const sample=fixture({channels:[{name:'Left',per:128}],records:1,declared:20000000});
  const {header,stride,bytes}=sample,reads=[];
  const big={size:header+20000000*stride,slice(a,b){
    reads.push([a,b]);
    if(a<header) return blob(bytes.slice(a,b));
    assert.ok(a>=header+19999999*stride && b<=this.size);
    return blob(bytes.slice(header+(a-header)%stride,header+(a-header)%stride+(b-a)));
  }};
  const h=await inspectEdf(big);
  assert.ok(reads.every(([,b])=>b<=header));
  const r=await read(h,['Left'],h.channels[0].samples-3,3);
  assert.ok(reads.every(([a,b])=>b<=8 || a>=184));
  assert.deepEqual(reads.filter(([a])=>a>=header),[[big.size-6,big.size]]);
  assert.deepEqual(r.rows.map(x=>x[1]),[125,126,127]);
  assert.equal(r.rows[2][0],1000*(20000000*128-1)/128);
  assert.equal(r.firstRecord,19999999);
});

test('bounded slices support 64 channels and exactly 240,000 selected values',async()=>{
  const cols=Array.from({length:64},(_,i)=>({name:'Ch'+i,per:3751,value:j=>i+j%100}));
  const sample=fixture({channels:cols,records:1}),names=cols.map(c=>c.name);
  const {file,ranges}=adapter(sample);
  const h=await inspectEdf(file);
  const result=await read(h,names,1,3750);
  assert.equal(result.rows.length,3750);
  assert.equal(result.rows[3749][64],113);
  assert.ok(ranges.every(([a,b])=>b-a<=512*1024));
  assert.equal(replayRecording(result).passed,true);
  await assert.rejects(read(h,names,0,3751),/240,000/);
});

test('large disjoint or excessive annotation selections are rejected before uncontrolled reads',async()=>{
  const wide=fixture({records:1,declared:4100,channels:[{name:'Left',per:1},{name:'Other',per:256}]});
  const sparse=adapter(wide);
  sparse.file.size=wide.header+4100*wide.stride;
  const base=sparse.file.slice;
  let payloadReads=0;
  sparse.file.slice=(a,b)=>{
    if(a<wide.header)return base(a,b);
    payloadReads++;
    return blob(new Uint8Array(b-a));
  };
  await assert.rejects(read(await inspectEdf(sparse.file),['Left'],0,4100),/scattered/);
  assert.equal(payloadReads,4096);
  const huge=fixture({format:'EDF+C',records:1,declared:200,channels:[{name:'Left',per:1},{name:timings,per:32768}]});
  const limited=adapter(huge);
  limited.file.size=huge.header+200*huge.stride;
  await assert.rejects(read(await inspectEdf(limited.file),['Left'],0,200),/8 MiB/);
  assert.ok(limited.ranges.every(([,end])=>end<=huge.header));
});

test('reject invalid layout, labels, lengths, rates, calibration and unsafe ranges',async()=>{
  for(const format of ['EDF+D','BDF+C','unknown','EDF+C']) await assert.rejects(open(fixture({format})));
  await assert.rejects(open(fixture({channels:[ordinary[0],{name:timings,per:16}]})));
  await assert.rejects(open(fixture({format:'EDF+C',channels:[ordinary[0],{name:timings,per:16},{name:timings,per:16}]})));
  for(const change of [
    x=>put(x.bytes,0,'1'), x=>put(x.bytes,184,'1234'),x=>put(x.bytes,236,'0'),
    x=>put(x.bytes,244,'0'),x=>put(x.bytes,252,'2.3'),x=>x.field(1,0,16,'Left'),
    x=>x.field(1,0,16,''),x=>x.field(1,104,8,'bad'),x=>x.field(1,104,8,1000),
    x=>x.field(2,128,8,32768),x=>x.field(2,120,8,-32769),x=>x.field(2,128,8,1.5),
    x=>x.field(2,216,8,'-1'),x=>x.field(2,216,8,'1.5'),x=>x.field(2,216,8,99999999),
    x=>x.field(1,96,8,'x\0'),x=>{x.bytes=x.bytes.slice(0,-2);}
  ]) {
    const x=fixture();
    change(x);
    await assert.rejects(open(x),Error,String(change));
  }
  await assert.rejects(inspectEdf({size:300,slice(){throw Error('not reached');}}),/recording/);
  const sample=fixture();
  const {file}=adapter(sample);
  const inspected=await inspectEdf(file);
  sample.field(0,104,8,-1);
  await assert.rejects(read(inspected),/layout changed/);
  file.slice=()=>{throw Error('Hidden filename');};
  await assert.rejects(read(inspected),err=>/exact local/.test(err.message) && !/Hidden/.test(err.message));
  file.slice=(a,b)=>({size:b-a,arrayBuffer:()=>new ArrayBuffer(b-a-1)});
  await assert.rejects(inspectEdf(file),/exact local/);
});
