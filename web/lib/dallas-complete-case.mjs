// Two aggregate reports only. All scenarios operate on the issued cohort and each endpoint's own mask.
import {sha256} from './science.mjs';
import {dallasDigest, verifiedDallas} from './dallas-forecast.mjs';
import {dallasCompleteCaseText} from './dallas-complete-case-evidence.mjs';

export const dallasCompleteCaseDigest='f7f38ee747f43f19625bdaf347e848f2eaf8bd46c7c4d276db4afb6dc9efc016';
const plan='e3a4ed0a35194f2de595093acdf1dc7f863955a8';
const release='https://github.com/alovladi007/CERBRO-OS/blob/2f63fa693e0e43ff8e03b0f192b864b368c40437/';
export const dallasCompleteCaseLinks=Object.freeze({
  plan:release+'docs/DALLAS-COMPLETE-CASE-PLAN.md',
  paper:release+'docs/DALLAS-COMPLETE-CASE-RESULTS.md',
  aggregate:release+'docs/DALLAS-COMPLETE-CASE-RESULTS.json'
});
const check=ok=>{if(!ok) throw Error('Inconsistent Dallas sensitivity or assumption.');};
const near=(a,b,tolerance=1e-8)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance;
const pair=x=>Array.isArray(x)&&x.length===2&&x.every(Number.isFinite)&&x[0]<=x[1];
const fields=(object,keys)=>check(object&&typeof object==='object'&&!Array.isArray(object)&&
  Object.keys(object).length===keys.length&&keys.every(k=>Object.hasOwn(object,k)));
const onGrid=(value,grid)=>near(value/grid,Math.round(value/grid));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const freeze=obj=>{
  if(obj&&typeof obj==='object') {
    Object.values(obj).forEach(freeze);
    Object.freeze(obj);
  }
  return obj;
};

// Interpolate from the observed contribution to an original bound. Rounding the missing
// envelope to four decimals first could send an extreme assumption beyond that bound.
export function dallasScenario({observed,missing,publishedDifference,publishedBounds},percent) {
  check(Number.isSafeInteger(observed)&&observed>0&&Number.isSafeInteger(missing)&&missing>0&&
    Number.isInteger(percent)&&percent>=-100&&percent<=100&&pair(publishedBounds));
  const issued=observed+missing;
  const center=observed*publishedDifference/issued;
  const [low,high]=publishedBounds;
  check(Number.isFinite(publishedDifference)&&Number.isSafeInteger(issued)&&near((low+high)/2,center));
  const end=percent<0?low:high;
  const overall=Math.abs(percent)===100?end:center+Math.abs(percent)/100*(end-center);
  const assumption=(overall-center)*issued/missing;
  check(Number.isFinite(assumption)&&near(overall,(observed*publishedDifference+missing*assumption)/issued));
  return Object.freeze({overall,assumption,percent});
}

function reconcileEndpoint(row,original,issued,key) {
  fields(row,['unit','observed','missing','grid','commonRange','commonCI95','shiftRange','shiftCI95',
    'publishedDifference','publishedBounds','tipping']);
  const {grid,observed,missing,commonRange:range,publishedDifference:delta,publishedBounds:bounds,tipping:t}=row;
  const source=original.outcomes[key];
  const joint=source.contrasts.filter(x=>x.left==='bothMeasures'&&x.right==='persistence');
  check(joint.length===1&&delta===joint[0].delta&&same(bounds,joint[0].fullGroupBounds));
  check(source.issued===issued&&observed===source.observed&&missing===source.missing&&observed+missing===issued&&
    row.unit===original.design.units[key]&&grid===(key==='C'?0.05:0.01));
  for(const interval of [range,row.commonCI95,row.shiftRange,row.shiftCI95])
    check(pair(interval)&&interval.every(x=>onGrid(x,grid)));
  check(near(range[1]-range[0],grid));
  const shift=range.map(x=>(x-delta)/grid);
  check(near(row.shiftRange[0],Math.floor(shift[0])*grid)&&near(row.shiftRange[1],Math.ceil(shift[1])*grid));

  fields(t,['averageAtTie','missingEnvelope','status','zeroWidth']);
  const tolerance=0.00005+1e-8;
  check(t.zeroWidth===false&&t.status==='reversal-inside-envelope'&&bounds[0]<0&&bounds[1]>0&&
    pair(t.missingEnvelope)&&[t.averageAtTie,...t.missingEnvelope].every(v=>onGrid(v,0.0001))&&
    near(t.averageAtTie,-delta*observed/missing,tolerance));
  for(const [i,p] of [-100,100].entries())
    check(near(t.missingEnvelope[i],dallasScenario(row,p).assumption,tolerance));
}

export function reconcileDallasCompleteCase(report,original) {
  fields(report,['schema','protocol','baseline','codeSha256','software','source','design','issued','common',
    'outcomes','precision','limits']);
  const {source:s,design:d,baseline:b,issued,common,protocol:p}=report;
  check(report.schema==='cerebro.dallas-complete-case.v1'&&p.revision===plan&&
    p.sha256==='53d54271b1d11f99b7473725447de2225f420b6556189e42f8bbc31b2e5d592d'&&
    b.sha256===dallasDigest&&b.revision==='4893b47a9a96ae1e6354cffa160512b7d7e9d3c7'&&
    same(b.protocols,original.protocols)&&same(b.codeSha256,original.codeSha256)&&same(report.software,original.software));
  check(s.license==='CC0-1.0'&&s.originalLinkedForecasts===original.originalCheck.linkedForecasts&&
    s.verifiedObjects===9&&s.verifiedObjects===Object.keys(original.source.verifiedObjects).length&&
    ['original','correction','study','citation','license'].every(k=>same(s[k],original.source[k])));
  const r=d.bootstrap;
  check(d.left==='bothMeasures'&&d.right==='persistence'&&d.direction==='negative favors both measures'&&
    d.development===154&&d.development===original.allocation.development.eligible&&
    d.horizonYears===original.design.horizonYears&&d.penalty===original.design.penalty&&
    r.draws===5000&&r.independentlyCheckedRefits===10&&r.rng==='PCG64'&&r.seed===4856003&&
    r.unit==='participant'&&r.refit===true&&r.pairedAcrossOutcomes===true&&r.interpolation==='linear'&&
    same(r.percentiles,[2.5,97.5]));
  check(issued===108&&issued===original.allocation.evaluation.eligible&&common===67&&
    common===original.coverage.evaluationEligibleW3.bothUsable);
  fields(report.outcomes,['C','H']);
  for(const key of ['C','H']) reconcileEndpoint(report.outcomes[key],original,issued,key);
  return report;
}

export async function verifiedDallasCompleteCase(text=dallasCompleteCaseText,originalText) {
  check(typeof text==='string'&&await sha256(text)===dallasCompleteCaseDigest);
  const prior=await verifiedDallas(originalText);
  const report=freeze(reconcileDallasCompleteCase(JSON.parse(text),prior.report));
  const review=key=>{
    check(key==='C'||key==='H');
    const outcome=report.outcomes[key];
    return Object.freeze({key,issued:report.issued,common:report.common,outcome,
      scenario:percent=>dallasScenario(outcome,percent)});
  };
  return Object.freeze({text,report,review});
}
