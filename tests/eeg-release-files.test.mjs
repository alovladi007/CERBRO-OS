import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {releaseNames,chooseRelease,unpackImagery,imageryInputs} from '../web/lib/eeg-release-files.mjs';
import {reproduce} from '../web/lib/motor-imagery.mjs';
import {wireReplay} from '../web/app/js/views/eeg-replay.mjs';

const file=name=>({name,size:4,arrayBuffer(){throw Error('No read during selection');}});
const index=file('SHA256SUMS.txt');
const all=()=>[index,...releaseNames('baseline').map(file),...releaseNames('imagery').map(file),file('other.txt')];
const blob=(bytes,name='S001R04.edf.z')=>Object.assign(new Blob([bytes]),{name});
const packed=words=>{
  const delta=Buffer.alloc(2*words.length);
  for(let i=0;i<words.length;i++)delta.writeUInt16LE((words[i]-(i?words[i-1]:0))&65535,2*i);
  return blob(deflateSync(delta));
};

test('Folders select the 218 or 327 required recordings without opening unrelated files',()=>{
  for(const [kind,n] of [['baseline',218],['imagery',327]]){
    const selection=chooseRelease(all().reverse(),kind,{folder:true});
    assert.equal(selection.length,n+1);
    assert.equal(selection[0],index);
    assert.deepEqual(selection.slice(1).map(f=>f.name),releaseNames(kind));
    assert.throws(()=>chooseRelease(all(),kind),/only/);
    assert.throws(()=>chooseRelease([...all(),index],kind,{folder:true}),/Repeated/);
    assert.throws(()=>chooseRelease([...selection,selection.at(-1)],kind),/Repeated/);
    assert.throws(()=>chooseRelease(selection.slice(1),kind),/SHA256/);
    assert.throws(()=>chooseRelease(selection.slice(0,-2),kind),/Missing 2/);
  }
  assert.throws(()=>releaseNames('unknown'));
});

test('A packed alternative cannot replace a present but damaged original',async()=>{
  const originals=chooseRelease(all(),'imagery',{folder:true});
  const extra=packed([65535,4,1]);
  const mixed=imageryInputs([...originals,extra]);
  assert.equal(mixed[1],originals[1]);
  assert.throws(()=>mixed[1].arrayBuffer(),/No read/);
  const restored=imageryInputs([index,extra,...originals.slice(2)]);
  assert.equal(restored[1].name,'S001R04.edf');
  assert.deepEqual(new Uint8Array(await restored[1].arrayBuffer()),new Uint8Array([255,255,4,0,1,0]));
  let reads=0;
  const locked={name:extra.name,size:10,stream(){reads++;throw Error('Index should be verified first');}};
  const bad=blob([0],'SHA256SUMS.txt');
  await assert.rejects(reproduce([bad,locked,...originals.slice(2)]),/checksum/);
  assert.equal(reads,0);
});

test('Decode Python little-endian wraparound and a multichunk generated stream',async()=>{
  const python=blob(Buffer.from('789cfbff9f918191e1ffff177f5d99950f6db1010046460801','hex'));
  const data=new DataView(await unpackImagery(python));
  assert.deepEqual(Array.from({length:8},(_,i)=>data.getUint16(i*2,true)),[65535,0,1,0,65000,301,50000,4]);
  const words=Array.from({length:75000},(_,i)=>(7919*i*i+183*i+3)%65536);
  const expanded=new DataView(await unpackImagery(packed(words)));
  for(const [i,w] of words.entries())assert.equal(expanded.getUint16(2*i,true),w);
});

test('Reject truncated, invalid, empty, odd-length or over-limit streams',async()=>{
  const raw=deflateSync(Buffer.alloc(42));
  for(const bytes of [raw.subarray(0,raw.length-1),Buffer.from([5,6,7]),deflateSync(Buffer.alloc(0)),
    deflateSync(Buffer.alloc(17)),deflateSync(Buffer.alloc(5000002))])
    await assert.rejects(unpackImagery(blob(bytes)));
  await assert.rejects(unpackImagery({size:5000001}),/size/);
});

test('The folder picker sends selected files only and clearing invalidates prior state',t=>{
  const previous={Worker:globalThis.Worker,MutationObserver:globalThis.MutationObserver};
  t.after(()=>Object.assign(globalThis,previous));
  let sent,callback;
  globalThis.Worker=class {
    postMessage(files){sent=files;callback=this.onmessage;}
    terminate(){}
  };
  globalThis.MutationObserver=class {observe(){} disconnect(){}};
  const fields={},get=k=>fields[k]??={files:[],isConnected:true,focus(){this.focused=true;},
    set value(v){if(v==='')this.files=[];}};
  get('folder').webkitdirectory=true;
  get('folder-label').hidden=true;
  wireReplay({},get,{files:327},'worker','imagery','OK',undefined,'imagery');
  assert.equal(get('folder-label').hidden,false);
  get('folder').files=all();
  get('folder').onchange();
  assert.ok(!get('run').disabled);
  get('run').onclick();
  assert.equal(sent.length,328);
  assert.ok(!sent.some(x=>x.name==='other.txt'));
  assert.ok(get('folder').disabled && get('release').disabled);
  callback({data:{matched:true,report:{}}});
  assert.equal(get('record').disabled,false);
  get('release').onclick();
  assert.equal(get('folder').files.length,0);
  assert.ok(get('record').disabled && get('run').disabled && get('release').disabled);
  assert.ok(get('files').focused);
  get('files').files=[index];
  get('files').onchange();
  assert.ok(get('run').disabled);
  assert.match(get('status').textContent,/Missing 327/);
  const sw=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  assert.ok(sw.includes("'/lib/eeg-release-files.mjs'"));
});

import {mkdtemp,writeFile,rm,symlink,chmod,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localFiles,replay} from '../scripts/replay_imagery.mjs';

test('Local replay rejects exposed directories, bad checksums and links',async t=>{
  const root=await mkdtemp(join(tmpdir(),'imagery-replay-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const names=[index.name,...releaseNames('imagery')];
  await Promise.all(names.map(name=>writeFile(join(root,name),'test')));
  await chmod(root,0o755);
  await assert.rejects(localFiles(root),/Invalid private/);
  await chmod(root,0o700);
  const files=await localFiles(root);
  assert.equal(files.length,328);
  await assert.rejects(replay(root),/checksum/);
  await unlink(join(root,names[1]));
  await symlink(names[2],join(root,names[1]));
  await assert.rejects(localFiles(root),/Invalid private/);
  await assert.rejects(files[1].arrayBuffer());
});
