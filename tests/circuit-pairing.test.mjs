import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {checkedPairing,pairingDigest,pairingText} from '../web/lib/circuit-pairing.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const raw=read('docs/CIRCUIT-PAIRING-RESULTS.json').toString('utf8');
const invalid=/consistency checks/;
const drift=/released bytes/;
const mean=xs=>xs.reduce((s,x)=>s+x,0)/xs.length;
const near=(a,b)=>assert.ok(Number.isFinite(a) && Math.abs(a-b)<=1e-12,a+' differs from '+b);
const sizes=[16,26,9,21];

async function reject(...edits){
  for(const edit of edits){
    const r=JSON.parse(raw);
    edit(r,r.times[2],r.jackknife);
    // Reconciliation must fail before the final byte check.
    await assert.rejects(checkedPairing(JSON.stringify(r)),invalid,String(edit));
  }
}

test('the exact aggregate, frozen methods and local dependency bytes match',async()=>{
  const r=await checkedPairing();
  assert.equal(pairingText,raw);
  assert.ok(raw.endsWith('\n'));
  assert.equal(sha(raw),pairingDigest);
  assert.deepEqual(r,JSON.parse(raw));
  assert.throws(()=>{r.times[2].groups[0].means.primary=0;},TypeError);
  assert.throws(()=>{r.jackknife.primary.interval[0]=0;},TypeError);
  assert.equal(sha(read('docs/CIRCUIT-PAIRING-PLAN.md')),r.planSha256);
  const files={...r.methods,...r.dependencies};
  assert.equal(Object.keys(r.dependencies).length,12);
  assert.equal(Object.keys(r.methods).length,4);
  assert.ok(read('scripts/circuit_pairing.py').toString().includes(r.protocol));
  assert.equal(files['scripts/connectome_calibration.py'],
    'a8bfeb095a26a55796cd503dbe5e41ccb2087c76d697f7a8ef2dbfc20bbfe782');
  for(const [name,digest] of Object.entries(files)){
    assert.match(name,/^(scripts|docs|tests|web\/lib)\/[a-zA-Z0-9_.-]+$/);
    assert.equal(sha(read(name)),digest,name);
  }
  const canonical=Object.fromEntries(Object.entries(r.methods).sort(([a],[b])=>a<b?-1:a>b?1:0));
  assert.equal(sha(JSON.stringify(canonical)),r.methodSha256);
});

test('all model times use the same disjoint groups, targets and ordered comparisons',async()=>{
  const r=await checkedPairing();
  assert.deepEqual([r.people,r.sessions,r.regions,r.edges,r.orderedMismatches],[72,121,68,2278,1382]);
  assert.deepEqual(r.times.map(t=>t.time),[0,0.25,1,4,16]);
  for(const t of r.times){
    assert.deepEqual(t.groups.map(g=>g.site),['64Ch1_5T','64Ch3T','64Ch7T','256Ch3T']);
    assert.deepEqual(t.groups.map(g=>g.people),sizes);
    assert.deepEqual(t.groups.map(g=>g.orderedMismatches),[240,650,72,420]);
    for(const m of [...t.groups.map(g=>g.means),t.equalGroup,t.equalPerson]){
      near(m.primary,m.mismatched-m.paired);
      near(m.secondary,m.template-m.paired);
      if(t.time===0)assert.ok(Object.values(m).every(x=>x===0));
    }
    // Expand each aggregate once per target to check the person-weighted result
    // independently of the weighted-sum implementation.
    for(const field of ['paired','mismatched','template','primary','secondary']){
      const groups=t.groups.map(g=>g.means[field]);
      near(t.equalGroup[field],mean(groups));
      near(t.equalPerson[field],mean(groups.flatMap((v,i)=>Array(sizes[i]).fill(v))));
    }
  }
});

test('the two uncertainty calculations use time 1, equal groups and centered deletion sums',async()=>{
  const r=await checkedPairing(),t=r.times.find(x=>x.time===1);
  near(t.equalGroup.primary,0.000323324396334479);
  near(t.equalGroup.secondary,-0.08459716595516467);
  assert.ok(r.jackknife.primary.interval[0]<0 && r.jackknife.primary.interval[1]>0);
  assert.ok(r.jackknife.secondary.interval[1]<0);
  for(const endpoint of ['primary','secondary']){
    const point=t.equalGroup[endpoint],j=r.jackknife[endpoint];
    let variance=0;
    sizes.forEach((n,i)=>{
      const contribution=j.centeredSquares[i]*(1-1/n);
      near(contribution,j.contributions[i]);
      variance+=contribution;
      if(endpoint==='primary')near(j.deletionMeans[i],point);
      else assert.ok(j.deletionMeans[i]>=point-1e-12);
    });
    near(j.standardError,Math.sqrt(variance));
    near(mean(j.interval),point);
    near((j.interval[1]-j.interval[0])/2,1.959963984540054*Math.sqrt(variance));
  }
});

test('corruption or unexpected fields cannot expose unverified data',async()=>{
  for(const x of [null,{},Buffer.from(raw),'','null','{',' '.repeat(32769)])
    await assert.rejects(checkedPairing(x),invalid);
  await assert.rejects(checkedPairing(raw.trimEnd()),drift);
  await assert.rejects(checkedPairing('{"people":72,'+raw.slice(1)),drift);
  await reject(
    r=>r.schema='other',r=>r.protocol='0'.repeat(40),r=>r.planSha256='1'.repeat(64),
    r=>r.methodSha256='2'.repeat(64),r=>r.input.sha256='3'.repeat(64),r=>r.input.bytes++,
    r=>r.methods[Object.keys(r.methods)[0]]='4'.repeat(64),
    r=>delete r.dependencies[Object.keys(r.dependencies)[0]],
    r=>r.runtime.numericalThreads=2,r=>r.sessions++,r=>r.people--,r=>r.edges++,r=>r.regions++,
    r=>r.orderedMismatches/=2,r=>r.isolated.eeg=-1,r=>r.isolated.fmri=72*68-1,
    r=>r.checks.order=95,r=>r.checks.generated=1,r=>r.checks.solverMax=1.01e-10,
    r=>r.checks.massMax=-1e-15,r=>r.checks.templateMax=null,r=>r.checks.distanceMax='0',
    r=>r.checks.templateMax=2e-12,r=>r.checks.distanceMax=2e-12,
    r=>r.checks.tolerance=1e-9,r=>r.individuals=[]
  );
});

