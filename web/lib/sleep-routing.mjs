import {sha256} from './science.mjs';
import {installedText} from './sleep-routing-evidence.mjs';

export const routingDigest='be979ff4de8e3cc8b81b275f3642fbd9aae23c9635320815a735240ef32fccf5';
const release={
  schema:'cerebro-sleep-routing-v1',
  planCommit:'f4889eb9cba72c05778dd5c12c81716210ca733d',
  indexSha256:'1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf',
  attribution:'Kemp B (2013), Sleep-EDF Expanded 1.0.0, PhysioNet',
  doi:'10.13026/C2X676',license:'ODC Attribution 1.0',
  python:'3.12.16',numpy:'2.3.5',node:'v24.24.0',
  people:22,nights:44,epochs:45446,tailSeconds:430,eegValues:272676000,
  zeroEnergy:2237,retained:43209,sumsChecked:272676,draws:10000,seed:714522
};
const pins={
  'docs/SLEEP-ROUTING-PLAN.md':'210d921b007b530205ab89a0a2bb02b9e116b337dcfec5962bcf248127a741d1',
  'scripts/sleep-routing-audit.mjs':'5fec2ec271335886cda41e70e85b0086f8b6e1e4ebb62af9197becd26b2db6d6',
  'scripts/sleep_routing.py':'1d97d0bb17417bb010de40ce64481c089bc709fca4b9702c89edafa5ae6f1b2a',
  'scripts/sleep_routing_scores.py':'832072fe35f93fb072eace50407ba1a5c28b769adb9029bd79c0be2002f7d2d6',
  'scripts/sleep_viewer_pairs.py':'d477c125136a8c416590a8a9471495e74982a7911ed8bda3e4660c723bcedb0a',
  'scripts/verify_edf_decoder.py':'32c7d39c72d0166969b4462066f171fee12ebc0810b1d3af43395861ce1e9ac7',
  'web/lib/telemetry-pairs.mjs':'06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1'
};
const margins=[0.05,0,0.2];
const outcomes=['correct','falseAlarms','missedSwaps','abstainUnchanged','abstainSwapped'];
const pairing=['bothCorrect','personalOnly','pooledOnly','neitherCorrect'];

function check(ok){
  if(!ok)throw Error('The sleep routing report failed its consistency checks.');
}
function keys(obj,names){
  check(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).length===names.length && names.every(k=>Object.hasOwn(obj,k)));
}
function counts(obj,names){
  keys(obj,names);
  check(names.every(k=>Number.isSafeInteger(obj[k]) && obj[k]>=0 && obj[k]<=release.people));
}
const points=total=>Number((100*total/release.people).toFixed(9));

function method(m){
  counts(m,outcomes);
  // An unchanged and an exchanged challenge are mirrors for each person.
  check(m.falseAlarms===m.missedSwaps && m.abstainUnchanged===m.abstainSwapped &&
    m.correct+m.falseAlarms+m.abstainUnchanged===release.people &&
    m.correct+m.missedSwaps+m.abstainSwapped===release.people);
}

function condition(c,index){
  keys(c,['direction','margin','paired','personal','pooled','differencePoints','intervalPoints']);
  check(c.direction===(index<3?'1to2':'2to1') && c.margin===margins[index%3]);
  method(c.personal);
  method(c.pooled);
  const p=c.paired;
  counts(p,pairing);
  check(p.bothCorrect+p.personalOnly+p.pooledOnly+p.neitherCorrect===release.people &&
    p.bothCorrect+p.personalOnly===c.personal.correct && p.bothCorrect+p.pooledOnly===c.pooled.correct &&
    c.differencePoints===points(p.personalOnly-p.pooledOnly));
  const interval=c.intervalPoints;
  if(index===0){
    // Frozen one-based ranks 250 and 9750 correspond to net counts -7 and
    // +4 here. The ordered participant decisions needed to resample are private.
    check(Array.isArray(interval) && interval.length===2 &&
      interval[0]===points(-7) && interval[1]===points(4) &&
      interval[0]<=c.differencePoints && c.differencePoints<=interval[1]);
  }else check(interval===null);
}

function increasingMargin(low,high){
  // Widening the abstention band can only remove previous decisions.
  for(const key of ['personal','pooled']){
    const a=low[key],b=high[key];
    check(a.correct>=b.correct && a.falseAlarms>=b.falseAlarms && a.abstainUnchanged<=b.abstainUnchanged);
  }
  const a=low.paired,b=high.paired;
  // New exclusive successes can only come from people formerly correct
  // under both rules. No one can leave the neither-correct cell.
  const gained=Math.max(0,b.personalOnly-a.personalOnly)+Math.max(0,b.pooledOnly-a.pooledOnly);
  check(a.bothCorrect-b.bothCorrect>=gained && a.neitherCorrect<=b.neitherCorrect);
}

function reconcile(r){
  keys(r,[...Object.keys(release),'sourcesSha256','lagSamples','comparisons']);
  keys(r.sourcesSha256,Object.keys(pins));
  for(const [k,v] of Object.entries(release))check(r[k]===v);
  for(const [k,v] of Object.entries(pins))check(r.sourcesSha256[k]===v);
  check(Array.isArray(r.lagSamples) && r.lagSamples.length===3 &&
    [1,10,50].every((lag,i)=>r.lagSamples[i]===lag));
  check(r.nights===2*r.people && r.retained+r.zeroEnergy===r.epochs && r.retained>=r.nights*100 &&
    r.eegValues===r.epochs*2*3000 && r.sumsChecked===r.epochs*2*r.lagSamples.length &&
    r.tailSeconds%10===0 && r.tailSeconds<=r.nights*20);
  const rows=r.comparisons;
  check(Array.isArray(rows) && rows.length===6);
  rows.forEach(condition);
  for(const start of [0,3]){
    increasingMargin(rows[start+1],rows[start]);
    increasingMargin(rows[start],rows[start+2]);
  }
  // Exchanging reference and target leaves both personal L1 costs unchanged.
  // The pooled template is rebuilt from the opposite slot and need not match.
  for(let i=0;i<3;i++){
    check(outcomes.every(k=>rows[i].personal[k]===rows[i+3].personal[k]));
  }
}

function freeze(obj){
  for(const v of Object.values(obj))if(v && typeof v==='object')freeze(v);
  return Object.freeze(obj);
}

export async function readSleepRouting(raw=installedText){
  check(typeof raw==='string' && raw.length>0 && raw.length<=8192);
  let report;
  try{report=JSON.parse(raw);}catch{check(false);}
  reconcile(report);
  if(raw.length!==4976 || await sha256(raw)!==routingDigest){
    throw Error('The sleep routing report does not match the released bytes.');
  }
  return Object.freeze({report:freeze(report),raw});
}
