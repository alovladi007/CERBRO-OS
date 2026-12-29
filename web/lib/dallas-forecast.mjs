// Aggregate-only Dallas Lifespan Brain Study reader. No workbook access or fitting in the browser.
import { sha256 } from './science.mjs';
import { dallasReportText } from './dallas-forecast-evidence.mjs';

const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const plan='1838748aa98205268cb2b267272062dc2636ee05';
const amendment='ab97b0eda5ca8f45fa85d56f82ad9898014858f3';
const publication='4893b47a9a96ae1e6354cffa160512b7d7e9d3c7';
const dataset='https://openneuro.org/datasets/ds004856/versions/';
export const dallasDigest='e82970d0bd0c74d61c24e15516099133ed556fa44609c159e953d913a1e4aff5';
export const dallasLinks=Object.freeze({
  plan:repo+plan+'/docs/DALLAS-FORECAST-PLAN.md',
  amendment:repo+amendment+'/docs/DALLAS-FORECAST-AMENDMENT.md',
  results:repo+publication+'/docs/DALLAS-FORECAST-RESULTS.md',
  report:repo+publication+'/docs/DALLAS-FORECAST-RESULTS.json',
  code:repo+publication+'/scripts/dallas_forecast.py',
  original:dataset+'1.3.0', corrected:dataset+'1.2.0',
  paper:'https://doi.org/10.1038/s41597-025-04847-7',
  license:'https://creativecommons.org/publicdomain/zero/1.0/'
});

export const dallasOutcomes=Object.freeze({C:'Delayed recall',H:'Hippocampal volume'});
export const dallasComparisons=Object.freeze({
  addition:'Both vs one measure', joint:'Both vs persistence', single:'One vs persistence',
  group:'Group slope vs persistence', personal:'Personal slope vs persistence'
});
const indices={addition:4,joint:3,single:2,group:1,personal:0};
const rules=['persistence','personalSlope','groupSlope','sameMeasure','bothMeasures'];
const check=ok=>{if(!ok) throw new Error('Inconsistent Dallas report or selection.');};
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8;
const count=n=>Number.isInteger(n)&&n>=0;
const total=obj=>Object.values(obj).reduce((a,b)=>a+b,0);
const keys=(obj,expected)=>Object.keys(obj).length===expected.length && expected.every(k=>Object.hasOwn(obj,k));
const ordered=pair=>Array.isArray(pair)&&pair.length===2&&pair.every(Number.isFinite)&&pair[0]<=pair[1];

function checkCoverage(row,expected) {
  const allowed=['usable','unavailable','nonreturn','uncertain','conflict','invalid','missingBaseline'];
  for(const m of [row.C,row.H]) {
    check(keys(m,allowed)&&Object.values(m).every(count)&&total(m)===expected &&
      m.uncertain+m.invalid+m.missingBaseline+m.conflict===0);
  }
  check(count(row.reportedReturnFlagsDiffer)&&row.reportedReturnFlagsDiffer<=expected&&
    count(row.bothUsable)&&row.bothUsable<=Math.min(row.C.usable,row.H.usable)&&
    row.C.usable+row.H.usable-row.bothUsable<=expected);
}

function checkOutcome(outcome,observed,issued) {
  check(outcome.status==='scored'&&outcome.issued===issued&&outcome.observed===observed&&observed>=25&&
    outcome.observedWithInterval===observed&&outcome.missing===issued-observed&&outcome.missing>=10&&
    Number.isFinite(outcome.medianYears)&&outcome.medianYears>0&&
    [outcome.wave2Means.observed,outcome.wave2Means.missing].every(Number.isFinite));
  check(keys(outcome.rules,rules)&&outcome.contrasts.length===5);
  for(const row of Object.values(outcome.rules)) {
    check(Number.isFinite(row.mae)&&Number.isFinite(row.signedError)&&row.mae+1e-8>=Math.abs(row.signedError)&&
      ordered(row.ci95)&&row.ci95[0]>=0);
  }
  outcome.contrasts.forEach(({left,right,delta,ci95,fullGroupBounds:bounds},i)=>{
    check(left===rules[Math.min(i+1,4)]&&right===rules[i===4?3:0]&&
      near(delta,outcome.rules[left].mae-outcome.rules[right].mae)&&ordered(ci95)&&ordered(bounds)&&
      near((bounds[0]+bounds[1])/2,delta*observed/issued));
  });
}

