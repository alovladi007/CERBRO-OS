import { nativeReport } from './routing-native-evidence.mjs';
import { sha256 } from './science.mjs';

export const nativeDigest='f9251ee547c6211c72fc3fc5e85d3c30f482e3507c2a962db54a3e1354d26799';
export const conditions=Object.freeze({
  fault:'Swap and delay · 1 µV noise', noisy:'Swap and delay · 5 µV noise',
  synchronous:'No routing error', differentRun:'Different recording',
  substitution:'One substituted signal', duplicate:'Two noisy copies of C4', identical:'Identical reference pair'
});
const runs=['08','03'];
const methods=['absolute','relative'];
const need=ok=>{if(!ok)throw Error('The routing report does not match the frozen comparison.');};
const count=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;

function methodCounts(row,scenario,p) {
  const invalid=({differentRun:10,substitution:1,duplicate:2,identical:2})[scenario]??0;
  const affected=scenario==='fault'||scenario==='noisy';
  for (const key of ['anyError','anyAbstention','fullyCorrect','anyIneligible']) need(count(row[key],p));
  for (const [field,total] of [['anyError','erroneousChannels'],['anyAbstention','unresolvedChannels'],['anyIneligible','ineligibleClaims']])
    need(count(row[total],10*row[field])&&row[total]>=row[field]);
  need(row.erroneousChannels+row.unresolvedChannels<=10*p&&row.ineligibleClaims<=row.erroneousChannels&&
    row.ineligibleClaims<=invalid*row.anyIneligible&&row.anyIneligible<=row.anyError&&row.fullyCorrect+row.anyError<=p);
  if(!invalid)need(row.fullyCorrect+row.anyAbstention<=p&&row.fullyCorrect+row.anyError+row.anyAbstention>=p);
  else need(row.fullyCorrect<=row.anyAbstention);
  if(invalid!==10) {
    const n=10-invalid-(affected?3:0);
    need(count(row.unaffectedComplete,p)&&row.fullyCorrect<=row.unaffectedComplete&&
      count(row.unaffectedCorrect,p*n)&&row.unaffectedCorrect>=n*row.unaffectedComplete&&
      row.unaffectedCorrect<=p*(n-1)+row.unaffectedComplete);
  }
  if(affected) {
    for(const key of ['swap','delay','unresolvedSwap','wrongSwap'])need(count(row[key],p));
    need(row.swap+row.unresolvedSwap<=p&&row.swap+row.wrongSwap<=p&&row.swap+row.unresolvedSwap+row.wrongSwap>=p&&
      row.fullyCorrect<=Math.min(row.swap,row.delay)&&row.wrongSwap<=row.anyError&&row.unresolvedSwap<=row.anyAbstention);
  }
}

function paired(row,field,p) {
  const q=row.paired[field];
  const counts=['both','neither','absoluteOnly','relativeOnly'].map(k=>q[k]);
  need(counts.every(x=>count(x,p))&&counts.reduce((a,b)=>a+b,0)===p);
  need(q.both+q.absoluteOnly===row.absolute[field]&&q.both+q.relativeOnly===row.relative[field]);
  need(Math.abs(q.changePP-100*(q.relativeOnly-q.absoluteOnly)/p)<1e-10);
  need(q.interval95.length===2&&q.interval95.every(x=>Number.isFinite(x)&&Math.abs(x)<=100)&&
    q.interval95[0]<=q.changePP&&q.changePP<=q.interval95[1]);
}

export function checkNative(report) {
  const {people:p,results:r}=report;
  need(report.schema==='cerebro-routing-native-v1'&&report.primary==='08/fault/swap'&&report.donor==='07'&&
    report.protocol==='81d5d6d3aaf3c977aa11aa40d8ca6a4be3af14ee'&&report.previousOutcome==='stopped-native-rate-mismatch');
  need(p===109&&report.peopleByRate['128']===3&&report.peopleByRate['160']===106&&
    report.recordings===3*p&&report.frames===2*7*p&&report.decisionsChecked===20*report.frames&&
    report.bootstrap.seed===87021&&report.bootstrap.draws===10000&&report.bootstrap.unit==='person'&&
    Math.abs(report.zeroUpper95-(1-.05**(1/p)))<1e-12);
  const scenarios=Object.keys(conditions);
  for(const task of runs)for(const name of scenarios) {
    const row=r[task][name];
    for(const method of methods)methodCounts(row[method],name,p);
    paired(row,'fullyCorrect',p);
    if(name==='fault'||name==='noisy')for(const f of ['swap','delay'])paired(row,f,p);
  }
  const checks={
    primaryLowerPositive:r['08'].fault.paired.swap.interval95[0]>0,
    repeatPositive:r['03'].fault.paired.swap.changePP>0,
    noMoreWrongChannels:runs.every(t=>r[t].fault.relative.erroneousChannels<=r[t].fault.absolute.erroneousChannels),
    cleanControls:runs.every(t=>scenarios.filter(k=>k!=='fault'&&k!=='noisy').every(k=>r[t][k].relative.anyError===0))
  };
  need(Object.entries(checks).every(([k,v])=>report.gates[k]===v)&&report.passed===Object.values(checks).every(Boolean));
  return report;
}

export async function readNative(raw=nativeReport) {
  need(typeof raw==='string'&&raw.length<=65536&&await sha256(raw)===nativeDigest);
  return {report:checkNative(JSON.parse(raw)),raw};
}
