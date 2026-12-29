import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {checkedRebuild} from '../web/lib/encoder-rebuild.mjs';
import {checkedProbability} from '../web/lib/encoder-probability.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const invalid=/consistency checks/;
const ordered=x=>Array.isArray(x)?x.map(ordered):x && typeof x==='object'?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,ordered(x[k])])):x;
const raw=r=>JSON.stringify(ordered(r),null,2)+'\n';
const pair=(a,b=a)=>checkedProbability(new Blob([a]),new Blob([b]));
const inspect=r=>pair(raw(r));
const near=(x,y)=>assert.ok(Number.isFinite(x) && Math.abs(x-y)<=1e-12,x+' differs from '+y);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const names=['docs/EEG-PROBABILITY-PLAN.md','scripts/eeg_cohort_score.py',
  'scripts/eeg_training_cache.py','scripts/eeg_restart_rehearsal.py',
  ...['eeg_probability_replay','eeg_probability_scores','eeg_band_power','eeg_ensemble_size']
    .flatMap(k=>['scripts/'+k+'.py','tests/test_'+k+'.py'])].sort();
const files=Object.fromEntries(names.map(name=>[name,sha(read(name))]));
const releaseNames=['docs/EEG-PROBABILITY-RELEASE-PLAN.md','scripts/eeg_probability_public.py',
  'tests/test_eeg_probability_public.py'];
const releaseFiles=Object.fromEntries(releaseNames.map(name=>[name,sha(read(name))]));
const releaseMethod=sha(JSON.stringify(releaseFiles,null,2)+'\n');

