// Public tables allow independent arithmetic checks. Person-level inputs remain private.
import { transitions } from './sleep-transitions-evidence.mjs';
import { telemetry } from './sleep-telemetry-evidence.mjs';
import { sha256 } from './science.mjs';

export const transitionVersion='cerebro-sleep-transitions-v1';
export const digest='6b1467ec0547a35661a279cb71ee4cdc848b0d1a4c4587e5c65f51996de9b185';
const groups=['change','stable','unpaired'];
const methods=['eeg','combined'];
const labels=['bothCorrect','corrected','lost','bothWrong'];
const positions=[0,1,2,3,4];
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const valid=(x,n)=>Array.isArray(x)&&x.length===n;
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=39835;
const check=v=>{if(!v)throw Error('Inconsistent Sleep Telemetry results. Reload a complete release.');};

export function pooledErrors(pair){
  check(valid(pair,4)&&pair.every(count));
  const [bothCorrect,corrected,lost,bothWrong]=pair,epochs=sum(pair);
  check(count(epochs));
  return {epochs,bothCorrect,corrected,lost,bothWrong,
    eegErrors:corrected+bothWrong,combinedErrors:lost+bothWrong,
    eegRate:epochs?(corrected+bothWrong)/epochs:null,combinedRate:epochs?(lost+bothWrong)/epochs:null,
    netGain:epochs?(corrected-lost)/epochs:null};
}

export function reconcileTransitions(r=transitions,ref=telemetry){
  check(r.schema===transitionVersion&&r.parent===ref.plan&&r.features===ref.sourceFeatures&&r.index===ref.index);
  check(r.people===ref.people&&r.nights===ref.nights&&r.checks.nights===ref.nights&&r.checks.epochs===ref.audit.epochs&&
    r.checks.trailingSeconds===ref.trailingSeconds&&r.epochs===ref.audit.epochs-ref.audit.movement-ref.audit.unknown-ref.audit.amplitude);
  check(JSON.stringify(r.order)===JSON.stringify(labels)&&JSON.stringify(r.stages)===JSON.stringify(ref.stages));
  check(valid(r.transitions,5)&&r.transitions.every(row=>valid(row,5)&&row.every(a=>valid(a,4)&&a.every(count))));
  const totals=Object.fromEntries(groups.map(key=>{
    const g=r.groups[key], metrics=pooledErrors(labels.map(k=>g.paired[k]));
    check(g.epochs===metrics.epochs);
    for(const k of methods) {
      const m=g.confusion[k];
      check(valid(m,5)&&m.every(row=>valid(row,5)&&row.every(count))&&sum(m.flat())===g.epochs);
      check(g.epochs-sum(positions.map(i=>m[i][i]))===metrics[k+'Errors']);
    }
    return [key,metrics];
  }));
  check(sum(groups.map(k=>totals[k].epochs))===r.epochs);
  const full=ref.scopes.full;
  const pairedByStage={};
  for(const k of ['stable','change']){
    const pairs=positions.map(j=>labels.map((_,b)=>sum(positions.filter(i=>(i===j)===(k==='stable')).map(i=>r.transitions[i][j][b]))));
    labels.forEach((key,b)=>check(sum(pairs.map(a=>a[b]))===totals[k][key]));
    pairedByStage[k]=pairs;
  }
  pairedByStage.unpaired=positions.map(j=>labels.map((key,b)=>full.paired.stages[j][key]-
    pairedByStage.stable[j][b]-pairedByStage.change[j][b]));
  for(const k of groups){
    const g=r.groups[k], pairs=pairedByStage[k];
    labels.forEach((key,b)=>check(sum(pairs.map(a=>a[b]))===g.paired[key]));
    for(const j of positions){
      const scores=pooledErrors(pairs[j]);
      for(const method of methods) {
        const row=g.confusion[method][j];
        check(scores.epochs===sum(row)&&scores.epochs-row[j]===scores[method+'Errors']);
      }
    }
  }
  for(const method of methods)for(const i of positions)for(const j of positions){
    check(sum(groups.map(k=>r.groups[k].confusion[method][i][j]))===full.models[method].confusion[i][j]);
  }
  const {change,stable,changeMinusStable}=r.effects;
  check(Math.abs(change.value-stable.value-changeMinusStable.value)<1e-12&&
    r.bootstrap.unit==='participant'&&r.bootstrap.draws===10000&&r.bootstrap.seed===819);
  for(const [effect,max] of [[change,1],[stable,1],[changeMinusStable,2]]) {
    check(valid(effect.bootstrap95,2)&&[effect.value,...effect.bootstrap95].every(x=>Number.isFinite(x)&&Math.abs(x)<=max));
    check(effect.bootstrap95[0]<=effect.bootstrap95[1]);
  }
  return {totals,pairedByStage};
}

export async function verifiedTransitions(r=transitions) {
  const serialized=JSON.stringify(r);
  const report=JSON.parse(serialized);
  const audit=reconcileTransitions(report);
  check(await sha256(serialized)===digest);
  return {report,...audit};
}

export function transitionCell(report,from,to){
  check(positions.includes(from)&&positions.includes(to));
  return {from:report.stages[from],to:report.stages[to],...pooledErrors(report.transitions[from][to])};
}
