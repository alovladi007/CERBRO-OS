// Local comparison of two public-format receipts. Identical bytes cannot prove
// independent execution. Neither file is saved, posted or included in a project.
import {sha256} from './science.mjs';
import {checkedRebuild} from './encoder-rebuild.mjs';
import {decodeEncoder} from './encoder-report.mjs';

const protocol='fc59f93d1fe91f8423ac973f97b6f16d49661796';
const method='c2ec0c03701e8cb22f1e015700ced0a10d4cc6594882e7c18692801b60f76bb0';
const releaseProtocol='bdf955996381f793497ea23919fd12c1bc05cb2a';
const releaseMethod='5f72cc88341d69bbd82ba8ccfa57dc00535aa1bfc8b85245c72537bdb07cd5c0';
const plan='docs/EEG-PROBABILITY-PLAN.md';
const windows=['pre','post'], models=[...windows,'band'];
const alternatives=['pre','band','neutral'];
const sizes=[1,2,5,10], subsets=[10,45,252,1];
const eps=1e-12;
const check=ok=>{if(!ok)throw Error('The EEG probability evidence failed its consistency checks.');};
const near=(a,b)=>check(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<=eps);
const count=(x,max)=>Number.isSafeInteger(x) && x>=0 && x<=max;
const unit=x=>Number.isFinite(x) && x>=0 && x<=1;
const digest=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
const bounded=(x,max)=>check(Number.isFinite(x) && x>=0 && x<=max);
const array=(x,n)=>check(Array.isArray(x) && x.length===n);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
function keys(x,names){
  check(x && typeof x==='object' && !Array.isArray(x) && Object.keys(x).length===names.length &&
    names.every(k=>Object.hasOwn(x,k)));
}

async function design(r,link){
  keys(r,['schema','protocol','methodSha256','files','developmentReportSha256','sourceReportSha256',
    'windowFits','participants','trials','developmentPeople','developmentTrials','seed','resamples',
    'neutral','models','effects','checkMax','bandChecks','ensemble','release']);
  check(r.schema==='cerebro-eeg-probability-v1' && r.protocol===protocol && r.methodSha256===method);
  keys(r.release,['minimumPeople','protocol','methodSha256']);
  check(r.release.minimumPeople===5 && r.release.protocol===releaseProtocol &&
    r.release.methodSha256===releaseMethod);
  const {development:d,source:s,developmentDigest,sourceDigest}=link;
  check(digest(developmentDigest) && digest(sourceDigest) && r.developmentReportSha256===developmentDigest &&
    r.sourceReportSha256===sourceDigest && s.developmentReportSha256===developmentDigest &&
    s.archiveSetSha256===d.archiveSetSha256 && s.cohort==='source');
  check(r.developmentPeople===60 && r.developmentTrials===2692 && d.developmentPeople===r.developmentPeople &&
    d.developmentTrials===r.developmentTrials && r.windowFits===50 && d.pairs===r.windowFits &&
    windows.every(k=>d.verified[k]===r.windowFits) && s.pairedStarts===r.windowFits && s.fits===100);
  check(r.participants===43 && r.trials===1918 && s.study.participants===r.participants &&
    s.study.trials===r.trials && r.seed===742 && r.resamples===10000 && r.seed===s.seed &&
    r.resamples===s.resamples && r.neutral===.25);

  const files=[plan,'scripts/eeg_cohort_score.py','scripts/eeg_training_cache.py','scripts/eeg_restart_rehearsal.py'];
  for(const name of ['eeg_probability_replay','eeg_probability_scores','eeg_band_power','eeg_ensemble_size'])
    files.push('scripts/'+name+'.py','tests/test_'+name+'.py');
  keys(r.files,files);
  check(Object.values(r.files).every(digest) && r.files['scripts/eeg_cohort_score.py']===s.implementation.supervisor);
  const ordered=Object.fromEntries(files.sort().map(k=>[k,r.files[k]]));
  check(await sha256(JSON.stringify(ordered))===method);
  bounded(r.checkMax,eps);
  const b=r.bandChecks;
  keys(b,['iterations','constantFeatures','featureMax','gradientMax','probabilityMax']);
  check(count(b.iterations,100) && count(b.constantFeatures,30));
  for(const key of ['featureMax','gradientMax','probabilityMax'])bounded(b[key],1e-7);
  keys(r.models,models);
  keys(r.effects,alternatives);
}

