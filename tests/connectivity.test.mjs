import test from 'node:test';
import assert from 'node:assert/strict';
import {connectivity,edge,neighbours} from '../web/lib/connectivity.mjs';
import {evidence} from '../web/lib/connectome-evidence.mjs';

const generate=(fn,n=80)=>['roi_A,roi_B,roi_C,confound_drift,keep',
  ...Array.from({length:n},(_,i)=>fn(i).join(','))].join('\n');
const row=i=>[Math.cos(i),Math.sin(i*.25),Math.sin(i*.4),i%3,1];

test('Group atlas follows the row-wise, diagonal-free source convention',()=>{
  for(const study of Object.values(evidence.studies)) {
    if(!study.atlas)continue;
    const {labels,fmri,alpha}=study.atlas,n=labels.length;
    let k=0;
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
      assert.equal(edge(n,i,j),k);
      assert.equal(edge(n,j,i),k++);
    }
    assert.equal(k,fmri.length);assert.equal(k,alpha.length);
    const list=neighbours(labels,fmri,3);
    assert.equal(list.length,n-1);
    assert.ok(list.every((r,i)=>r.j!==3&&(!i||Math.abs(r.value)<=Math.abs(list[i-1].value))));
    assert.throws(()=>edge(n,0,0));assert.throws(()=>edge(n,n,1));
    assert.throws(()=>neighbours(labels,[],0));
  }
});

test('Nuisance regression and frame censoring retain the original acquisition clock',()=>{
  const base=connectivity(generate(i=>[...row(i).slice(0,4),+(i%7!==0)]));
  const adjusted=connectivity(generate(i=>{
    const [a,b,c,d]=row(i);
    return i%7?[a+10*d+i*.2,b+i*40,c-3*d,d,1]:[1e5,1e5,1e5,1e5,0];
  }));
  for(const k of ['values','first','second'])for(let j=0;j<3;j++)
    assert.ok(Math.abs(base[k][j]-adjusted[k][j])<1e-10);
  assert.equal(adjusted.residualDf,65);
  assert.deepEqual(adjusted.halves,[34,34]);
  assert.equal(adjusted.values.length,3);
  assert.ok(Number.isFinite(adjusted.meanAbsoluteChange));
});

test('Local connectivity rejects unsupported headers, missing measurements and degenerate designs',()=>{
  const good=generate(row);
  for(const bad of [good.replace('roi_A','subject'),good.replace('roi_A','roi_B'),
      good.replace('roi_B','roi_<IMG>'),good.replace('\n','\n\n'),good.replace('1,0,0','NaN,0,0'),
      generate(i=>[...row(i).slice(0,4),2]),generate(i=>[...row(i).slice(0,3),i,1]),
      generate(i=>[1,...row(i).slice(1)]),generate(row,39)]) assert.throws(()=>connectivity(bad));
});

import {predictCenter,replay} from '../web/lib/connectome-replay.mjs';

test('Held-center replay uses training scaling, mean intercept and ridge penalty one',async()=>{
  const train=[{x:[-1,0],y:[1,2]},{x:[1,0],y:[3,4]}];
  const held=[{x:[1,4],y:[3,4]}];
  const result=predictCenter(train,held);
  assert.ok(Math.abs(result.mse-.25)<1e-12);
  assert.ok(Math.abs(result.gain-.75)<1e-12);
  await assert.rejects(replay(new Blob(['test']),{}),/pinned/);
});

test('delimiter-only lines cannot shorten a scan or shift its split even at either end',()=>{
  const ref=connectivity(generate(row));
  for (const sep of [',',';','|','\t']) for (const eol of ['\n','\r\n','\r']) {
    const lines=generate(row).replaceAll(',',sep).split('\n');
    const valid=lines.join(eol)+eol;
    assert.deepEqual(connectivity(valid),ref);
    for(const empty of [sep.repeat(4),[' ','  ',' ',' ',' '].join(sep),'']) {
      for(const n of [0,1,40,41,81]) {
        const changed=lines.slice();
        changed.splice(n,0,empty);
        assert.throws(()=>connectivity(changed.join(eol)+eol),/no empty rows/);
      }
    }
    // A trailing tab may denote a missing final cell and must not be trimmed away.
    const last=lines.slice();
    last[last.length-1]+=sep;
    assert.throws(()=>connectivity(last.join(eol)),/same number/);
  }
});

test('a physically oversized scan is rejected before CSV omission or numerical analysis',()=>{
  assert.throws(()=>connectivity(generate(row,5001)),/5,000 frames/);
  assert.throws(()=>connectivity(generate(row).replace('\n','\n,,\n')),/no empty rows/);
});
