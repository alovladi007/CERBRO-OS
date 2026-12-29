import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {parseLesionMask as parse,compareLesionMasks as compare,readLesionMask as read} from '../web/lib/lesion-masks.mjs';
import {maskFixture as make} from './lesion-masks-fixture.mjs';

test('binary overlap, physical volume, endian and storage type agree',()=>{
  const ref=parse(make().buffer);
  for(const little of [true,false])for(const short of [true,false]){
    const mask=parse(make({short,little,values:[1,0,0,1,1,0,0,1]}));
    assert.deepEqual(compare(ref,mask),{voxels:8,referenceVoxels:3,predictedVoxels:4,referenceMl:.027,predictedMl:.036,
      tp:2,fp:2,tn:3,fn:1,dice:4/7,iou:2/5,sensitivity:2/3,precision:.5});
  }
  ref.voxels.fill(0);
  assert.equal(compare(ref,parse(make())).dice,1);
  assert.throws(()=>compare({...ref},ref),/parsed/);
});

test('empty masks preserve undefined denominators',()=>{
  const empty=parse(make({values:Array(8).fill(0)})), ref=parse(make());
  assert.equal(compare(empty,empty).dice,null);
  assert.equal(compare(empty,empty).iou,null);
  assert.equal(compare(empty,ref).sensitivity,null);
  assert.equal(compare(ref,empty).precision,null);
  assert.equal(compare(ref,empty).dice,0);
  assert.equal(compare(empty,ref).iou,0);
});

test('NiBabel 5.3.2 independent oblique qform and sform agree with a left-handed analytic grid',()=>{
  // 2×2×3 parity fixture, Euler z/y/x = .1/.2/.3, zooms 1.5/2/3.5, first axis reversed.
  const bytes=Buffer.from('XAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAgACAAMAAQABAAEAAQAAAAAAAAAAAAAAAAAAAAIACAAAAAAAgL8AAMA/AAAAQAAAYEAAAIA/AACAPwAAgD8AAIA/AACwQwAAgD8AAAAAAAAACgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQABANc3gz3tWnu/MR8dvgAAuEFmZubAAAAAQZI7u78eYki++gEyPwAAuEF5OWy+BtjxPwfBgb9mZubACcF0PndAID/PulFAAAAAQQAAAAAAAAAAAAAAAAAAAABuKzEAAAAAAAAAAQEBAQAAAAABAQ==','base64');
  const mask=parse(bytes);
  assert.deepEqual(mask.shape,[2,2,3]);
  assert.equal(mask.positiveVoxels,6);
  assert.ok(Math.abs(mask.voxelVolumeMm3-10.5)<1e-5);
  const onlyQ=Buffer.from(bytes);
  onlyQ.writeInt16LE(0,254);
  const second=parse(onlyQ);
  assert.ok(Math.abs(second.affine[0][0]+1.46275549)<1e-5);
  assert.equal(compare(mask,second).dice,1);
});

test('reject unreliable transforms, grid mismatches and ambiguous values',()=>{
  const ref=parse(make({q:true}));
  assert.equal(compare(ref,parse(make({s:false,q:true}))).dice,1);
  for(const options of [{x:.002},{code:2},{qfac:-1},{shape:[1,4,2]}])
    assert.throws(()=>compare(ref,parse(make(options))),/different grids/);
  for(const options of [{values:[1,2,0,0,0,0,0,0]},{s:false},{shape:[32767,32767,8]},
    {short:true,values:[1,0,-1,0,0,0,0,0]},{q:true,qfac:2}])
    assert.throws(()=>parse(make(options)));
  for(const change of [
    v=>v.setInt16(40,4,true),v=>v.setInt16(70,16,true),v=>v.setUint8(123,1),v=>v.setUint8(348,1),
    v=>v.setFloat32(108,351,true),v=>v.setFloat32(112,2,true),v=>v.setFloat32(116,-1,true),
    v=>v.setFloat32(292,.05,true),v=>v.setFloat32(80,NaN,true),v=>v.setFloat32(256,1.2,true),
    v=>v.setFloat32(280,0,true),v=>v.setInt16(254,2,true),v=>v.setUint8(344,0)
  ]){
    const b=make({q:true});
    change(new DataView(b.buffer));
    assert.throws(()=>parse(b));
  }
  assert.throws(()=>parse(make().slice(0,-1)),/length/);
});

test('both raw and gzip bytes verify against the original file digest',async()=>{
  for(const gz of [true,false]){
    const bytes=gz?gzipSync(make()):make();
    const file=new File([bytes],gz?'test.nii.gz':'test.nii');
    const sha256=createHash('sha256').update(bytes).digest('hex');
    assert.equal((await read(file,{sha256})).positiveVoxels,3);
    await assert.rejects(read(file,{sha256:'1'.repeat(64)}),/digest/);
    await assert.rejects(read(file,{signal:AbortSignal.abort()}),{name:'AbortError'});
  }
  await assert.rejects(read(new File([make()],'wrong.nii.gz')),/extension/);
  await assert.rejects(read(new Blob([gzipSync(make()).slice(0,-4)])),/gzip/);
});
