// Secondary analysis of the same archived annotations. No observer-level arrays are shipped.
import {sha256} from './science.mjs';
import {neonatalAgreement} from './neonatal-agreement-evidence.mjs';
import {reconcileNeonatalAgreement} from './neonatal-agreement.mjs';
import {neonatalIntervalsText} from './neonatal-intervals-evidence.mjs';

export const neonatalIntervalDigest='24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7';
export const neonatalIntervalPlan='99a6221819458bdf0043dd00e12a71db26c49205';
const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const release=repo+'1e65858cd92c7244b051ee98a3f761a15ca8c170/docs/NEONATAL-INTERVAL-RESULTS.';
export const neonatalIntervalLinks=Object.freeze({
  plan:repo+neonatalIntervalPlan+'/docs/NEONATAL-INTERVAL-PLAN.md',
  paper:release+'md', aggregate:release+'json'
});
const code='a3ee929c865ce7d60784031a611078bf9ee7938c3b9440f5d826c5f581a7c48b';
const planHash='097fe737b69bc6abc3774cbf52ad5d4161ce00ff77eac653768468e88b839b67';
const priorHash='3a7c7ba1183041c551277e68d3c313c7fdac0b8cfc0a5a4c0c7703debf4c81d1';
const check=ok=>{if(!ok) throw Error('Inconsistent neonatal interval release.');};
const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
const near=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<1e-12;
const count=x=>Number.isSafeInteger(x)&&x>=0;
const keys=(obj,names)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===names.length&&names.every(k=>Object.hasOwn(obj,k)));
const freeze=x=>{
  if(x&&typeof x==='object') {
    Object.values(x).forEach(freeze);
    Object.freeze(x);
  }
  return x;
};

export const intervalRules=freeze({
  any:{name:'Any common second',fraction:'All three intervals must share at least one second.'},
  third:{name:'At least one third · primary',fraction:'All three intervals must share at least one third of their combined span.'},
  half:{name:'At least half',fraction:'All three intervals must share at least half of their combined span.'}
});
const rules=Object.keys(intervalRules);

function auditMean(mean,c,points=false) {
  keys(mean,['value','defined','undefined','bootstrap95']);
  const valid=x=>Number.isFinite(x)&&x>=(points?-100:0)&&x<=(points?100:1);
  const ci=mean.bootstrap95;
  check(mean.defined===c.activeRecordings&&mean.undefined===c.emptyRecordings&&valid(mean.value)&&
    Array.isArray(ci)&&ci.length===2&&ci.every(valid)&&ci[0]<=ci[1]);
}