function interval(pair,lo,hi,point,n){
  array(pair,2);
  check(pair.every(Number.isFinite) && lo<=pair[0] && pair[0]<=pair[1] && pair[1]<=hi);
  // The total and the other n-1 bounded values constrain each person's
  // value and hence every resampled mean, including both percentiles.
  check(pair[0]>=n*point-(n-1)*hi-eps && pair[1]<=n*point-(n-1)*lo+eps);
}

// Resolve necessary bounds on the unreported number of right cues. Each person
// contributed at least three trials per side on each of three eligible runs.
function rightCounts(t,w,q,min,max){
  const a=w*q,b=w*(1-q);
  const lower=Math.max(Number(q>0),Math.ceil((a-eps)/max),t-Math.floor((b+eps)/min));
  const upper=Math.min(t-Number(q<1),Math.floor((a+eps)/min),t-Math.ceil((b-eps)/max));
  check(lower<=upper);
  return [lower,upper];
}

// Given the mean probability p and right-cue rate q in [lo,hi], z=E[P*Y]
// is bounded by the forecast mass in each label. Conditional Jensen bounds
// the loss below at the largest feasible z. The chord of x² bounds it above.
function lossBounds(lo,hi,p,q){
  const top=Math.min(q*hi,p-(1-q)*lo), bottom=Math.max(q*lo,p-(1-q)*hi);
  const low=(q>0?(q-top)**2/q:0)+(q<1?(p-top)**2/(1-q):0);
  const high=(lo+hi)*p-lo*hi-2*bottom+q;
  return [low,high];
}

function calibration(r,key,study){
  const model=r.models[key];
  keys(model,['brier','interval','bins']);
  check(unit(model.brier));
  interval(model.interval,0,1,model.brier,r.participants);
  array(model.bins,10);
  const min=1/(r.participants*(r.trials-18*(r.participants-1))),max=1/(r.participants*18);
  let mass=0,observed=0,low=0,high=0,varianceCap=0,start=0,end=0;
  const sides=[0,1].map(()=>({trials:0,least:0,most:0}));
  model.bins.forEach((bin,i)=>{
    keys(bin,['trials','totalWeight','meanProbability','observedRate','start','end','contributors']);
    const {trials:t,totalWeight:w,meanProbability:p,observedRate:q,contributors:c}=bin;
    // A pooled range occupies its first slot. The other slots still name
    // that same range but must not retain any of the original measurements.
    if(i===end){
      start=i;
      end=bin.end;
      check(count(end,10) && end>start && (start>=5 || end<=5));
    }
    check(bin.start===start && bin.end===end && count(t,r.trials) && count(c,r.participants) && unit(w));
    if(!t){
      check((i!==start || end===start+1) && c===0 && w===0 && p===null && q===null);
      return;
    }
    check(i===start && c>=r.release.minimumPeople && c<=t && w<=c/r.participants+eps &&
      t<=r.trials-18*(r.participants-c));
    const lo=start/10,hi=end/10;
    check(w>=min*t-eps && w<=max*t+eps && unit(p) && unit(q) && p>=lo-eps && (i===9 || p<hi));
    const [least,most]=rightCounts(t,w,q,min,max);
    const side=sides[Number(start>=5)];
    side.trials+=t;
    side.least+=least;
    side.most+=most;
    const [a,b]=lossBounds(lo,hi,p,q);
    mass+=w;
    observed+=w*q;
    low+=w*a;
    high+=w*b;
    varianceCap+=w*p*(1-p);
  });
  check(end===10);
  near(mass,1);
  check(model.brier>=low-eps && model.brier<=high+eps);
  check(sum(sides.map(x=>x.trials))===r.trials);
  const right=sum(study.models.post.confusion[1]);
  check(sum(sides.map(x=>x.least))<=right && right<=sum(sides.map(x=>x.most)));
  // The two encoder decisions used p >= .5 on these same trials. The band
  // classifier has no hard decisions in the preceding study.
  if(key!=='band'){
    const matrix=study.models[key].confusion;
    sides.forEach(({trials,least,most},i)=>check(trials===matrix[0][i]+matrix[1][i] &&
      least<=matrix[1][i] && matrix[1][i]<=most));
  }
  return {observed,varianceCap};
}

