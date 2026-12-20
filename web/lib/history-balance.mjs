// Aggregate pairs are [both correct, newly correct, newly wrong, both wrong].
const sum = a => a.reduce((x,y)=>x+y,0);
const count = x => Number.isSafeInteger(x) && x>=0;
const close = (a,b)=>Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<1e-12;
const kinds = ['first','repeat','switch'];
const runs = {unilateral:{imagery:[4,8,12],execution:[3,7,11]},bilateral:{imagery:[6,10,14],execution:[5,9,13]}};
function check(ok) { if(!ok) throw new Error('Inconsistent history balance report'); }

export function transitionSummary(row,kind) {
  check(kinds.includes(kind));
  const classes=row.cells[kind].map(cell=>{
    const [both,gain,loss]=cell, n=sum(cell);
    return {n,gain,loss,ordinary:n?(both+loss)/n:null,balanced:n?(both+gain)/n:null};
  });
  const mean=k=>classes.every(c=>c.n)?sum(classes.map(c=>c[k]))/2:null;
  return {classes,ordinary:mean('ordinary'),balanced:mean('balanced')};
}

export function equalHistory(row) {
  const repeat=transitionSummary(row,'repeat'), change=transitionSummary(row,'switch');
  const average=k=>(repeat[k]+change[k])/2;
  check([repeat,change].every(v=>v.ordinary!==null));
  return {ordinary:average('ordinary'),balanced:average('balanced')};
}

function verifyRow(row,held,run) {
  check(row.run===run && [row.ordinary,row.balanced].every(v=>Number.isFinite(v)&&v>=0&&v<=1)
    && [row.improved,row.declined].every(count) && row.improved+row.declined<=held
    && row.interval.length===2 && row.interval.every(v=>Number.isFinite(v)&&Math.abs(v)<=1)
    && row.interval[0]<=row.interval[1]);
  const train=row.training.counts;
  for(const kind of kinds) {
    check(train[kind].length===2 && train[kind].every(n=>count(n)&&(kind==='first'||n>0)));
    check(row.cells[kind].length===2 && row.cells[kind].every(v=>v.length===4 && v.every(count)
      && (kind==='first'||sum(v)>0)));
  }
  const cells=[...train.repeat,...train.switch], first=sum(train.first);
  const n=first+sum(cells), mass=sum(cells)/4;
  const effective=n*n/(first+sum(cells.map(c=>mass*mass/c)));
  check(close(effective/n,row.training.effective/n) && count(row.trials)
    && sum(kinds.flatMap(k=>row.cells[k].flat()))===row.trials);
  return n;
}

export function checkBalance(data,study,stability) {
  check(data.schema==='cerbro-history-balance-v1' && data.draws===10000
    && data.protocol==='abe88ea56f172e14a102382ac6f24f2422d5a658'
    && data.indexSha256===study.indexSha256 && data.reductionSha256===study.reductionSha256
    && Object.keys(data.tasks).length===2 && ['unilateral','bilateral'].every(task=>
      Object.keys(data.tasks[task]).length===2 && data.tasks[task].imagery && data.tasks[task].execution));
  for(const [task,modes] of Object.entries(data.tasks)) for(const [mode,arm] of Object.entries(modes)) {
    const original=study.tasks[task], target=original.targets[mode], base=target.routes.within.models.post;
    const [all,...parts]=arm.rows, order=[null,...runs[task][mode]];
    check(arm.training===original.training && arm.held===original.held && arm.rows.length===4
      && close(all.ordinary,base.mean) && all.trials===target.trials);
    const sizes=arm.rows.map((row,i)=>verifyRow(row,arm.held,order[i]));
    check(sizes[0]===original.trainTrials[mode] && sum(parts.map(r=>r.trials))===all.trials);
    for(let i=0;i<2;i++) {
      let correct=0;
      for(const k of kinds) {
        const cell=all.cells[k][i], n=sum(cell);
        correct+=cell[0]+cell[2];
        check(n===stability[task].targets[mode].transitions.post.cells[k][i][1]
          && n===sum(parts.map(r=>sum(r.cells[k][i])))
          && 2*all.training.counts[k][i]===sum(parts.map(r=>r.training.counts[k][i])));
      }
      check(correct===base.confusion[i][i]);
    }
  }
  return true;
}
