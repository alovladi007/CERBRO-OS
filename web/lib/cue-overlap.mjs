import {transferPairs} from './transfer-pairs-evidence.mjs';
import {measured} from './imagery-pairs-evidence.mjs';
import {evidence as original} from './motor-imagery-evidence.mjs';
import {evidence as study} from './eeg-transfer-evidence.mjs';

const check = ok => {if(!ok) throw Error('Mismatched cue overlap evidence');};
const cells = ['bothCorrect','corrected','lost','bothWrong'];
const keys = ['spatial-post','spatial-earlySpatial','spatial-sequence','post-pre'];
const sum = xs=>xs.reduce((s,v)=>s+v,0);
const totals = rows=>Object.fromEntries(cells.map(k=>[k,sum(rows.map(r=>r[k]))]));

export function cuePairs(cohort,transfer=transferPairs,imagery=measured){
  check(cohort==='source'||cohort==='graz');
  const source=cohort==='source', ref=source?study.sourceTest:study.external;
  const group=transfer.cohorts[source?'source':'external'];
  check(transfer.indexSha256===study.sourceStudy && transfer.protocol===study.protocol &&
    transfer.sides.join(',')==='left,right' && group.trials===ref.trials && group.participants===ref.participants);
  const pairs=new Map();
  function add(a,b,rows){
    check(rows.length===2);
    const direct=rows.map((r,i)=>{
      const ac=ref.models[a].confusion[i],bc=ref.models[b].confusion[i];
      check(Object.keys(r).length===4 && cells.every(k=>Number.isSafeInteger(r[k]) && r[k]>=0) &&
        sum(ac)===sum(bc) && sum(cells.map(k=>r[k]))===sum(ac) &&
        r.bothCorrect+r.lost===ac[i] && r.bothCorrect+r.corrected===bc[i]);
      return Object.fromEntries(cells.map(k=>[k,r[k]]));
    });
    const old=pairs.get(a+'-'+b);
    if(old)check(direct.every((r,i)=>cells.every(k=>old[i][k]===r[k])));
    pairs.set(a+'-'+b,direct);
    pairs.set(b+'-'+a,direct.map(r=>({...r,corrected:r.lost,lost:r.corrected})));
  }
  for(const key of keys){
    const [b,a]=key.split('-');
    add(a,b,group.comparisons[key].rows);
  }
  if(source){
    check(imagery.protocol===original.protocol && imagery.indexSha256===study.sourceStudy &&
      imagery.participants===ref.participants && imagery.sides.join(',')==='left,right');
    for(const [name,a] of [['timing','pre'],['order','sequence']]){
      check(imagery.scope[name].join(',')==='4,8,12' && imagery.contrasts[name].join(',')===a+',post');
      add(a,'post',imagery.pairs[name]);
    }
  }
  return pairs;
}

// In the two disjoint strata C correct and C wrong, margins for A and B
// come from the corresponding measured C→A and C→B cells.
export function stratifiedOverlap(x,y){
  let low=0,high=0;
  for(const [right,wrong] of [['bothCorrect','lost'],['corrected','bothWrong']]){
    const n=x[right]+x[wrong];
    check(n===y[right]+y[wrong]);
    low+=Math.max(0,x[right]+y[right]-n);
    high+=Math.min(x[right],y[right]);
  }
  return [low,high];
}

export function cueOverlap(cohort,a,b,comparison){
  if(cohort!=='source' && cohort!=='graz')return {kind:'margins'};
  const pairs=cuePairs(cohort), rows=pairs.get(a+'-'+b);
  if(rows)return {kind:'measured',rows,total:totals(rows)};
  const methods=['pre','post','sequence','spatial','earlySpatial'];
  const via=methods.filter(c=>
    pairs.has(c+'-'+a) && pairs.has(c+'-'+b));
  const paths=[];
  // Follow-up diagnostic. For A→C→D→B every A/B disagreement requires
  // at least one disagreement along the path. Count each hand separately.
  if(!via.length)for(const c of methods)for(const d of methods)
    if(new Set([a,b,c,d]).size===4 && pairs.has(a+'-'+c) && pairs.has(c+'-'+d) && pairs.has(d+'-'+b))
      paths.push([a,c,d,b]);
  if(!via.length && !paths.length)return {kind:'margins'};
  const bounds=comparison.rows.map((r,i)=>{
    const limits=[r.bothCorrect,...via.map(c=>stratifiedOverlap(pairs.get(c+'-'+a)[i],pairs.get(c+'-'+b)[i]))];
    for(const route of paths){
      const distance=route.slice(1).map((v,j)=>{
        const row=pairs.get(route[j]+'-'+v)[i];
        return row.corrected+row.lost;
      });
      const max=sum(distance),min=Math.max(0,2*Math.max(...distance)-max);
      const size=r.baseline+r.alternative;
      limits.push([Math.ceil((size-max)/2),Math.floor((size-min)/2)]);
    }
    const lo=Math.max(...limits.map(x=>x[0])),hi=Math.min(...limits.map(x=>x[1]));
    check(lo<=hi);
    return {bothCorrect:[lo,hi],corrected:[r.alternative-hi,r.alternative-lo],
      lost:[r.baseline-hi,r.baseline-lo],bothWrong:[r.support-r.baseline-r.alternative+lo,r.support-r.baseline-r.alternative+hi]};
  });
  const total=Object.fromEntries(cells.map(k=>[k,[0,1].map(i=>sum(bounds.map(r=>r[k][i])))]));
  return {kind:'conditional-bounds',via,paths,rows:bounds,total};
}
