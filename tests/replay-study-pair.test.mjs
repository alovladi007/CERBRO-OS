import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {availableMethods,checkSource,exactReport,fingerprint,getMethods,repeatedMatch} from '../server/replay-methods.mjs';
import {repeatPair} from '../scripts/replay-study-pair.mjs';
import {workerConfig,runMethod} from '../scripts/replay-worker.mjs';

const studies=[
  ['epi-motion','EPI-MOTION-RECOVERY','REPLAY_EPI_DIR'],
  ['state-donors','STATE-DONORS','REPLAY_CONNECTOME_DIR'],
  ['neonatal-intervals','NEONATAL-INTERVAL','REPLAY_NEONATAL_DIR']
];
const methods=availableMethods();
function prepared(kind) {
  const label=studies.find(row=>row[0]===kind)[1];
  const bytes=readFileSync(new URL('../docs/'+label+'-RESULTS.json',import.meta.url),'utf8');
  const serialized=kind==='neonatal-intervals'?bytes.replace('"identicalProcesses": 2','"identicalProcesses": 1'):bytes;
  return {bytes,serialized,method:getMethods(kind)[0]};
}

test('existing team pins survive changes to the installed catalogue',()=>{
  assert.equal(methods.length,7);
  assert.deepEqual(methods.slice(0,4).map(m=>m.pin),[
    'cac668fef98a3e24d13e9e22ab4e3cb05dfba5667aa473779e3ca54b556de54e',
    'e3b7a2dae3f07f19446a057fbe26c6d3a15899eb1b5bbae385d7b2cc8c494b3a',
    'd3f4b5e8ce3f85e9f8fad96e2becbb81d386cc4a37b30f13a6a20af5aa47aebd',
    '0621fe10b71f924c48f3deda8a94714b8fb64dd0ab87cef8e5a29c098ecdcc19'
  ]);
  assert.equal(new Set(methods.map(m=>m.pin)).size,7);
  for (const m of methods) checkSource(m.kind);
  assert.throws(()=>workerConfig({REPLAY_METHODS:'epi-motion,state-donors'}),/separate workers/);
  assert.throws(()=>workerConfig({REPLAY_METHODS:'neonatal-intervals,epi-motion'}),/separate workers/);
});

for(const [kind,label,variable] of studies) {
  const {method,serialized,bytes}=prepared(kind);
  test(kind+' requires two identical independent single-pass byte streams and the published result',()=>{
    assert.equal(repeatedMatch(kind,serialized,serialized),true);
    assert.equal(exactReport(kind,JSON.parse(bytes)),true);
    assert.equal(method.manifest,fingerprint(JSON.parse(bytes).files));
    assert.ok(method.scope.length<22);
    for(const changed of [serialized.trim(),serialized+' ',serialized.replaceAll('  ',' '),
      serialized.replace(/\d/,'9'),null,undefined,{},'{}']){
      assert.equal(repeatedMatch(kind,serialized,changed),false);
      assert.equal(repeatedMatch(kind,changed,changed),false);
    }
    if(kind==='neonatal-intervals') {
      assert.notEqual(serialized,bytes);
      assert.equal(repeatedMatch(kind,bytes,bytes),false);
    }
    assert.equal(repeatedMatch('__proto__',serialized,serialized),false);
  });

  test(kind+' reports a single five-field receipt and accounts both processes independently',async()=>{
    const meter={},budget=[];
    let count=0;
    const result=await repeatPair(method,null,meter,async(row,remaining)=>{
      assert.equal(Object.keys(row).length,0);
      count++;
      budget.push(remaining);
      Object.assign(row,{cpuMicros:1001*count,peakKiB:1000/count});
      return {serialized,python:'3.12.16',cpuMillis:count,peakKiB:100*count};
    });
    assert.equal(count,2);
    assert.ok(budget[0]<=method.wallSeconds*1000 && budget[1]<=budget[0]);
    assert.deepEqual(meter,{peakKiB:1000,cpuMicros:3003});
    assert.deepEqual(result,{fingerprint:method.expected,cpuMillis:3,peakKiB:200,python:'3.12.16',wallMillis:result.wallMillis});
    assert.ok(Number.isSafeInteger(result.wallMillis) && result.wallMillis>=0);
  });

  test(kind+' empty cache and precancelled attempts cannot expose source names',async t=>{
    const dir=await mkdtemp(join(tmpdir(),'study-control-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const config=workerConfig({REPLAY_METHODS:kind,REPLAY_PYTHON:process.execPath,[variable]:dir});
    assert.equal(config.roots[kind],dir);
    assert.deepEqual(await runMethod(config,method,AbortSignal.abort()),{failure:'interrupted'});
    if(process.platform==='linux') {
      // Isolated system Python deliberately lacks the locked scientific packages.
      const testConfig={...config,python:'python3'};
      const result=await runMethod(testConfig,method);
      assert.ok(['worker','source'].includes(result.failure));
      assert.deepEqual(Object.keys(result),['failure']);
    }
  });
}

test('one failed attempt cannot become a verified result even when the first matches',async()=>{
  const {method,serialized}=prepared('state-donors');
  for(const mode of ['source','interrupted','mismatch','unmeasured','memory','crash']) {
    const meter={},abort=new AbortController();
    let n=0;
    const run=repeatPair(method,abort.signal,meter,async row=>{
      n++;
      if(mode!=='unmeasured' || n===1) Object.assign(row,{cpuMicros:50,peakKiB:200*n});
      const ok={serialized,peakKiB:100,cpuMillis:1,python:'3.12.16'};
      if (mode==='interrupted') abort.abort();
      if (n===1) return ok;
      if (mode==='crash') throw Error('internal');
      if (mode==='mismatch') return {...ok,serialized:serialized+' '};
      if (mode==='memory') return {...ok,peakKiB:260*1024};
      return {failure:'source'};
    });
    if(mode==='crash') await assert.rejects(run,/internal/);
    else assert.deepEqual(await run,{failure:mode==='unmeasured'?'source':mode});
    assert.equal(n,mode==='interrupted'?1:2);
    assert.deepEqual(meter,mode==='unmeasured'?{cpuMicros:null,peakKiB:null}:{cpuMicros:50*n,peakKiB:200*n});
  }
});
test('both passes share one wall deadline and retain the strict decimal phantom cap',async()=>{
  const {method,serialized}=prepared('epi-motion');
  const work=async()=>({serialized,peakKiB:195313,cpuMillis:2,python:'3.12.16'});
  assert.deepEqual(await repeatPair(method,null,null,work),{failure:'memory'});
  assert.deepEqual(await repeatPair({...method,wallSeconds:0},null,null,async()=>assert.fail('already expired')),
    {failure:'timeout'});
});
