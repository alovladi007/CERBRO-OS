// Reconcile the new group receipt with the original retained reference tables.
// Never impute a label or an excluded prediction.
import {sha256} from './science.mjs';
import {telemetry} from './sleep-telemetry-evidence.mjs';
import {sleepCoverageText} from './sleep-coverage-evidence.mjs';

export const sleepCoverageDigest='c813d6a20f555d551a1741d991ee8778982d26535dee986d3c8cd0aff3a203c4';
const fixed={
  schema:'cerebro-sleep-coverage-v1',protocol:'9aae8bc4b637844dee83be738d39fc8010d762ec',
  planSha256:'d82a23fbdfa2b9a2c292d1bd0b067ea50fc2722e4542d3ac9fbea8a11bf22ef3',
  manifestSha256:'262cff000c68ee093b2a623872a02a4978ac2bd2441b5913573c6b90ec73a507',
  operatorSha256:'910f02f8d8bee704ce351d20d99e95120cc653f9ce0ac43388cffca7414902fd',
  indexSha256:'1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf',
  transferSha256:'8d5d799c300d5b7c104927ede0406a0de0a8079f712ea33c0a4f2b8ba28dc990',
  transferProtocol:'bf91c130c4e16f5bf11f0f6bcbd38e94789e7b6c',
  doi:'10.13026/C2X676',license:'ODC-By 1.0',people:22,nights:44,trailingSeconds:430,tolerance:1e-9
};
const check=ok=>{if(!ok)throw Error('The published sleep coverage counts do not reconcile.');};
const count=x=>Number.isSafeInteger(x) && x>=0;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const near=(x,y)=>check(Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<1e-12);
const list=(a,n,valid=count)=>check(Array.isArray(a) && a.length===n && Array.from(a).every(valid));
const exact=(obj,keys)=>check(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));
function same(obj,values){
  exact(obj,Object.keys(values));
  for(const k of Object.keys(values))check(obj[k]===values[k]);
}
function range(v,signed=false){
  list(v,2,x=>Number.isFinite(x) && x>=(signed?-1:0) && x<=1);
  check(v[0]<=v[1]);
}
function measure(row,signed=false){
  exact(row,['interval','value']);
  range(row.interval,signed);
  check(Number.isFinite(row.value) && row.value>=(signed?-1:0) && row.value<=1);
}

function masks(row,n){
  exact(row,['masks','low','high','both','eegOnly','eogOnly']);
  const b=row.masks;
  list(b,8);list(row.low,3);list(row.high,3);
  check(sum(b)===n && row.eegOnly===b[1]+b[2]+b[3] && row.eogOnly===b[4] && row.both===sum(b.slice(5)));
  for(let lead=0;lead<3;lead++){
    const outside=b.reduce((acc,k,i)=>acc+((i & (1<<lead))?k:0),0);
    check(outside===row.low[lead]+row.high[lead]);
  }
}

function bounds(group,retained,excluded,eeg,combined){
  exact(group,['eeg','combined','gain']);
  for(const [k,hits] of [['eeg',eeg],['combined',combined]]){
    const row=group[k];
    exact(row,['correct','retainedRate','allRatedBounds']);
    check(row.correct===hits && count(hits) && hits<=retained);
    range(row.allRatedBounds);
    near(row.retainedRate,hits/retained);
    near(row.allRatedBounds[0],hits/(retained+excluded));
    near(row.allRatedBounds[1],1-(retained-hits)/(retained+excluded));
  }
  const gain=group.gain;
  exact(gain,['net','retainedRate','allRatedBounds']);
  check(gain.net===combined-eeg);
  near(gain.retainedRate,group.combined.retainedRate-group.eeg.retainedRate);
  range(gain.allRatedBounds,true);
  near(gain.allRatedBounds[0],group.combined.allRatedBounds[0]-group.eeg.allRatedBounds[1]);
  near(gain.allRatedBounds[1],group.combined.allRatedBounds[1]-group.eeg.allRatedBounds[0]);
}

