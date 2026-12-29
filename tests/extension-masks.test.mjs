import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { maskFixture } from './lesion-masks-fixture.mjs';
import { parseLesionMask } from '../web/lib/lesion-masks.mjs';
import { extensionLimits, readExtensionMask, sameExtensionGrid } from '../web/lib/extension-masks.mjs';

const types = [[2,1,'Uint8'],[4,2,'Int16'],[8,4,'Int32'],[16,4,'Float32'],[64,8,'Float64'],
  [256,1,'Int8'],[512,2,'Uint16'],[768,4,'Uint32'],[1024,8,'BigInt64'],[1280,8,'BigUint64']];
function image({little=true,type=2,blocks=[16],values=[0,1,1,0,0,1,0,0],...geometry}={}) {
  const [,width,codec] = types.find(row => row[0]===type);
  const offset = 352 + blocks.reduce((a,b) => a+b,0);
  const bytes = new Uint8Array(offset+width*values.length);
  const v = new DataView(bytes.buffer);
  bytes.set(maskFixture({little,...geometry}).subarray(0,352));
  v.setInt16(70,type,little);
  v.setInt16(72,width*8,little);
  v.setFloat32(108,offset,little);
  v.setUint8(348,Number(blocks.length>0));
  let base=352;
  for (const size of blocks) {
    v.setInt32(base,size,little);
    v.setInt32(base+4,77,little);
    bytes.fill(0xff,base+8,base+size);
    base += size;
  }
  values.forEach((value,i) => v['set'+codec](offset+width*i,type>=1024?BigInt(value):value,little));
  return bytes;
}
const edit = (bytes,mutate) => {
  const copy = new Uint8Array(bytes);
  mutate(new DataView(copy.buffer));
  return copy;
};
function stream(bytes,step) {
  let offset=0;
  return new ReadableStream({pull(out) {
    if (offset>=bytes.length) return out.close();
    out.enqueue(bytes.subarray(offset,offset+step));
    offset += step;
  }},{highWaterMark:0});
}
const read = (bytes, options={}) => readExtensionMask(new Blob([bytes]),{gzip:false,...options});

test('all ten encodings, both byte orders, opaque multiblock frames and split labels', async () => {
  for (const [type,width] of types) for (const little of [true,false]) {
    const raw=image({type,little,blocks:[16,32],q:true,qfac:-1});
    assert.throws(() => parseLesionMask(raw),/extensions/);
    for (const gzip of [true,false]) {
      const data=gzip?gzipSync(raw):raw;
      const h=await readExtensionMask(stream(data,7),{gzip,storedBytes:data.length});
      assert.equal(h.type,type);
      assert.equal(h.bits,width*8);
      assert.equal(h.offset,400);
      assert.equal(h.blocks,2);
      assert.equal(h.little,little);
      assert.equal(h.voxelVolumeMm3,9);
      assert.deepEqual([...h.foreground],[1,2,5]);
      assert.deepEqual(h.affine[2],[0,0,-3,0]);
    }
  }
});

test('header scan skips opaque bodies, stops before labels and reports no extension data',async () => {
  const a = image({blocks:Array(128).fill(16)});
  const h = await read(a.subarray(0,-8),{headerOnly:true});
  assert.equal(h.blocks,128);
  assert(!Object.hasOwn(h,'foreground'));
  const one = image({blocks:[131072]});
  const two = one.slice();
  two.fill(0x2a,360,two.length-8);
  assert.deepEqual(await read(one),await read(two));
  await assert.rejects(read(image({blocks:Array(129).fill(16)})),/blockCount/);
  await assert.rejects(read(a.subarray(0,-9),{headerOnly:true}),/truncated/);
});

test('no units and no extensions end processing at the fixed header',async () => {
  const missing = image({blocks:[]});
  missing[123] = 8;
  let pulls=0, stopped=false;
  const input = new ReadableStream({pull(out) {
    pulls++;
    if (pulls===1) out.enqueue(missing.subarray(0,352));
    else throw Error('payload accessed');
  },cancel() { stopped=true; }},{highWaterMark:0});
  await assert.rejects(readExtensionMask(input,{storedBytes:missing.length,gzip:false}),/missingUnits/);
  assert.equal(pulls,1);
  assert(stopped);
  await assert.rejects(read(edit(image(),v=>v.setUint8(123,0))),/^Error: units$/);
  await assert.rejects(read(image({blocks:[]})),/flag/);
});

test('bad flags, types, sizes, lengths and block declarations stop the reader',async () => {
  const raw = image({blocks:[16,16]});
  for (const pos of [348,349,350,351,344,0]) {
    await assert.rejects(read(edit(raw,v=>v.setUint8(pos,pos===348?0:7))));
  }
  for (const x of [352,368.5,383,400,Infinity,NaN,extensionLimits.offset+16]) {
    await assert.rejects(read(edit(raw,v=>v.setFloat32(108,x,true))));
  }
  for (const x of [-16,0,8,15,24,32+16]) await assert.rejects(read(edit(raw,v=>v.setInt32(352,x,true))));
  for (const fn of [v=>v.setInt32(356,-1,true),v=>v.setInt32(368,0,true),
    v=>v.setInt16(40,4,true),v=>v.setInt16(42,0,true),v=>v.setInt16(50,2,true),
    v=>v.setInt16(70,128,true),v=>v.setInt16(72,16,true),v=>v.setUint8(123,3),
    v=>v.setFloat32(112,2,true),v=>v.setFloat32(116,1,true),v=>v.setFloat32(112,NaN,true)]) {
    await assert.rejects(read(edit(raw,fn)));
  }
  await assert.rejects(read(image({shape:[32767,32767,2]})),/size/);
  await assert.rejects(read(raw.subarray(0,358)),/truncated/);
  await assert.rejects(read(raw.subarray(0,-1)),/truncated/);
  await assert.rejects(read(Buffer.concat([raw,Buffer.from([0])])),/excessPayload/);
});

