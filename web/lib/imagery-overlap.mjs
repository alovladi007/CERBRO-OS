// One observation = one screened instruction. Keep the run-12 comparison separate.
import {measured} from './imagery-pairs-evidence.mjs';
import {pairedErrors} from './paired-errors.mjs';

export const contrasts = Object.freeze({
  timing:['pre','post'],
  order:['sequence','post'],
  personalization:['frozen','personal']
});
export const outcomes = ['bothCorrect','corrected','lost','bothWrong'];
const zero = () => ({bothCorrect:0,corrected:0,lost:0,bothWrong:0});
const check = ok => { if(!ok)throw Error('Inconsistent paired imagery counts.'); };
const count = x => Number.isSafeInteger(x) && x>=0;
const exactKeys = (value,keys) => check(value && typeof value==='object' &&
  !Array.isArray(value) && Object.keys(value).length===keys.length &&
  keys.every(k=>Object.hasOwn(value,k)));
const correct = (row,key) => {
  check(row[key]===0 || row[key]===1);
  return row[key]===row.side;
};

// Only this function sees the per-trial records. The result contains fixed-size
// counts, never trial order, participant identifiers, scores or predictions.
export function countPairs(groups) {
  const pairs=Object.fromEntries(Object.keys(contrasts).map(k=>[k,[zero(),zero()]]));
  const transitions={repeat:{total:0,pre:0,post:0},switch:{total:0,pre:0,post:0}};
  for(const person of groups)for(const row of person) {
    check((row.side===0 || row.side===1) && [4,8,12].includes(row.run) && [-1,0,1].includes(row.previous));
    for(const [name,[a,b]] of Object.entries(contrasts)) {
      if(name==='personalization' && row.run!==12)continue;
      const first=correct(row,a), second=correct(row,b);
      const cell=first ? (second?'bothCorrect':'lost') : (second?'corrected':'bothWrong');
      pairs[name][row.side][cell]++;
    }
    if(row.previous!==0) {
      const t=transitions[row.previous===2*row.side-1?'repeat':'switch'];
      t.total++;
      for(const key of ['pre','post'])t[key]+=Number(correct(row,key));
    }
  }
  return {pairs,transitions};
}

export function marginalBounds(models,name) {
  check(Object.hasOwn(contrasts,name));
  const [a,b]=contrasts[name];
  return pairedErrors(models[a].confusion,models[b].confusion);
}

// Unlike the fitted sequence decoder, a fixed "predict the opposite" rule
// is correct on every switch and wrong on every repeat by construction.
export function switchRule(reference,key) {
  check(key==='post' || key==='pre');
  const {repeat,switch:changed}=reference.exploratory.transitions;
  const n=repeat.total+changed.total;
  const m=reference.models[key].confusion;
  for(const row of [repeat,changed])check(count(row.total) && count(row[key]) && row[key]<=row.total);
  const omitted=reference.testTrials-n, hits=m[0][0]+m[1][1]-repeat[key]-changed[key];
  check(count(omitted) && omitted<=3*reference.test && count(hits) && hits<=omitted && n>0);
  return {n,omitted,bothCorrect:changed[key],corrected:repeat[key],
    lost:changed.total-changed[key],bothWrong:repeat.total-repeat[key],
    ruleAccuracy:changed.total/n,eegAccuracy:(changed[key]+repeat[key])/n};
}

// Marginal agreement is necessary but cannot authenticate which case changed.
// Only call this after the browser has replayed every digest-verified recording.
export function checkPairs(overlap,reference) {
  exactKeys(overlap,['pairs','transitions']);
  exactKeys(overlap.pairs,Object.keys(contrasts));
  exactKeys(overlap.transitions,['repeat','switch']);
  for(const name of ['repeat','switch']) {
    const row=overlap.transitions[name];
    exactKeys(row,['total','pre','post']);
    for(const key of ['total','pre','post'])check(count(row[key]) &&
      row[key]===reference.exploratory.transitions[name][key]);
  }
  for(const name of Object.keys(contrasts)) {
    const bounds=marginalBounds(reference.models,name);
    const rows=overlap.pairs[name];
    check(Array.isArray(rows) && rows.length===2 && Object.keys(rows).length===2);
    for(let i=0;i<2;i++) {
      const r=rows[i], m=bounds.rows[i];
      exactKeys(r,outcomes);
      for(const k of outcomes)check(count(r[k]) && r[k]>=m[k][0] && r[k]<=m[k][1]);
      check(r.bothCorrect+r.lost===m.baseline && r.bothCorrect+r.corrected===m.alternative &&
        outcomes.reduce((s,k)=>s+r[k],0)===m.support);
    }
  }
  // Timing also has published repeat/switch margins. Infer the third
  // stratum by subtraction and check its contribution to overall overlap.
  const m=marginalBounds(reference.models,'timing');
  const {repeat,switch:changed}=overlap.transitions;
  const initial={total:m.n-repeat.total-changed.total};
  for(const [key,field] of [['pre','baseline'],['post','alternative']])
    initial[key]=m.rows.reduce((s,row)=>s+row[field],0)-repeat[key]-changed[key];
  const strata=[repeat,changed,initial];
  check(strata.every(r=>count(r.total) && [r.pre,r.post].every(k=>count(k) && k<=r.total)));
  const both=overlap.pairs.timing.reduce((s,r)=>s+r.bothCorrect,0);
  check(both>=strata.reduce((s,r)=>s+Math.max(0,r.pre+r.post-r.total),0) &&
    both<=strata.reduce((s,r)=>s+Math.min(r.pre,r.post),0));
  return true;
}

export function pairExport(overlap,reference) {
  checkPairs(overlap,reference);
  return {schema:'cerbro-imagery-pairs-v1',protocol:reference.protocol,
    indexSha256:reference.indexSha256,files:reference.files,participants:reference.test,
    attribution:reference.attribution,doi:reference.doi,license:reference.license,
    sides:['left','right'],contrasts,scope:{timing:[4,8,12],order:[4,8,12],personalization:[12]},
    pairs:overlap.pairs,transitions:overlap.transitions};
}

// A shift inside a two-by-two table can preserve every confusion margin.
// Enforce the second, independent calculation for release-specific results.
export function verifiedExport(overlap,reference) {
  const result=pairExport(overlap,reference);
  for(const k of ['schema','protocol','indexSha256','files','participants','attribution','doi','license'])
    check(result[k]===measured[k]);
  for(const name of Object.keys(contrasts)) {
    for(const k of ['contrasts','scope'])
      check(JSON.stringify(result[k][name])===JSON.stringify(measured[k][name]));
    for(let i=0;i<2;i++)for(const k of outcomes)
      check(result.pairs[name][i][k]===measured.pairs[name][i][k]);
  }
  for(const t of ['repeat','switch'])for(const k of ['total','pre','post'])
    check(result.transitions[t][k]===measured.transitions[t][k]);
  // Only whitelisted constants leave the verification boundary.
  return structuredClone(measured);
}
