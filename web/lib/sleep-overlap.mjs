// Scope decomposition and optional inspection of trusted, offline sleep reports.
import {evidence as sleep} from './sleep-evidence.mjs';
import {pairedErrors} from './paired-errors.mjs';

const keys=['eeg','combined','eog','progress'];
export const pairs={'combined-eeg':['eeg','combined'],'eeg-eog':['eog','eeg'],'eeg-progress':['progress','eeg']};
export const scopes=['full','sleepContext','outside'];
export const outcomes=['bothCorrect','corrected','lost','bothWrong'];
const metrics=['correctionRate','lossRate','pooledChange','personMeanChange'];
const check=ok=>{if(!ok)throw Error('The sleep pair counts do not agree with the study.');};
const count=x=>Number.isSafeInteger(x) && x>=0;
const close=(x,y)=>Number.isFinite(x) && Math.abs(x-y)<=1e-12;
const sum=values=>values.reduce((s,x)=>s+x,0);
function shape(row,names){
  check(row && typeof row==='object' && !Array.isArray(row) &&
    Object.keys(row).length===names.length && names.every(k=>Object.hasOwn(row,k)));
}
function list(xs,n) {
  check(Array.isArray(xs) && xs.length===n && Object.keys(xs).length===n &&
    Array.from({length:n},(_,i)=>Object.hasOwn(xs,i)).every(Boolean));
}

function outsideWake(key){
  const all=sleep.full.models[key].confusion, inside=sleep.sleepContext.models[key].confusion;
  const outside=all.map((r,i)=>r.map((v,j)=>v-inside[i][j]));
  check(outside.every((row,i)=>row.every(v=>count(v) && (i===0 || v===0))));
  check(sum(outside[0])===sleep.full.epochs-sleep.sleepContext.epochs);
  return outside[0];
}

export function windowBreakdown(a,b){
  check(keys.includes(a) && keys.includes(b) && a!==b);
  const compare=scope=>pairedErrors(sleep[scope].models[a].confusion,sleep[scope].models[b].confusion);
  const full=compare('full'), inside=compare('sleepContext');
  const [x,y]=[a,b].map(outsideWake);
  // The complement has only reference wake. Subtract each disjoint table
  // directly to avoid assigning observations to absent reference stages.
  const n=sum(x), lo=Math.max(0,x[0]+y[0]-n), hi=Math.min(x[0],y[0]);
  const outside={support:n,baseline:x[0],alternative:y[0],net:y[0]-x[0],
    bothCorrect:[lo,hi],corrected:[y[0]-hi,y[0]-lo],lost:[x[0]-hi,x[0]-lo],
    bothWrong:[n-x[0]-y[0]+lo,n-x[0]-y[0]+hi]};
  check(n===sum(y) && n>0 && full.net===inside.net+outside.net);
  const refined={},refinedWake={};
  for(const k of outcomes){
    refinedWake[k]=inside.rows[0][k].map((v,i)=>v+outside[k][i]);
    refined[k]=inside[k].map((v,i)=>v+outside[k][i]);
    check(refined[k][0]>=full[k][0] && refined[k][1]<=full[k][1]);
  }
  return {full,inside,outside,refined,refinedWake};
}

function checkedScope(item,bounds){
  shape(item,['people','windows','stages',...metrics]);
  check(count(item.people) && item.people>=2 && item.people<=sleep.participants);
  check(item.windows===sum(bounds.map(r=>r.support)));
  list(item.stages,5);
  const stages=item.stages.map((row,i)=>{
    shape(row,outcomes);
    const expected=bounds[i] ?? {support:0,baseline:0,alternative:0};
    const cells=outcomes.map(k=>row[k]);
    check(cells.every(count) && sum(cells)===expected.support &&
      row.bothCorrect+row.lost===expected.baseline && row.bothCorrect+row.corrected===expected.alternative);
    return Object.fromEntries(outcomes.map(k=>[k,row[k]]));
  });
  const result={people:item.people,windows:item.windows,stages};
  const corrected=sum(stages.map(row=>row.corrected))/item.windows;
  const lost=sum(stages.map(row=>row.lost))/item.windows;
  for(const [i,key] of metrics.entries()){
    const metric=item[key],low=i<2?0:-1;
    shape(metric,['value','bootstrap95']);
    list(metric.bootstrap95,2);
    const [lo,hi]=metric.bootstrap95;
    check([lo,hi,metric.value].every(v=>Number.isFinite(v)&&v>=low&&v<=1) && lo<=hi);
    if(i<3)check(close(metric.value,[corrected,lost,corrected-lost][i]));
    result[key]={value:metric.value,bootstrap95:[lo,hi]};
  }
  for(const [key,v] of [['correctionRate',corrected],['lossRate',lost]]){
    if(v===0 || v===1)check(result[key].bootstrap95.every(q=>close(q,v)));
  }
  for(const key of ['pooledChange','personMeanChange']){
    const r=result[key];
    if(!corrected)check(r.value<=0 && r.bootstrap95[1]<=0);
    if(!lost)check(r.value>=0 && r.bootstrap95[0]>=0);
  }
  return result;
}

// Validate all disjoint cells, not just the reported net improvement.
// Person-weighted intervals require the private cache to reproduce.
export function inspectSleepPairs(data) {
  const pins={schema:'cerbro-sleep-pairs-v1',protocol:sleep.protocol,featuresSha256:sleep.featuresSha256,
    attribution:sleep.attribution,doi:sleep.doi,license:sleep.license};
  shape(data,[...Object.keys(pins),'stages','bootstrap','scopes']);
  check(Object.keys(pins).every(k=>data[k]===pins[k]));
  list(data.stages,5);
  check(data.stages.every((s,i)=>s===sleep.stages[i]));
  shape(data.bootstrap,['unit','draws','seed']);
  check(data.bootstrap.unit==='participant' && data.bootstrap.draws===10000 && data.bootstrap.seed===818);
  shape(data.scopes,scopes);
  const verified={};
  for(const k of scopes){
    shape(data.scopes[k],Object.keys(pairs));
    verified[k]={};
  }
  for(const [key,methods] of Object.entries(pairs)){
    const {full,inside,outside}=windowBreakdown(...methods);
    for(const [i,scope] of scopes.entries())
      verified[scope][key]=checkedScope(data.scopes[scope][key],[full.rows,inside.rows,[outside]][i]);
    for(let i=0;i<5;i++)for(const cell of outcomes)
      check(verified.full[key].stages[i][cell]===verified.sleepContext[key].stages[i][cell]+
        verified.outside[key].stages[i][cell]);
  }
  for(const scope of scopes){
    const people=Object.values(verified[scope]).map(v=>v.people);
    check(new Set(people).size===1 && (scope!=='full' || people[0]===sleep.participants));
  }
  check(verified.sleepContext['combined-eeg'].people+verified.outside['combined-eeg'].people>=sleep.participants);
  return verified;
}
