// Integrity checks for the amended TCIA IvyGAP-Radiomics analysis. No participant data.
import {ivygapAgreement} from './ivygap-agreement-evidence.mjs';
import {sha256} from './science.mjs';

export const ivygapAgreementDigest='0f71a5f67e04abd4910a5b20d9dd75482967385f0aa42275f4e2cb2d5972cc4f';

const fixed={
  schema:'cerebro-ivygap-agreement-v1',
  protocol:'f5d80446337e8d466f9af8196b93954700dc24af',
  stop:'6b0bdbb0ca884201f2e0ac0880a955da49516cf6',
  amendment:'07dccd71ab490e3b2c75d778e3a62370f6986054',
  collection:'IvyGAP-Radiomics',doi:'10.7937/9j41-7d44',descriptor:'10.1002/mp.14556',
  version:'2',released:'2023-04-23',license:'CC BY 3.0',
  policy:'https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/'
};
const digests={
  archive:'9a84f3f256877781b6641dc1f03262085104e6a268d17f69b8fb8f06f347564d',
  table:'c6a982ff8f43e83baf23fad27e3ac873b216dda47ea77da5638d5bac9f468ea3'
};
const method={primary:'ET',tolerance:.0001,maximumVolumeDifference:.10,diceBelow:.80,
  resamplingUnit:'person',draws:10000,seed:31047,wilsonZ:1.959963984540054};
const coverage={people:37,paired:31,unpaired:6,table:29,absent:2};
const regions=['ET','NET','ED','TC','WT'];
const ok=condition=>{if (!condition) throw Error('IvyGAP evidence is inconsistent with the amended release.');};
const near=(x,y)=>Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<1e-12;
const count=x=>Number.isSafeInteger(x) && x>=0;
const unit=x=>Number.isFinite(x) && x>=0 && x<=1;
const exact=(row,keys)=>ok(row && typeof row==='object' && !Array.isArray(row) &&
  Object.keys(row).length===keys.length && keys.every(key=>Object.hasOwn(row,key)));
const same=(row,template)=>ok(Object.entries(template).every(([key,value])=>row[key]===value));
const match=(row,template)=>{exact(row,Object.keys(template)); same(row,template);};

function interval(values) {
  ok(Array.isArray(values) && values.length===2 && unit(values[0]) && unit(values[1]) && values[0]<=values[1]);
}

function rate(row,total) {
  exact(row,['cases','total','value','wilson95']);
  ok(count(row.cases) && row.cases<=total && row.total===total);
  if(!total) return ok(row.value===null && row.wilson95===null);
  const p=row.cases/total,z=method.wilsonZ,q=z*z/total;
  const center=(p+q/2)/(1+q), margin=z*Math.sqrt((p*(1-p)+q/4)/total)/(1+q);
  interval(row.wilson95);
  ok(near(row.value,p) && near(row.wilson95[0],center-margin) && near(row.wilson95[1],center+margin));
}

function auditRegion(key,row) {
  const zero=['ET','TC','NET'].includes(key)?1:0,failed=key==='WT'?29:0;
  const n=coverage.table-zero-failed;
  if(failed) {
    exact(row,['status','counts']);
    ok(row.status==='withheld');
  } else {
    exact(row,['status','counts','roundingCorrections','means','residualBounds','joint','amongClose','volumeClose']);
    ok(row.status==='reported' && row.roundingCorrections===0 && count(row.volumeClose) && row.volumeClose<=n);
    rate(row.joint,n);
    rate(row.amongClose,row.volumeClose);
    ok(row.joint.cases===row.amongClose.cases);
    exact(row.means,['dice','loss','mismatch','residual']);
    for(const item of Object.values(row.means)) {
      exact(item,['value','bootstrap95']);
      interval(item.bootstrap95);
      ok(unit(item.value));
    }
    const {dice,loss,mismatch,residual}=row.means;
    ok(near(dice.value+loss.value,1) && near(loss.value,mismatch.value+residual.value));
    for(const i of [0,1]) ok(near(loss.bootstrap95[i],1-dice.bootstrap95[1-i]) &&
      loss.bootstrap95[i]>=residual.bootstrap95[i] && loss.bootstrap95[i]>=mismatch.bootstrap95[i]);
    interval(row.residualBounds);
    const sum=n*residual.value;
    ok(near(row.residualBounds[0],sum/coverage.paired) &&
       near(row.residualBounds[1],(sum+coverage.paired-n)/coverage.paired));
  }
  match(row.counts,{validated:n,zeroDice:zero,missing:0,undefined:0,failed});
}

export function reconcileIvygapAgreement(report=ivygapAgreement) {
  exact(report,[...Object.keys(fixed),'source','limits','digests','method','coverage','regions','contrast']);
  same(report,fixed);
  ok(typeof report.source==='string' && report.source.length && typeof report.limits==='string' && report.limits.length);
  match(report.digests,digests);
  match(report.method,method);
  match(report.coverage,coverage);
  match(report.contrast,{status:'withheld',reason:'All WT entries failed the Dice identity using precision and sensitivity.'});
  exact(report.regions,regions);
  for(const key of regions) auditRegion(key,report.regions[key]);
  return true;
}

export async function verifiedIvygapAgreement(input=ivygapAgreement) {
  const serialized=JSON.stringify(input),report=JSON.parse(serialized);
  reconcileIvygapAgreement(report);
  ok(await sha256(serialized)===ivygapAgreementDigest);
  return report;
}

export function ivygapRegion(report,key) {
  ok(regions.includes(key));
  reconcileIvygapAgreement(report);
  return report.regions[key];
}