test('time order, membership, pooling and signed distance arithmetic are fixed',async()=>{
  await reject(
    r=>r.times.pop(),r=>r.times.reverse(),r=>r.times[3].time=1,r=>r.times[0].equalPerson.template=1e-15,
    (_,t)=>t.groups.reverse(),(_,t)=>t.groups[0].people++,(_,t)=>t.groups[1].orderedMismatches--,
    (_,t)=>t.groups[2].means.paired=-1,(_,t)=>t.groups[3].means.ranks=[],
    (_,t)=>t.equalGroup.primary+=1e-8,(_,t)=>t.equalPerson.secondary='0',
    (_,t)=>t.equalPerson=t.equalGroup,
    (_,t)=>{
      const ordered=t.groups.map(g=>g.orderedMismatches);
      for(const k of Object.keys(t.equalGroup)){
        t.equalGroup[k]=t.groups.reduce((sum,g,i)=>sum+ordered[i]*g.means[k],0)/1382;
      }
    }
  );
});

test('wrong endpoint, deletion centering, variance weights or interval can never be substituted',async()=>{
  await reject(
    (_,t,j)=>j.time=4,(_,t,j)=>j.deletions=121,(_,t,j)=>j.critical=1.96,
    (_,t,j)=>j.primary=j.secondary,(_,t,j)=>j.secondary.contributions.pop(),
    (_,t,j)=>j.primary.deletionMeans[3]+=1e-5,
    (_,t,j)=>j.secondary.deletionMeans[0]=t.equalGroup.secondary-1e-6,
    (_,t,j)=>j.secondary.deletionMeans[2]=t.equalGroup.secondary+.04,
    (_,t,j)=>j.primary.centeredSquares[1]=-1e-10,(_,t,j)=>j.primary.contributions[0]+=1e-9,
    (_,t,j)=>j.secondary.standardError*=2,(_,t,j)=>j.primary.interval[0]--,
    (_,t,j)=>j.secondary.interval.reverse(),(_,t,j)=>j.primary.deletions=[]
  );
});

// Whole-group controls on generated two-outcome probability vectors. One
// scalar is enough since total variation here is the absolute difference.
// Rebuild every comparison after removing the donor as well as the target.
function generatedGroups(r){
  function effects(keys,t){
    const mass=1-Math.exp(-t);
    const eeg=k=>mass*((k*13)%17)/17, fmri=k=>mass*((k*7)%13)/13;
    const paired=mean(keys.map(i=>Math.abs(eeg(i)-fmri(i))));
    const mismatched=mean(keys.map(i=>mean(keys.filter(j=>j!==i).map(j=>Math.abs(eeg(j)-fmri(i))))));
    const template=mean(keys.map(i=>Math.abs(fmri(i)-mean(keys.filter(j=>j!==i).map(fmri)))));
    return {paired,mismatched,template,primary:mismatched-paired,secondary:template-paired};
  }
  const keys=sizes.map(n=>Array.from({length:n},(_,i)=>i+1));
  for(const t of r.times){
    const rows=keys.map(k=>effects(k,t.time));
    rows.forEach((m,i)=>t.groups[i].means=m);
    for(const k of Object.keys(rows[0])){
      t.equalGroup[k]=mean(rows.map(s=>s[k]));
      t.equalPerson[k]=mean(rows.flatMap((s,i)=>Array(sizes[i]).fill(s[k])));
    }
  }
  const full=r.times[2];
  for(const endpoint of ['primary','secondary']){
    const totals=keys.map((group,i)=>group.map(k=>mean(full.groups.map((g,j)=>i===j?
      effects(group.filter(id=>id!==k),1)[endpoint]:g.means[endpoint]))));
    const j=r.jackknife[endpoint],point=full.equalGroup[endpoint];
    j.deletionMeans=totals.map(mean);
    j.centeredSquares=totals.map((vals,i)=>mean(vals.map(x=>(x-j.deletionMeans[i])**2))*vals.length);
    j.contributions=totals.map((vals,i)=>j.centeredSquares[i]*(1-1/vals.length));
    j.standardError=Math.sqrt(j.contributions.reduce((a,b)=>a+b));
    j.interval=[-1,1].map(sign=>point+sign*r.jackknife.critical*j.standardError);
  }
  return r;
}

test('coherent generated deletion summaries pass arithmetic but cannot replace a release',async()=>{
  const generated=generatedGroups(JSON.parse(raw));
  await assert.rejects(checkedPairing(JSON.stringify(generated)),drift);
  // These summaries remain mutually consistent under both weightings and
  // both endpoint definitions. They violate common mass or convexity.
  for(const [paired,mismatched,template] of [[0.5,0.5,0.1],[0.01,0.01,0.1]]){
    const t=generated.times[1],m={paired,mismatched,template,primary:mismatched-paired,secondary:template-paired};
    for(const row of t.groups)row.means=m;
    t.equalGroup=m;t.equalPerson=m;
    await assert.rejects(checkedPairing(JSON.stringify(generated)),invalid);
  }
});
