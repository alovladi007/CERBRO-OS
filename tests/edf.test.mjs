import test from 'node:test';
import assert from 'node:assert/strict';
import { readEdf } from '../web/lib/edf.mjs';
import { replayRecording } from '../web/lib/recording-replay.mjs';

function bench(plus = false) {
  const n = plus ? 3 : 2, header = 256*(1+n), stride = plus ? 24 : 8;
  const bytes = new Uint8Array(header + 2*stride);
  bytes.fill(32, 0, header);
  function put(pos, text) { for (const c of String(text)) bytes[pos++] = c.charCodeAt(0); }
  put(0,'0'); put(184,header); put(192,plus ? 'EDF+C' : ''); put(236,-1); put(244,1); put(252,n);
  let pos = 256;
  function col(width, values) {
    values.slice(0,n).forEach((value,i) => put(pos+width*i,value));
    pos += width*n;
  }
  col(16,['L','R','EDF Annotations']); col(80,[]); col(8,['uV','uV','']);
  col(8,[-1,-2,-1]); col(8,[1,2,1]); col(8,[-100,-100,-32768]); col(8,[100,100,32767]);
  col(80,[]); col(8,[2,2,8]); col(32,[]);
  const view = new DataView(bytes.buffer);
  for (let r=0; r<2; r++) {
    const base = header+r*stride;
    [-100,100,50,-50].forEach((v,i) => view.setInt16(base+2*i,v,true));
    if (plus) put(base+8,'+'+r+'.25\x14\x14\x00');
  }
  return bytes;
}
test('EDF calibrates interleaved record blocks and replays both channels', () => {
  const input = readEdf(bench().buffer);
  assert.deepEqual(input.rows, [[0,-1,1],[500,1,-1],[1000,-1,1],[1500,1,-1]]);
  assert.equal(replayRecording(input).passed,true);
});
test('EDF+C honors subsecond clock and excludes annotation channel', () => {
  const input = readEdf(bench(true).buffer);
  assert.deepEqual(input.channels,['L','R']); assert.equal(input.rows[2][0],1250);
});
test('rejects discontinuity and incomplete records', () => {
  const bytes = bench(true);
  bytes[1024+24+9] = 50;
  assert.throws(() => readEdf(bytes.buffer), /discontinuous/);
  assert.throws(() => readEdf(bench().slice(0,-1).buffer), /length/);
});
test('EDF subset selection retains sample clock and computes reference across all EEG channels', () => {
  const filtered = readEdf(bench(true).buffer,{select:['R'],includeAverage:true});
  assert.deepEqual(filtered.channels,['R']);
  assert.deepEqual(filtered.rows,[[250,1],[750,-1],[1250,1],[1750,-1]]);
  assert.deepEqual([...filtered.average],[0,0,0,0]);
  for (const select of [[],['L','L'],['absent'],['EDF Annotations']])
    assert.throws(() => readEdf(bench(true).buffer,{select}));
});
test('Opt-in bounded EDF+ events reject ambiguous entries and retain onset and duration',()=>{
  const bytes=bench(true);
  const annotation=new TextEncoder().encode('+0\x14\x14\x00+0\x151\x14T1\x14\x00');
  bytes.fill(0,1032,1048);
  bytes.set(annotation,1032);
  bytes.fill(0,1056,1072);
  bytes.set(new TextEncoder().encode("+1\x14\x14\x00"),1056);
  assert.deepEqual(readEdf(bytes.buffer,{includeEvents:true}).events,[{onset:0,duration:1,label:'T1'}]);
  bytes[1032+7]=20;
  assert.throws(()=>readEdf(bytes.buffer,{includeEvents:true}),/event/);
  assert.throws(()=>readEdf(bench().buffer,{includeEvents:true}),/annotation/);
});