// Structural controls only. Keep published confusion counts but choose an
// synthetic label mix in the weights. These are never bundled in the app.
function blank(start,end=start+1){
  return {start,end,contributors:0,trials:0,totalWeight:0,meanProbability:null,observedRate:null};
}
function pool(bins,start,end,from){
  const held=bins[from];
  for(let i=start;i<end;i++)bins[i]=blank(start,end);
  bins[start]={...held,start,end};
}
function assemble(r){
  const {models,effects,ensemble}=r;
  for(const [key,m] of Object.entries(models)){
    // These controls assign a common probability inside each occupied bin.
    m.brier=sum(m.bins.filter(x=>x.trials).map(x=>{
      const {totalWeight:w,observedRate:q,meanProbability:p}=x;
      return w*((1-q)*p*p+q*(1-p)**2);
    }));
    m.interval=[m.brier,m.brier];
    if(key!=='band')ensemble.expected[key]=[1,4/9,1/9,0].map(c=>m.brier+.0025*c);
  }
  for(const key of ['pre','band','neutral']){
    const gain=(models[key]?.brier??.25)-models.post.brier;
    effects[key]={gain,interval:[gain,gain],lower:gain>1e-12?43:0,
      tied:Math.abs(gain)<=1e-12?43:0,higher:gain< -1e-12?43:0};
  }
  return r;
}
async function generated(){
  const {source,developmentDigest,sourceDigest}=await checkedRebuild();
  const models={},right=.49;
  for(const key of ['pre','post','band']){
    const bins=Array.from({length:10},(_,i)=>blank(i));
    if(key==='band'){
      Object.assign(bins[5],{contributors:43,trials:1918,totalWeight:1,meanProbability:.5,observedRate:right});
    }else{
      const [lefts,rights]=source.study.models[key].confusion;
      for(const side of [0,1]){
        const a=(1-right)*lefts[side]/sum(lefts), b=right*rights[side]/sum(rights);
        if(a+b>0)Object.assign(bins[side?7:2],{contributors:43,trials:lefts[side]+rights[side],totalWeight:a+b,
          meanProbability:side ? .75 : .25,observedRate:b/(a+b)});
      }
    }
    models[key]={bins};
  }
  return assemble({schema:'cerebro-eeg-probability-v1',protocol:'fc59f93d1fe91f8423ac973f97b6f16d49661796',
    release:{minimumPeople:5,protocol:'bdf955996381f793497ea23919fd12c1bc05cb2a',methodSha256:releaseMethod},
    methodSha256:sha(JSON.stringify(files)),files:{...files},developmentReportSha256:developmentDigest,
    sourceReportSha256:sourceDigest,windowFits:50,participants:43,trials:1918,developmentPeople:60,
    developmentTrials:2692,seed:742,resamples:10000,neutral:.25,models,effects:{},checkMax:0,
    bandChecks:{featureMax:0,probabilityMax:0,gradientMax:0,iterations:2,constantFeatures:0},
    ensemble:{sizes:[1,2,5,10],subsets:[10,45,252,1],expected:{},checkMax:{pre:0,post:0}}});
}
if(process.argv[2]==='--fixture'){
  // Browser fixture helper. This process opens no research inputs.
  process.stdout.write(raw(await generated()));
}else{
async function reject(...edits){
  const base=await generated();
  for(const edit of edits){
    const r=structuredClone(base);
    edit(r,r.models.post,r.effects,r.ensemble);
    await assert.rejects(inspect(r),invalid,String(edit));
  }
}

test('two distinct public-format files link locally to the pinned rebuild and both code locks',async()=>{
  const report=await generated();
  for(const model of Object.values(report.models))
    near(sum(model.bins.map(x=>x.totalWeight*x.observedRate)),.49);
  const result=await inspect(report);
  assert.deepEqual(result.report,report);
  assert.equal(result.text,raw(report));
  assert.equal(result.digest,sha(raw(report)));
  assert.equal(result.localOnly,true);
  assert.throws(()=>{result.report.models.pre.bins[0].trials=3;},TypeError);
  assert.throws(()=>{result.report.effects.neutral.interval[1]=1;},TypeError);
  // Exercise both signs with nonzero interval width and common percentile draws.
  const {pre,post,band}=report.models;
  for(const m of [pre,post,band])m.interval=[m.brier-.001,m.brier+.001];
  const neutral=report.effects.neutral;
  neutral.interval=[neutral.gain-.001,neutral.gain+.001];
  await inspect(report);
});

test('private, ambiguous, invalid or mismatched files never yield a local report',async()=>{
  const sample=await generated(),text=raw(sample),file=new Blob([text]);
  await assert.rejects(checkedProbability(file,file),invalid);
  await assert.rejects(checkedProbability(file),invalid);
  await assert.rejects(pair(text,text.replace('0.49','0.48')),invalid);
  await assert.rejects(pair(text,text.trimEnd()),invalid);
  await assert.rejects(pair(text.trimEnd()),invalid);
  await assert.rejects(pair('\ufeff'+text),invalid);
  await assert.rejects(pair(text.replace('"trials": 1918','"trials": 1, "trials": 1918')),invalid);
  await assert.rejects(pair(new Uint8Array([255])),invalid);
  await assert.rejects(pair(' '.repeat(32769)),invalid);
  delete sample.release;
  await assert.rejects(inspect(sample),invalid);
});

test('receipt lineage, method inventory, exact population and numerical gates are checked',async()=>{
  for(const value of [null,{},'null','',Buffer.from('{}'),'{',' '.repeat(32769),'é'.repeat(16385)])
    await assert.rejects(checkedProbability(value),invalid);
  await reject(
    r=>r.protocol='0'.repeat(40),r=>r.schema='other',r=>r.files[names[0]]='0'.repeat(64),
    r=>delete r.files[names[2]],r=>r.methodSha256='0'.repeat(64),
    r=>r.developmentReportSha256=r.sourceReportSha256,r=>r.sourceReportSha256=r.developmentReportSha256,
    r=>r.seed--,r=>r.resamples--,r=>r.windowFits--,r=>r.participants--,r=>r.trials++,
    r=>r.developmentPeople++,r=>r.developmentTrials--,r=>r.neutral=.5,r=>r.checkMax=-1e-16,
    r=>r.checkMax=1.001e-12,r=>r.bandChecks.constantFeatures=31,r=>r.bandChecks.iterations=101,
    r=>r.bandChecks.featureMax=1.01e-7,r=>r.bandChecks.probabilityMax=null,r=>r.bandChecks.gradientMax=-1,
    r=>r.individuals=[],r=>r.models.spatial=r.models.band,r=>r.bandChecks.participant=0);
});

test('calibration counts, class identity, weights and probability support constrain model losses',async()=>{
  await reject(
    (_,m)=>m.bins.pop(),(_,m)=>m.bins[0].meanProbability=0,(_,m)=>m.bins[0].observedRate=0,
    (_,m)=>m.bins[0].totalWeight=.001,(_,m)=>m.bins[2].trials++,(_,m)=>m.bins[2].trials-=.1,
    (_,m)=>m.bins[7].meanProbability=.8,(_,m)=>m.bins[7].meanProbability=.69,
    (_,m)=>m.bins[2].observedRate=1.1,(_,m)=>m.bins[7].totalWeight-=.01,
    (_,m)=>m.bins[7].raw=[],(_,m)=>m.brier=null,(_,m)=>m.interval=[.7,.5],
    (_,m)=>{m.bins[2].trials++;m.bins[7].trials--;},
    r=>r.models.band.bins[5].observedRate=947/1918,
    r=>{r.models.band.bins[5].trials-=5;r.models.band.bins[5].totalWeight=.9;
      Object.assign(r.models.band.bins[1],{contributors:5,trials:5,totalWeight:.1,observedRate:1,meanProbability:.12});
      assemble(r);},
    r=>{r.models.band.bins[5].trials-=5;r.models.band.bins[5].totalWeight=.9975;
      Object.assign(r.models.band.bins[1],{contributors:5,trials:5,totalWeight:.0025,observedRate:.001,meanProbability:.12});
      assemble(r);},
    // Changing only the common band forecast forces a different loss bound.
    r=>r.models.band.bins[5].meanProbability=.599
  );
});

test('pooled spans cover distinct adjacent slots on the same side and suppress every constituent value',async()=>{
  const r=await generated();
  // A bin with small weight is otherwise feasible at either four or five people.
  const sparse=r.models.band.bins[6];
  Object.assign(sparse,{contributors:5,trials:20,totalWeight:.01,observedRate:.49,meanProbability:.65});
  Object.assign(r.models.band.bins[5],{trials:1898,totalWeight:.99});
  assemble(r);
  await inspect(r);
  sparse.contributors=4;
  await assert.rejects(inspect(r),invalid);
  sparse.contributors=5;
  const bins=r.models.post.bins;
  pool(bins,0,5,2);
  pool(bins,5,10,7);
  await inspect(r);
  for(const edit of [
    xs=>xs[2].contributors=1,xs=>xs[2].totalWeight=.01,xs=>xs[4].meanProbability=.21,
    xs=>xs[1].observedRate=0,xs=>xs[9].trials=1,xs=>xs[3].start=1,xs=>xs[2].end=4,
    xs=>xs[0].end=4,xs=>xs[0].start=1,xs=>xs[5].start=4,
    xs=>{[xs[0],xs[1]]=[xs[1],xs[0]];},
    xs=>{const second=xs[5];pool(xs,0,6,0);xs[6]=second;pool(xs,6,10,6);},
  ]){
    const copy=structuredClone(r);
    edit(copy.models.post.bins);
    await assert.rejects(inspect(copy),invalid,String(edit));
  }
  await reject(
    x=>x.release.minimumPeople=4,x=>x.release.methodSha256='0'.repeat(64),x=>x.release.protocol='0'.repeat(40),
    x=>x.release.individuals=[],(_,m)=>m.bins[2].contributors=4,(_,m)=>m.bins[2].contributors=44,
    (_,m)=>m.bins[2].contributors=5,(_,m)=>m.bins[2].contributors=12.5,(_,m)=>m.bins[0].contributors=1,
    (_,m)=>pool(m.bins,0,2,0),
    (_,m)=>m.bins[0].end=0,(_,m)=>m.bins[9].end=11,(_,m)=>m.bins[0].end=1.5,
    x=>x.models.band.bins[5].contributors=42);
});

test('lower loss refers to the post-cue model and the neutral interval reverses the post endpoints',async()=>{
  await reject(
    (_,m,e)=>e.band.gain+=.01,(_,m,e)=>e.pre.gain=-e.pre.gain,
    (_,m,e)=>e.neutral.interval[1]+=.001,(_,m,e)=>e.pre.tied++,
    (_,m,e)=>e.band.lower=.25,(_,m,e)=>e.pre.interval=[-.95,-.9],
    (_,m,e)=>e.band.interval=[.9,.95],(_,m,e)=>e.post=e.pre,
    (_,m,e)=>{const v=e.neutral;[v.lower,v.higher]=[v.higher,v.lower];},
    (_,m,e)=>{const v=e.pre;v.interval=[-.01,.01];},
    (_,m,e)=>{m.interval=[m.brier-.03,m.brier+.02];
      e.neutral.interval=[.25-m.interval[0],.25-m.interval[1]];});
});

test('population variance determines every expected loss and obeys probability bounds',async()=>{
  await reject(
    (_,m,e,x)=>x.subsets[2]--,(_,m,e,x)=>x.sizes.reverse(),(_,m,e,x)=>x.expected.post.pop(),
    (_,m,e,x)=>x.expected.pre[3]+=.01,(_,m,e,x)=>x.checkMax.pre=1.1e-12,
    (_,m,e,x)=>x.expected.post[1]+=1e-6,(_,m,e,x)=>x.expected.pre[0]=-1,
    (_,m,e,x)=>x.expected.post=[1,4/9,1/9,0].map(c=>m.brier-.001*c),
    // At .25 and .75 the largest possible between-start variance is .1875.
    (_,m,e,x)=>x.expected.post=[1,4/9,1/9,0].map(c=>m.brier+.20*c));
});
}