function referenceRows(r,prior){
  const {models,paired}=prior.scopes.full;
  check(paired.windows===r.retained && paired.people===r.people && r.stageResults.length===5 && paired.stages.length===5);
  let retained=0,rated=0,common=0,corrected=0,lost=0;
  for(let i=0;i<5;i++){
    const stage=r.stageResults[i],pair=paired.stages[i];
    exact(stage,['agreement','retained','excluded','rated','ratedShare','retainedShare','lossRate']);
    exact(pair,['bothCorrect','bothWrong','corrected','lost']);
    check(Object.values(pair).every(count) && count(stage.retained) && stage.retained>0 &&
      count(stage.excluded) && stage.retained+stage.excluded===stage.rated && sum(Object.values(pair))===stage.retained);
    for(const [method,k] of [['eeg','lost'],['combined','corrected']]){
      const row=models[method].confusion[i];
      list(row,5);
      check(sum(row)===stage.retained && row[i]===pair.bothCorrect+pair[k]);
    }
    bounds(stage.agreement,stage.retained,stage.excluded,pair.bothCorrect+pair.lost,pair.bothCorrect+pair.corrected);
    measure(stage.lossRate);
    near(stage.lossRate.value,stage.excluded/stage.rated);
    near(stage.ratedShare,stage.rated/r.rated);
    near(stage.retainedShare,stage.retained/r.retained);
    common+=Math.min(stage.ratedShare,stage.retainedShare);
    retained+=stage.retained; rated+=stage.rated; corrected+=pair.corrected; lost+=pair.lost;
  }
  check(retained===r.retained && rated===r.rated && corrected===2366 && lost===1722);
  measure(r.totalVariation);measure(r.lossRate);
  near(r.totalVariation.value,1-common);
  near(r.lossRate.value,(rated-retained)/rated);
  check(r.totalVariation.value<=r.lossRate.value+1e-12);
  const hits=key=>sum(r.stageResults.map(s=>s.agreement[key].correct));
  bounds(r.pooledAgreement,retained,rated-retained,hits('eeg'),hits('combined'));
  near(r.pooledAgreement.gain.retainedRate,paired.pooledChange.value);
  near(paired.correctionRate.value,corrected/retained);
  near(paired.lossRate.value,lost/retained);
  check(r.pooledAgreement.gain.net===corrected-lost);
  exact(r.netDeficitToCancel,['count','shareOfExcluded']);
  check(r.netDeficitToCancel.count===corrected-lost);
  near(r.netDeficitToCancel.shareOfExcluded,(corrected-lost)/(rated-retained));
}

function personChecks(r,prior){
  const p=r.equalPersonGain,c=r.recurrence;
  exact(p,['retainedGain','directRetainedTerm','anchoredRetainedTerm','allRatedOuterBounds','meanExcludedShare']);
  near(p.retainedGain,prior.scopes.full.paired.personMeanChange.value);
  const direct=p.directRetainedTerm,anchor=p.anchoredRetainedTerm,u=p.meanExcludedShare;
  for(const endpoints of [direct,anchor,p.allRatedOuterBounds])range(endpoints,true);
  check(Number.isFinite(u) && u>0 && u<1 && direct.every(v=>Math.abs(v)<=1-u+1e-12) &&
    anchor.every(v=>Math.abs(v-p.retainedGain)<=u+2e-12));
  const low=Math.max(direct[0],anchor[0]),high=Math.min(direct[1],anchor[1]);
  check(low<=high);
  near(p.allRatedOuterBounds[0],Math.max(-1,low-u));
  near(p.allRatedOuterBounds[1],Math.min(1,high+u));
  exact(c,['both','exactlyOne','neither','matchedPairs','mismatchedPairs',
    'matchedMinimum','mismatchedMinimum','difference']);
  check([c.both,c.exactlyOne,c.neither].every(count) && c.both+c.exactlyOne+c.neither===r.people &&
    c.matchedPairs===r.people && c.mismatchedPairs===r.people*(r.people-1));
  measure(c.matchedMinimum);measure(c.mismatchedMinimum);measure(c.difference,true);
  check(c.matchedMinimum.value<=Math.min(u,c.both/r.people)+1e-12);
  near(c.difference.value,c.matchedMinimum.value-c.mismatchedMinimum.value);
}

