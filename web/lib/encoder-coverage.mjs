// Each fold has 10 training starts. Each start may have neither, one or both windows.
// Enumerate every distinct assignment of the second inventory relative to the first.
function states(row){
  const {pre,post,pairs}=row;
  const counts=[10-pre-post+pairs,pre-pairs,post-pairs,pairs];
  if(![pre,post,pairs,...counts].every(x=>Number.isSafeInteger(x) && x>=0 && x<=10))
    throw Error('Invalid training fold.');
  return counts;
}

export function foldBounds(a,b){
  const fixed=states(a).flatMap((n,key)=>Array(n).fill(key)), available=states(b);
  const fits=[20,0],pairs=[10,0];
  function visit(i,total,complete){
    if(i===10){
      fits[0]=Math.min(fits[0],total);
      fits[1]=Math.max(fits[1],total);
      pairs[0]=Math.min(pairs[0],complete);
      pairs[1]=Math.max(pairs[1],complete);
      return;
    }
    for(let key=0;key<4;key++){
      if(!available[key])continue;
      available[key]--;
      const combined=fixed[i]|key;
      visit(i+1,total+(combined&1)+(combined>>1),complete+Number(combined===3));
      available[key]++;
    }
  }
  visit(0,0,0);
  return {fits,pairs};
}

export function coverage(a,b){
  if(a.protocol!==b.protocol || a.trainingSha256!==b.trainingSha256 ||
     a.rows.length!==5 || b.rows.length!==5)throw Error('Different training protocols.');
  const result={fits:[0,0],pairs:[0,0]};
  for(let i=0;i<5;i++){
    const x=a.rows[i],y=b.rows[i];
    if(x.fold!==i+1 || ['fold','validationLeft','validationRight','trainingTrials','batchesPerEpoch']
      .some(k=>x[k]!==y[k]))throw Error('Different folds.');
    const bounds=foldBounds(x,y);
    for(const key of ['fits','pairs'])for(const j of [0,1])result[key][j]+=bounds[key][j];
  }
  return result;
}
