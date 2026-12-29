import { residualEvidence } from './masked-residual-evidence.mjs';
import { evidence as controls } from './masked-controls-evidence.mjs';
import { sha256 } from './science.mjs';

export const residualDigest='37f99d58bea41687f6ae5a71a9f138d1ce0150aff7dec44ba5620db24f720d47';
const windows=['post','pre'],montages=['bipolar','original'];
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-10;
const ok=v=>{if(!v)throw Error('The masked EEG evidence does not reconcile with this release.');};
const mean=a=>a.reduce((u,v)=>u+v,0)/a.length;

function difference(row, estimate, people) {
  ok(near(row.mean,estimate)&&Array.isArray(row.bootstrap95)&&row.bootstrap95.length===2&&
    row.bootstrap95.every(Number.isFinite)&&row.bootstrap95[0]<=row.mean&&row.mean<=row.bootstrap95[1]);
  ok(Array.isArray(row.byFold)&&row.byFold.length===5&&row.byFold.every(Number.isFinite)&&near(mean(row.byFold),estimate));
  ok([row.improved,row.tied].every(n=>Number.isSafeInteger(n)&&n>=0)&&row.improved+row.tied<=people);
}

export function reconcileResidual(r=residualEvidence) {
  ok(r.schema==='cerebro-masked-residual-v1'&&r.primary==='post/bipolar/change'&&
    r.method.protocol==='be702f0a35293d9096c5936e15a459568f0b69f4'&&r.method.trainingSha256===controls.training&&
    r.binding==='5e1c2bafc5acaece910c358a57bcf25689e3dc0241a2b2c304ec1019bb63a160');
  ok(r.people===60&&r.trials===2692&&r.folds===5&&r.tasks===8&&r.draws===10000&&r.seed===24680&&
    r.method.epochs===20&&r.method.batch===512&&JSON.stringify(r.method.seeds)==='[311,571,809]'&&
    r.fits===r.folds*r.method.seeds.length*windows.length*montages.length);
  for(const window of windows)for(const montage of montages) {
    const row=r.results[window][montage],m=row.mse,reference=controls.windows[window][montage];
    ok(near(m.mean,reference.mean.mse)&&near(m.ridge,reference.aligned.mse)&&near(m.rotatedRidge,reference.rotated.mse));
    const seeds=r.method.seeds.map(s=>m['seed'+s]);
    ok([...seeds,m.combined,m.rotatedCombined].every(x=>Number.isFinite(x)&&x>=0)&&m.combined<=mean(seeds)+1e-12);
    ok(near(row.reduction,1-m.combined/m.ridge)&&row.maxReplayError>=0&&Number.isFinite(row.maxReplayError)&&row.maxReplayError<=5e-5);
    difference(row.change,m.combined-m.ridge,r.people);
    difference(row.rotatedChange,m.rotatedCombined-m.rotatedRidge,r.people);
  }
  return r;
}

export async function verifyResidual(r=residualEvidence) {
  const raw=JSON.stringify(r);
  const report=reconcileResidual(JSON.parse(raw));
  ok(await sha256(raw)===residualDigest);
  return report;
}

export function readCondition(report,window,montage,control){
  ok(windows.includes(window)&&montages.includes(montage)&&typeof control==='boolean');
  const r=report.results[window][montage];
  const paired=control?r.rotatedChange:r.change;
  const ridge=control?r.mse.rotatedRidge:r.mse.ridge;
  const combined=control?r.mse.rotatedCombined:r.mse.combined;
  const primary=window==='post'&&montage==='bipolar'&&!control;
  return {paired,primary,ridge,combined,reduction:1-combined/ridge,
    people:report.people,worse:report.people-paired.improved-paired.tied,
    meets:primary&&paired.bootstrap95[1]<0,
    direction:paired.bootstrap95[1]<0?'lower':paired.bootstrap95[0]>0?'higher':'uncertain'};
}
