import {test} from 'node:test';
import assert from 'node:assert/strict';
import {walkGraph,walk,times,loadCircuit,trace,protocol,benchmark} from '../web/lib/circuit-diffusion.mjs';

const close = (a,b,eps=2e-13) => assert.ok(Math.abs(a-b) <= eps, `${a} differs from ${b}`);
const sum = v => v.reduce((s,x)=>s+x,0);

test('The Poisson tail bound holds for every permitted horizon',()=>{
  for (const t of times) {
    let first = Math.exp(-t);
    for (let k=1; k<=97; k++) first *= t/k;
    assert.ok(first/(1-t/98) < 1e-40);
  }
});

test('Two parcels reproduce the closed form at short and long times',()=>{
  const graph = walkGraph(2,[5]);
  for (const t of [...times,1e-12,13.58]) for (const i of [0,1]) {
    const row = walk(graph,i,t);
    close(row[i],(1+Math.exp(-2*t))/2);
    close(row[1-i],-Math.expm1(-2*t)/2);
    close(sum(row),1);
  }
});

test('A weighted star orients its edges by source and suppresses negative edges',()=>{
  const graph = walkGraph(3,[1,3,-1]);
  assert.equal(graph.positive,2);
  for (const t of times) {
    const p = (1-Math.exp(-2*t))/2;
    const fromCenter = walk(graph,0,t);
    close(fromCenter[0],1-p);
    close(fromCenter[1],p/4);
    close(fromCenter[2],3*p/4);
    close(walk(graph,1,t)[0],p);
  }
  const tied = walk(walkGraph(3,[3,3,0]),0,1);
  close(tied[1],tied[2]);
  assert.deepEqual(walk(walkGraph(3,[2,6,0]),1,4),walk(graph,1,4));
});

test('Unequal-degree walk conserves degree-weighted equilibrium and composes in time',()=>{
  const graph = walkGraph(4,[1,2,0,3,0.5,1]), degrees=[3,4.5,6,1.5];
  const p = degrees.map((_,i)=>walk(graph,i,.25)), q = degrees.map((_,i)=>walk(graph,i,.75));
  for (let j=0; j<4; j++) {
    close(sum(degrees.map((d,i)=>d*p[i][j])),degrees[j]);
    for (let i=0; i<4; i++) close(sum(p[i].map((d,k)=>d*q[k][j])),walk(graph,i,1)[j]);
  }
});

test('Disconnected components remain separate when all degrees are positive',()=>{
  const row = walk(walkGraph(4,[1,0,0,0,0,1]),2,16);
  assert.deepEqual(row.slice(0,2),[0,0]);
  close(sum(row),1);
});

test('Malformed dimensions, non-finite inputs, invalid degrees and unverified controls fail closed',async()=>{
  for (const args of [[0,[]],[3,[1,2]],[2,[1,2]],[2,[NaN]],[2,['1']],[2,[Infinity]],
    [3,[1,0,-1]],[3,[1e308,1e308,1]],[257,[]]]) assert.throws(()=>walkGraph(...args));
  const graph = walkGraph(2,[1]);
  assert.throws(()=>walk({...graph},0,1));
  for (const t of [NaN,-1,16.01,Infinity,'1']) assert.throws(()=>walk(graph,0,t));
  for (const i of [NaN,-1,.5,2,'1']) assert.throws(()=>walk(graph,i,1));
  for (const bad of ['unknown','toString','__proto__', ['desikan']]) await assert.rejects(loadCircuit(bad));
  assert.throws(()=>trace({n:68},0,1));
});

test('Locked public graphs expose immutable indices and source-inclusive raw probabilities',async()=>{
  assert.match(protocol,/^[a-f0-9]{40}$/);
  for (const [name,n] of [['desikan',68],['destrieux',148]]) {
    const circuit = await loadCircuit(name);
    assert.equal(circuit.n,n);
    assert.equal(circuit.labels.length,n);
    assert.throws(()=>{circuit.labels[0]='new label';});
    assert.throws(()=>trace(circuit,n,1));
    assert.throws(()=>trace(circuit,1,.5));
    assert.equal(circuit.license,'CC BY 4.0');
    assert.ok(circuit.attribution.includes('Wirsich'));
    const initial = trace(circuit,n-1,0);
    assert.equal(initial.tv,null);
    assert.equal(initial.alphaSelf,1);
    assert.equal(initial.fmriSelf,1);
    const final = trace(circuit,n-1,16);
    assert.equal(final.alpha[n-1],final.alphaSelf);
    assert.equal(final.fmri[n-1],final.fmriSelf);
    for (const v of [final.alpha,final.fmri]) {
      assert.ok(v.every(x=>Number.isFinite(x)&&x>=0));
      close(sum(v),1);
    }
    const a = final.alpha.map((x,i)=>i===n-1?0:x/(1-final.alphaSelf));
    const b = final.fmri.map((x,i)=>i===n-1?0:x/(1-final.fmriSelf));
    close(sum(a.map((v,i)=>Math.abs(v-b[i])))/2,final.tv);
  }
});

test('Batch and interactive paths agree and shuffles carry both endpoints',async()=>{
  const study = await benchmark('desikan'), circuit = await loadCircuit('desikan');
  const {times:rows, n, reference:r} = study;
  assert.deepEqual(rows.map(row=>row.t),times);
  for (const row of rows) {
    for (const source of [0,42,n-1]) {
      const single = trace(circuit,source,row.t);
      for (const key of ['alpha','fmri']) assert.deepEqual(row[key].slice(source*n,source*n+n),single[key]);
    }
    if (row.t===0) {
      assert.equal(row.meanTV,null);
      assert.equal(row.alphaSelf,1);
      assert.equal(row.fmriSelf,1);
    }
    else assert.ok(row.meanTV>=0 && row.meanTV<=1);
  }
  assert.equal(r.draws,999);
  assert.equal(r.distances.length,999);
  assert.ok(r.lower<r.median && r.median<r.upper);
  const sorted = r.distances.slice().sort((a,b)=>a-b);
  assert.equal(r.median,sorted[499]);
  const {sampler} = await import('../web/lib/atlas-alignment.mjs');
  const order = sampler(study.seed,n/2)();
  const time = rows.find(row=>row.t===1);
  let total = 0;
  for (let i=0; i<n; i++) for (let j=0; j<n; j++) if (i!==j) {
    const a = time.alpha[order[i]*n+order[j]] / (1-time.alpha[order[i]*n+order[i]]);
    const b = time.fmri[i*n+j] / (1-time.fmri[i*n+i]);
    total += Math.abs(a-b)/(2*n);
  }
  close(r.distances[0],total);
});