export function reconcileSleepCoverage(r,prior=telemetry){
  exact(r,[...Object.keys(fixed),'attribution','audit','bootstrap','channels','equalPersonGain','limits','lossRate',
    'microvoltLimits','netDeficitToCancel','patterns','pooledAgreement','rated','recurrence','retained',
    'stageResults','stages','totalVariation']);
  for(const k of Object.keys(fixed))check(r[k]===fixed[k]);
  for(const k of ['people','nights','attribution','license','doi','trailingSeconds'])check(r[k]===prior[k]);
  check(r.indexSha256===prior.index && r.transferProtocol===prior.plan &&
    typeof r.limits==='string' && r.limits.length>0 && Array.isArray(r.stageResults) &&
    JSON.stringify(r.stages)==='["W","1","2","3+4","R"]' && JSON.stringify(r.stages)===JSON.stringify(prior.stages) &&
    JSON.stringify(r.channels)==='["EEG Fpz-Cz","EEG Pz-Oz","EOG horizontal"]' &&
    JSON.stringify(r.microvoltLimits)==='[1,1000]');
  same(r.bootstrap,{draws:10000,unit:'intact participant pair',seed:824});
  same(r.audit,{epochs:45446,unknown:2672,movement:83,amplitude:2856});
  same(r.audit,prior.audit);
  check(r.rated===r.audit.epochs-r.audit.unknown-r.audit.movement && r.retained===r.rated-r.audit.amplitude);
  exact(r.patterns,['complete','rated']);
  const {complete,rated}=r.patterns;
  masks(complete,r.audit.epochs);masks(rated,r.rated);
  check(rated.masks[0]===r.retained && rated.both+rated.eegOnly+rated.eogOnly===r.audit.amplitude);
  for(const key of ['masks','low','high'])check(complete[key].every((v,i)=>v>=rated[key][i]));
  referenceRows(r,prior);
  personChecks(r,prior);
  return true;
}

const verified=new WeakSet();
function freeze(value){
  for(const v of Object.values(value))if(v && typeof v==='object')freeze(v);
  return Object.freeze(value);
}
export const coverageStages=Object.freeze(['all','W','1','2','3+4','R']);

export async function verifiedSleepCoverage(raw=sleepCoverageText,prior=telemetry){
  check(typeof raw==='string' && raw.length===9045);
  const source=JSON.stringify(prior);
  check(await sha256(raw)===sleepCoverageDigest && await sha256(source)===
    'c81aa28d770ee7938d62958d1fa573a834dbd890bfe15c82ccb60f142f31437e');
  const report=JSON.parse(raw);
  reconcileSleepCoverage(report,JSON.parse(source));
  verified.add(freeze(report));
  return report;
}

export function coverageScenario(report,stage='all',net=0){
  check(verified.has(report) && coverageStages.includes(stage));
  const group=stage==='all'?
    {rated:report.rated,retained:report.retained,excluded:report.audit.amplitude,
      agreement:report.pooledAgreement,lossRate:report.lossRate}:report.stageResults[report.stages.indexOf(stage)];
  check(Number.isSafeInteger(net) && Math.abs(net)<=group.excluded);
  const gain=group.agreement.gain;
  return {...group,net,hypotheticalGain:(gain.net+net)/group.rated,
    breakEven:Math.abs(gain.net)<=group.excluded?-gain.net:null};
}
