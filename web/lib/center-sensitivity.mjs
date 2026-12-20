// Sensitivity of fixed cross-center predictions to the evaluation population.
// Omitting a center from the summary does not retrain the other folds.
import {evidence} from './connectome-evidence.mjs';

const keys=['64Ch1_5T','64Ch3T','64Ch7T','256Ch3T'];
const fields=['mse','baseline','wrong','correlation','baselineCorrelation'];
const close=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<1e-12;
const sum=xs=>xs.reduce((a,b)=>a+b,0);
function check(ok) { if(!ok)throw Error('Inconsistent held-center evidence'); }

export function pool(rows,weights) {
  check(Array.isArray(rows)&&rows.length===4&&Array.isArray(weights)&&weights.length===4);
  check(Array.from(weights).every(w=>Number.isFinite(w)&&w>=0));
  const total=sum(weights);
  check(total>0 && Number.isFinite(total));
  const normalized=weights.map(w=>w/total);
  const result={};
  for(const field of fields) {
    for(const row of rows) {
      check(Number.isFinite(row[field]));
      if (field.toLowerCase().includes('correlation')) check(Math.abs(row[field])<=1);
      else check(field==='mse'?row[field]>=0:row[field]>0);
    }
    result[field]=sum(rows.map((row,i)=>row[field]*normalized[i]));
  }
  result.gain=1-result.mse/result.baseline;
  result.pairingGain=1-result.mse/result.wrong;
  check(Object.values(result).every(Number.isFinite));
  return {...result,weights:normalized};
}

export function checkCenters(result) {
  const summary=pool(result.sites,[1,1,1,1]);
  for(const key of [...fields,'gain','pairingGain'])check(close(result.overall[key],summary[key]));
  for(const r of result.sites) {
    check(close(r.gain,1-r.mse/r.baseline)&&close(r.pairingGain,1-r.mse/r.wrong));
  }
  return summary;
}

export function centerReport(study,measure,direction,weight='centers',input=evidence) {
  check(Object.hasOwn(input.studies,study) && ['forward','reverse'].includes(direction));
  const s=input.studies[study];
  check(Object.hasOwn(s.measures,measure) && ['centers','people'].includes(weight));
  const result=s.measures[measure][direction];
  const sizes=keys.map(k=>input.sites[k]);
  check(Object.keys(input.sites).length===4 && sizes.every(n=>Number.isSafeInteger(n)&&n>0) &&
    sum(sizes)===input.participants);
  const centers=checkCenters(result);
  const people=pool(result.sites,sizes);
  const chosen=weight==='people'?people:centers;
  const selected=weight==='people'?sizes:[1,1,1,1];
  const leaveOut=keys.map((omitted,i)=>{
    const summary=pool(result.sites,selected.map((w,j)=>i===j?0:w));
    return {omitted,retained:input.participants-sizes[i],summary,change:summary.gain-chosen.gain};
  });
  // Contribution in percentage-point units after multiplying by 100. Summing
  // weighted site-specific ratios instead would give a different answer.
  const contributions=result.sites.map((r,i)=>chosen.weights[i]*(r.baseline-r.mse)/chosen.baseline);
  check(close(sum(contributions),chosen.gain));
  return {schema:'cerbro-center-sensitivity-v1',study,measure,direction,weight,
    participants:input.participants,sessions:s.sessions,edges:s.edges,keys:[...keys],sizes,
    centers,people,leaveOut,contributions,sites:result.sites.map(row=>({...row})),
    protocol:input.protocol,doi:input.doi,attribution:input.attribution,license:input.license,
    limitations:'Exploratory reweighting of fixed held-center results. No retraining, new participants or independent replication.'};
}

export function checkSelection(input=evidence) {
  const f=input.followup, main=input.studies['desikan-full'].measures.cohi.forward;
  checkCenters(main);
  check(f.lossColumns.join('/')==='mean/fixed/selected' && f.penalties.length===6 &&
    f.selected.length===4 && f.validation.length===4 && f.held.length===4 &&
    f.bootstrap.selectionCounts.length===4 && f.bootstrap.repeats===10000);
  const rows=keys.map((key,i)=>{
    const v=f.validation[i],counts=f.bootstrap.selectionCounts[i],held=f.held[i];
    check(v.length===6 && v.every(x=>Number.isFinite(x)&&x>=0) && held.length===3 &&
      held.every(x=>Number.isFinite(x)&&x>=0));
    check(counts.length===6 && counts.every(n=>Number.isSafeInteger(n)&&n>=0) &&
      sum(counts)===f.bootstrap.repeats);
    const best=v.indexOf(Math.min(...v));
    check(f.penalties[best]===f.selected[i] && close(held[0],main.sites[i].baseline) &&
      close(held[1],main.sites[i].mse) && (best!==0||close(held[0],held[2])));
    return {key,selected:f.selected[i],frequency:counts[best]/f.bootstrap.repeats,
      margin:Math.min(...v.filter((_,j)=>j!==best))-v[best],
      mean:held[0],fixed:held[1],selectedLoss:held[2]};
  });
  const gain=field=>1-sum(rows.map(r=>r[field]))/sum(rows.map(r=>r.mean));
  const fixed=gain('fixed'),nested=gain('selectedLoss');
  check(close(fixed,f.fixed)&&close(nested,f.nested)&&close(fixed,main.overall.gain));
  return {fixed,nested,rows,protocol:f.protocol};
}