export function reconcileDallas(report) {
  const {allocation:a,coverage:c,source:s,design:d,originalCheck:f,protocols:p}=report;
  check(report.schema==='cerebro.dallas-forward.v1'&&s.license==='CC0-1.0'&&
    s.original.doi==='10.18112/openneuro.ds004856.v1.3.0'&&s.correction.doi==='10.18112/openneuro.ds004856.v1.2.0'&&
    s.original.revision==='077d0a4e4f32b7c18e3628893a96708ef24e1178'&&
    s.correction.revision==='27484dafb59c66bd625932d4ca5299cda0c54b68'&&
    p['DALLAS-FORECAST-PLAN.md'].revision===plan&&p['DALLAS-FORECAST-AMENDMENT.md'].revision===amendment);
  check(f.linkedForecasts==='blocked'&&f.required==='HopDelayRcll15'&&
    keys(f.matchingHeaders,[1,2,3].map(w=>'WorkingMemory_W'+w))&&Object.values(f.matchingHeaders).every(n=>n===0));
  check(s.verifiedObjects['derivatives/cognition/Construct4_EpisodicMemory.xlsx'].sha256===
    '6760fa7b5901e9ba931755b47a7c75b806dc607f1de19b8275a9c6e791953bec'&&
    s.verifiedObjects['1.2.0-Construct4_EpisodicMemory.xlsx'].sha256===
    '55c5ed9a82b56c2184b3117cc9f9f60de763473c7b86aa29fe977c5cf44715e2');
  check(a.roster===464&&a.development.assigned===Math.floor(.6*a.roster)&&
    a.evaluation.assigned+a.development.assigned===a.roster&&a.development.eligible>=40);
  for(const g of [a.development,a.evaluation]) check(Object.values(g).every(count)&&
      g.eligible+g.ageOrInterval+g.incompleteMeasures===g.assigned);
  check(d.horizonYears===4.5&&d.drawsPerOutcome===5000&&d.penalty===10&&d.rng==='PCG64'&&
    d.seeds.C===4856001&&d.seeds.H===4856002&&d.units.C==='words'&&
    d.units.H==='parts per thousand of baseline intracranial volume');
  for(const wave of [1,2,3]) {
    checkCoverage(c['wave'+wave],a.roster);
    for(const prefix of ['SubcorticalVolume','Episodic Memory',...(wave===1?['GlobalVariables']:[])]) {
      const sheet=report.inventory[prefix+'-W'+wave];
      check(sheet.rows===a.roster&&sheet.unmatchedRoster===0&&sheet.unmatchedWorkbook===0&&
        (prefix!=='Episodic Memory'||sheet.fields.includes(f.required)));
    }
  }
  checkCoverage(c.developmentEligibleW3,a.development.eligible);
  checkCoverage(c.evaluationEligibleW3,a.evaluation.eligible);
  for(const key of Object.keys(dallasOutcomes)) {
    check(Number.isFinite(report.pointCheckMaxError[key])&&report.pointCheckMaxError[key]>=0&&report.pointCheckMaxError[key]<1e-9);
    checkOutcome(report.outcomes[key],c.evaluationEligibleW3[key].usable,a.evaluation.eligible);
    for(const status of ['usable','unavailable','nonreturn']) {
      check(c.evaluationEligibleW3[key][status]+c.developmentEligibleW3[key][status]<=c.wave3[key][status]);
    }
  }
  return report;
}

function freeze(obj) {
  if(obj && typeof obj==='object') {
    Object.values(obj).forEach(freeze);
    Object.freeze(obj);
  }
  return obj;
}

function review(report,key,choice) {
  check(typeof key==='string'&&Object.hasOwn(dallasOutcomes,key)&&typeof choice==='string'&&Object.hasOwn(indices,choice));
  const outcome=report.outcomes[key], contrast=outcome.contrasts[indices[choice]];
  const labels={persistence:'Persistence',personalSlope:'Personal slope',groupSlope:'Group slope',
    sameMeasure:key==='C'?'Age and recall':'Age and MRI',bothMeasures:'Age, recall and MRI'};
  return {key,choice,outcome,contrast,labels,unit:report.design.units[key],
    support:report.coverage.evaluationEligibleW3[key],coverage:report.coverage,
    rules:rules.map(name=>({name,label:labels[name],...outcome.rules[name]}))};
}

function makeCsv(report) {
  const header='dataset,roster_release,recall_release,report_sha256,outcome,unit,issued,observed,missing,left_rule,right_rule,left_mae,right_mae,delta,bootstrap_95_lo,bootstrap_95_hi,full_group_lo,full_group_hi';
  const data=[header];
  for(const [key,out] of Object.entries(report.outcomes)) {
    for(const row of out.contrasts) data.push(['ds004856','1.3.0','1.2.0',dallasDigest,key,report.design.units[key],
      out.issued,out.observed,out.missing,row.left,row.right,out.rules[row.left].mae,out.rules[row.right].mae,
      row.delta,...row.ci95,...row.fullGroupBounds].join(','));
  }
  return [...data,''].join('\r\n');
}

export async function verifiedDallas(text=dallasReportText) {
  check(typeof text==='string'&&await sha256(text)===dallasDigest);
  const report=freeze(reconcileDallas(JSON.parse(text)));
  return Object.freeze({text,report,csv:()=>makeCsv(report),
    review:(key='C',choice='addition')=>review(report,key,choice)});
}