export function reconcileNeonatalIntervals(r,prior=neonatalAgreement) {
  keys(r,['schema','protocol','priorProtocol','codeSha256','supportingSha256','runtime','source','version',
    'license','doi','descriptor','files','coverage','votes','rules','control','fragmentedIntervals','method',
    'bootstrap','checks','limits']);
  reconcileNeonatalAgreement(prior);
  check(r.schema==='cerebro-neonatal-intervals-v1'&&r.protocol===neonatalIntervalPlan&&
    r.priorProtocol===prior.protocol&&r.codeSha256===code&&
    r.supportingSha256['docs/NEONATAL-INTERVAL-PLAN.md']===planHash&&
    r.supportingSha256['web/lib/neonatal-agreement-evidence.mjs']===priorHash);
  for(const key of ['source','version','license','doi','descriptor','files','votes']) check(same(r[key],prior[key]));
  const {coverage:c,bootstrap:b,checks:g,method:m}=r;
  keys(c,[...Object.keys(prior.coverage),'activeRecordings','emptyRecordings','positiveIntervals',
    'positiveRatings','unanimousPositiveSeconds']);
  for(const key of Object.keys(prior.coverage)) check(same(c[key],prior.coverage[key]));
  check(c.activeRecordings===prior.means.positiveAgreement.defined&&c.emptyRecordings===prior.means.positiveAgreement.undefined&&
    c.activeRecordings===57&&c.activeRecordings+c.emptyRecordings===c.recordings&&
    c.unanimousPositiveSeconds===r.votes[3]&&c.positiveRatings===r.votes.reduce((s,x,i)=>s+i*x,0)&&
    count(c.positiveIntervals)&&c.positiveIntervals>=c.activeRecordings&&c.positiveIntervals<=c.positiveRatings);
  check(b.seed===79037&&b.draws===10000&&b.unit==='recording'&&b.paired===true&&b.method==='linear'&&
    same(b.percentiles,[2.5,97.5])&&m.primary==='third'&&m.eligibility.any==='I > 0'&&
    m.eligibility.third==='3I >= U'&&m.eligibility.half==='2I >= U');
  check(g.identicalProcesses===2&&g.generatedControls===9&&g.reconciledPairTables===3&&
    g.relabelings===6&&g.multiplicityTolerance===1e-14&&r.runtime.numericalThreads===1&&
    ['correctedObserverA','fragmentationByTimeGrid','indicesAndGreedyCardinality','reversalByTimeGrid',
      'sweepAndTimeGrid','uniqueObserverAlignment','verifiedBeforeAndAfter'].every(key=>g[key]===true));

  keys(r.rules,rules);
  let previous;
  for(const key of rules) {
    const s=r.rules[key], mean=s.recordingMean;
    const fields=['positiveIntervals','eligibleCandidates','matchedTrios','matchedIntervals','unmatchedIntervals'];
    keys(s,[...fields,'recordingMean','pooledFraction',...(key==='third'?
      ['fractionOfUnanimousTime','selectedCommonSeconds','unmatchedBreakdown']:[])]);
    check(fields.every(k=>count(s[k]))&&s.positiveIntervals===c.positiveIntervals&&
      s.eligibleCandidates<=c.unanimousPositiveSeconds&&s.matchedTrios<=s.eligibleCandidates&&
      (s.eligibleCandidates===0)===(s.matchedTrios===0)&&s.matchedIntervals===3*s.matchedTrios&&
      s.matchedIntervals+s.unmatchedIntervals===s.positiveIntervals&&near(s.pooledFraction,s.matchedIntervals/s.positiveIntervals));
    auditMean(mean,c);
    // All thresholds use the same records and resampling indices, so both quantiles must be ordered.
    if(previous) check(s.eligibleCandidates<=previous.eligibleCandidates&&s.matchedTrios<=previous.matchedTrios&&
      mean.value<=previous.recordingMean.value&&mean.bootstrap95.every((v,i)=>v<=previous.recordingMean.bootstrap95[i]));
    previous=s;
  }
  const primary=r.rules.third;
  check(primary.unmatchedBreakdown===null&&count(primary.selectedCommonSeconds)&&
    primary.selectedCommonSeconds>=primary.matchedTrios&&primary.selectedCommonSeconds<=c.unanimousPositiveSeconds&&
    near(primary.fractionOfUnanimousTime,primary.selectedCommonSeconds/c.unanimousPositiveSeconds)&&
    count(r.fragmentedIntervals)&&r.fragmentedIntervals>=5&&r.fragmentedIntervals<=c.positiveIntervals);
  keys(r.control,['recordingMean','differencePoints']);
  auditMean(r.control.recordingMean,c);
  auditMean(r.control.differencePoints,c,true);
  check(near(r.control.differencePoints.value,100*(primary.recordingMean.value-r.control.recordingMean.value)));
  return true;
}

export async function verifiedNeonatalIntervals(prior=neonatalAgreement,text=neonatalIntervalsText) {
  check(typeof text==='string'&&text.length<=32768);
  const report=JSON.parse(text);
  reconcileNeonatalIntervals(report,prior);
  check(await sha256(text)===neonatalIntervalDigest);
  return freeze(report);
}

export function intervalSelection(report,rule) {
  check(typeof rule==='string'&&rules.includes(rule));
  // The generated example in the protocol has two equal four-second intersections in nine seconds.
  // Both require the same long interval, so only one trio can be assigned.
  const eligible=rule==='any'||(rule==='third'?3:2)*4>=9;
  return freeze({rule,...intervalRules[rule],result:structuredClone(report.rules[rule]),
    example:{candidates:eligible?2:0,trios:eligible?1:0,matched:eligible?3:0,total:5}});
}

export {neonatalIntervalsText};