function contrast(r,key){
  const row=r.effects[key], n=r.participants;
  keys(row,['gain','interval','lower','tied','higher']);
  const {gain,interval:ci,lower,tied,higher}=row;
  check([lower,tied,higher].every(v=>count(v,n)) && lower+tied+higher===n);
  const neutral=key==='neutral', post=r.models.post;
  const alt=neutral?{brier:r.neutral,interval:[r.neutral,r.neutral]}:r.models[key];
  near(gain,alt.brier-post.brier);
  const min=neutral?r.neutral-1:-1,max=neutral?r.neutral:1;
  interval(ci,min,max,gain,n);
  check(gain>=min*higher/n-eps && gain<=max*lower/n+eps);
  if(lower===n)check(gain>0 && ci[0]>0);
  if(higher===n)check(gain<0 && ci[1]<0);
  for(const i of [0,1]){
    // All draws use the same people. A-P lies in [A-1,A] and [-P,1-P]
    // on every draw. Negating P reverses the two percentile endpoints.
    const a=alt.interval[i],p=post.interval[1-i],v=ci[i];
    check(v>=Math.max(a-1,-p)-eps && v<=Math.min(a,1-p)+eps);
    if(neutral)near(v,r.neutral-p);
    if(!higher)check(v>=-eps && a>=post.interval[i]-eps);
    if(!lower)check(v<=eps && a<=post.interval[i]+eps);
  }
}

function ensemble(r,bounds){
  const e=r.ensemble;
  keys(e,['sizes','subsets','expected','checkMax']);
  keys(e.expected,windows);
  keys(e.checkMax,windows);
  array(e.sizes,sizes.length);
  array(e.subsets,sizes.length);
  check(sizes.every((k,i)=>e.sizes[i]===k && e.subsets[i]===subsets[i]));
  for(const key of windows){
    bounded(e.checkMax[key],eps);
    const losses=e.expected[key],base=r.models[key].brier;
    array(losses,sizes.length);
    check(losses.every(unit));
    near(losses.at(-1),base);
    // The excess for one start is E[var(P_start)]. It cannot exceed
    // E[P(1-P)] at the full mean P, itself bounded by the bin means.
    const variance=losses[0]-base;
    check(variance>=-eps && variance<=bounds[key].varianceCap+eps &&
      variance<=Math.sqrt(base)-base+eps);
    sizes.forEach((k,i)=>{
      if(i)check(losses[i]<=losses[i-1]+eps);
      near(losses[i],base+variance*(10-k)/(9*k));
    });
  }
}

function freeze(value){
  for(const v of Object.values(value))if(v && typeof v==='object')freeze(v);
  return Object.freeze(value);
}

export async function checkedProbability(first,second){
  check(first instanceof Blob && second instanceof Blob && first!==second &&
    first.size===second.size && first.size>0 && first.size<=32768);
  let r,text;
  try{
    const a=new Uint8Array(await first.arrayBuffer()),b=new Uint8Array(await second.arrayBuffer());
    check(a.length===first.size && b.length===second.size && a.every((v,i)=>v===b[i]));
    ({data:r,text}=decodeEncoder(a));
    check(text.startsWith('{\n') && text.endsWith('\n}\n'));
  }catch{check(false);}
  const link=await checkedRebuild();
  await design(r,link);
  const bounds=Object.fromEntries(models.map(k=>[k,calibration(r,k,link.source.study)]));
  for(const key of models)near(bounds[key].observed,bounds.post.observed);
  for(const key of alternatives)contrast(r,key);
  ensemble(r,bounds);
  return Object.freeze({report:freeze(r),digest:await sha256(text),text,localOnly:true});
}
