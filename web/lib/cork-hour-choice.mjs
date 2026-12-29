// The aggregate can check bounds and denominators. It does not expose individual choices.
import {sha256} from './science.mjs';
import {corkContinuity} from './cork-continuity-evidence.mjs';
import {reconcileCorkContinuity,verifiedCorkContinuity} from './cork-continuity.mjs';
import {corkHourChoiceText} from './cork-hour-choice-evidence.mjs';

export const corkHourChoiceDigest='f4c7749abc5e792bea32353ba4ee92090540354b29caa9bacdb20d9b1a1d562a';
const fixed={
  schema:'cerebro-cork-hour-choice-v1',status:'reported',
  protocol:'25d09d7945c6e953eeee9411edddb7432c905e71',
  planSha256:'9484ff54b9c04561f29dcf14bd4ddf2e2d3f5bff4a147dc1d339c99920e8e3c5',
  codeSha256:'d25a65febd052469a78a8103f138f7d0dfd7a06bb92feaa8ddf8920dc5512759',
  parentEvidenceSha256:'ddab8130afe89cbfeb93e888630399814c8b9c4133fe44aeb9f4aa2177ff07a1',
  summariesSha256:'f203674b0df47f338bb15973b9568f7620e1e0e17267b87941f58b3035fd75f9'
};
const rules=['lower','uniform','upper'];
const require=pass=>{if(!pass) throw Error('Cork hour-choice verification failed.');};
const exact=(x,keys)=>require(x && typeof x==='object' && !Array.isArray(x) &&
  Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k)));
const same=(x,expected)=>require(Object.keys(expected).every(k=>x[k]===expected[k]));
const onGrid=(x,scale)=>Number.isFinite(x) && Math.abs(x)<=11 && Math.abs(x*scale-Math.round(x*scale))<1e-8;
const ordered=(a,b,c)=>a<=b && b<=c;

function interval(values,scale) {
  require(Array.isArray(values) && values.length===2 && values.every(x=>onGrid(x,scale)) && values[0]<=values[1]);
}

function probability(m) {
  const p=m.nonpositiveProbability;
  require(typeof p==='string' && /^(?:0|100|<0\.1|>99\.9|(?:0|[1-9]\d?)\.\d)%$/.test(p) && p!=='0.0%');
  require((p==='0%')===(m.lower.value>0) && (p==='100%')===(m.upper.value<=0));
  // Check implications of the inverse CDF allowing for rounding to a tenth of a percentage point.
  const rounded=p==='<0.1%'?0:p==='>99.9%'?100:Number(p.slice(0,-1));
  for(const [i,limit] of [2.5,97.5].entries()) require(m.choice95[i]>0 ? rounded<=limit : rounded>=limit);
}

function measurement(m,scale) {
  exact(m,[...rules,'choice95','nonpositiveProbability']);
  for(const key of rules) {
    // At most four hours on either side. Averaging adds divisors 1..4, whose LCM is 12.
    const d=key==='uniform'?scale*12:scale;
    exact(m[key],['value','bootstrap95']);
    require(onGrid(m[key].value,d));
    // Linear percentiles of 10,000 draws have interpolation weights in fortieths.
    interval(m[key].bootstrap95,d*40);
  }
  require(m.lower.value<m.uniform.value && m.uniform.value<m.upper.value);
  interval(m.choice95,scale);
  require(m.lower.value<=m.choice95[0] && m.choice95[1]<=m.upper.value);
  // The same resamples were used for all three rules.
  for(const index of [0,1])
    require(ordered(...rules.map(key=>m[key].bootstrap95[index])));
  probability(m);
}

export function reconcileCorkHourChoice(report,parent=corkContinuity) {
  reconcileCorkContinuity(parent);
  const credit=['source','version','doi','descriptor','license'];
  exact(report,[...Object.keys(fixed),...credit,'limits','method','parentProtocol','archiveSha256','coverage',
    'pairedPeople','selectedHours','selectedMinutes','observed','shuffled','allChoicesPositive',
    'positiveWithResampling','residualControlContrast']);
  same(report,fixed);
  for(const k of credit) require(report[k]===parent[k]);
  require(report.parentProtocol===parent.protocol && report.archiveSha256===parent.files['EDF_format.zip']
    && typeof report.limits==='string' && report.limits.length>0);
  exact(report.method,['bootstrap','selection','contrast','reference','control']);
  same(report.method,{selection:'One complete hour per side per infant, equal infant weights',
    contrast:'Grades 2–3 minus grade 1, adjacent quiet pairs per minute',
    reference:'Independent uniform choices within each side and infant',
    control:'Original single within-minute shuffle on the same complete hours'});
  exact(report.method.bootstrap,['draws','unit','seed','method']);
  same(report.method.bootstrap,{draws:10000,unit:'paired infant',seed:53170,method:'linear percentile'});
  exact(report.coverage,['people','hours','minutes']);
  same(report.coverage,parent.coverage.all);
  const n=report.pairedPeople,{paired,complete}=parent.sensitivity;
  require(n===16 && paired.status==='reported' && complete.status==='reported' &&
    paired.support.both===n && complete.support.both===n &&
    paired.support.grade1.hours===37 && paired.support.grade1.minutes===2212 &&
    paired.support.grades23.hours===28 && paired.support.grades23.minutes===1679 &&
    report.selectedHours===n*2 && report.selectedMinutes===report.selectedHours*60);
  measurement(report.observed,n*60);
  measurement(report.shuffled,n*60);
  const lower=report.observed.lower,[lo,hi]=report.shuffled.uniform.bootstrap95;
  require(report.allChoicesPositive===(lower.value>0) &&
    report.positiveWithResampling===(lower.value>0 && lower.bootstrap95[0]>0) &&
    report.residualControlContrast===(lo>0 || hi<0));
  return true;
}

export async function verifiedCorkHourChoice(raw=corkHourChoiceText,parent=corkContinuity) {
  require(typeof raw==='string' && raw.length<=8192);
  const [hash,previous]=await Promise.all([sha256(raw),verifiedCorkContinuity(parent)]);
  require(hash===corkHourChoiceDigest);
  const report=JSON.parse(raw);
  reconcileCorkHourChoice(report,previous);
  return report;
}

// Keep the full choice range and the two types of 95% interval explicitly separated.
export function corkHourComparison(report,view='choices',rule='lower') {
  require(['choices','infants'].includes(view) && rules.includes(rule));
  const result=key=>{
    const m=report[key];
    return view==='choices'?
      {value:m.uniform.value,choice95:m.choice95,range:[m.lower.value,m.upper.value],nonpositive:m.nonpositiveProbability}:
      {value:m[rule].value,bootstrap95:m[rule].bootstrap95};
  };
  return {observed:result('observed'),shuffled:result('shuffled')};
}