test('coded geometry, singleton steps, conflicts and near-half-turns', async () => {
  const raw = image({shape:[1,4,2],q:true});
  const primary = await read(raw);
  const q = await read(edit(raw,v=>v.setInt16(254,0,true)));
  assert(sameExtensionGrid(primary,q));
  const other = await read(image({shape:[1,4,2],x:.0015}));
  assert(!sameExtensionGrid(primary,other));
  const half = await read(edit(image({q:true,s:false}),v=>v.setFloat32(256,1,true)));
  assert.equal(half.affine[1][1],-2);
  const oblique = await read(edit(image({q:true,s:false}),v=>v.setFloat32(264,Math.SQRT1_2,true)));
  assert(Math.abs(oblique.affine[0][1]+2)<1e-6);
  for(const fn of [v=>v.setInt16(254,2,true),v=>v.setInt16(252,6,true),v=>v.setFloat32(280,-1.5,true),
    v=>v.setFloat32(292,.004,true),v=>v.setFloat32(76,0,true),v=>v.setFloat32(256,1.2,true),
    v=>v.setFloat32(80,NaN,true),v=>v.setFloat32(296,Infinity,true)]) await assert.rejects(read(edit(raw,fn)));
  await assert.rejects(read(image({s:false,q:false})),/space/);
  await assert.rejects(read(edit(image(),v=>{v.setFloat32(284,2,true);v.setFloat32(300,0,true);})),/determinant/);
});

test('only literal binary labels, both present, with no narrowing of 64-bit integers',async () => {
  for (const [type,bad] of [[2,255],[4,-1],[16,NaN],[64,Infinity],[64,.01],[1024,-1n],[1280,(1n<<63n)+1n]]) {
    await assert.rejects(read(image({type,values:[0,1,bad,0,0,0,0,0]})),/nonbinary/);
  }
  for (const v of [0,1]) await assert.rejects(read(image({values:Array(8).fill(v)})),/emptyOrFilled/);
});

test('exact sparse limit, positive overflow, and foreground crossing the slab boundary', async () => {
  const count=1024*1025;
  const raw=new Uint8Array(count+368);
  raw.set(image({shape:[1024,1025,1],values:[]}));
  raw.fill(1,368,368+1_000_000);
  assert.equal((await read(raw)).foreground.length,1_000_000);
  raw[raw.length-1]=1;
  await assert.rejects(read(raw),/foregroundLimit/);
  raw.fill(0,368);
  raw.set([1,1],368+1048575);
  raw[raw.length-1]=1;
  assert.deepEqual([...(await read(gzipSync(raw),{gzip:true})).foreground],[1048575,1048576,count-1]);
});

test('reject corrupt gzip, excess bytes and incorrect size or stream framing',async () => {
  const raw=image(), gzip=gzipSync(raw);
  const corrupt=Buffer.from(gzip);
  corrupt[corrupt.length-8]^=1;
  for(const input of [gzip.slice(0,-4),corrupt,Buffer.concat([gzip,Buffer.from([0])]),
    Buffer.concat([gzip,gzipSync(Buffer.from([1]))]),gzipSync(Buffer.concat([raw,Buffer.from([1])]))]) {
    await assert.rejects(read(input,{gzip:true}));
  }
  for(const length of [0,NaN,raw.length+1,raw.length-1,extensionLimits.stored+1]) {
    await assert.rejects(readExtensionMask(stream(raw,7),{gzip:false,storedBytes:length}),/stored/);
  }
  const oversize = new Uint8Array(extensionLimits.chunk+1);
  await assert.rejects(readExtensionMask(stream(oversize,oversize.length),{gzip:false,storedBytes:oversize.length}),/stored/);
});

test('abort cancels a pending read and errors contain no source diagnostics', async () => {
  await assert.rejects(read(image(),{signal:AbortSignal.abort()}),{name:'AbortError'});
  const ctl = new AbortController();
  let stopped=false;
  const pending=new ReadableStream({pull() {ctl.abort();}, cancel(){stopped=true;}},{highWaterMark:0});
  await assert.rejects(readExtensionMask(pending,{gzip:false,storedBytes:360,signal:ctl.signal}),{name:'AbortError'});
  assert(stopped);
  const bad=new ReadableStream({pull() {throw Error('private source');}},{highWaterMark:0});
  await assert.rejects(readExtensionMask(bad,{gzip:false,storedBytes:360}),/^Error: invalidStream$/);
});
