// Aggregate arithmetic only. Never import trials, weights or participant records.
export const modeNames = {execution:'Movement', imagery:'Imagery'};
export const modelNames = {post:'EEG after cue', pre:'EEG before cue', history:'Cue history',
  control:'History + before', combined:'History + before + after'};
export const comparisons = {timing:['pre','post'], order:['history','post'], increment:['control','combined']};
const sum = a => a.reduce((n,x) => n+x,0);
const count = x => Number.isSafeInteger(x) && x>=0;
const close = (x,y) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<1e-12;
function check(ok) { if(!ok) throw new Error('Inconsistent motor study'); }
function interval(bounds, low=-1) {
  check(Array.isArray(bounds) && bounds.length===2 && bounds.every(x=>Number.isFinite(x) && x>=low && x<=1)
    && bounds[0]<=bounds[1]);
}
function matched(row,a,b,n) {
  interval(row.interval);
  check(close(row.mean,b.mean-a.mean) && count(row.improved) && count(row.declined)
    && row.improved+row.declined<=n && row.cells.length===2);
  row.cells.forEach((v,i)=>{
    check(v.length===4 && v.every(count));
    const [both,gain,loss,neither]=v;
    check(both+loss===a.confusion[i][i] && gain+neither===a.confusion[i][1-i]
      && both+gain===b.confusion[i][i] && loss+neither===b.confusion[i][1-i]);
  });
}

export function reweight(model,switchRate) {
  check(Number.isFinite(switchRate) && switchRate>=0 && switchRate<=1);
  const recall = kind => sum(model.cells[kind].map(([correct,total])=>correct/total))/2;
  return (1-switchRate)*recall('repeat') + switchRate*recall('switch');
}

function transitions(model,reference) {
  for(let i=0;i<2;i++) {
    let total=0,correct=0;
    for(const k of ['first','repeat','switch']) {
      const pair=model.cells[k][i];
      check(pair.length===2 && pair.every(count) && pair[0]<=pair[1] && (k==='first' || pair[1]>0));
      correct+=pair[0];total+=pair[1];
    }
    check(correct===reference.confusion[i][i] && total===sum(reference.confusion[i]));
  }
  const v=[...model.cells.repeat,...model.cells.switch];
  check(close(model.equal,reweight(model,.5)) && close(model.observed,sum(v.map(c=>c[0]))/sum(v.map(c=>c[1]))));
}

export function checkStudy(study,stability) {
  check(study.schema==='cerbro-motor-transfer-v1' && study.draws===10000 && study.totals.files===1526
    && study.baseline.files===218 && study.tasks.unilateral.original.trials===1918);
  const counts=[study.baseline];
  for(const task of ['unilateral','bilateral']) {
    const arm=study.tasks[task], refit=stability[task];
    check(refit.schema==='cerbro-motor-stability-v1' && refit.task===task && refit.refits===1000 &&
      refit.protocol===study.protocol && refit.indexSha256===study.indexSha256);
    check(count(arm.held) && count(arm.training) && arm.held>=20 && arm.training>=30 && arm.training<=64 && arm.held<=45);
    for(const mode of Object.keys(modeNames)) {
      const target=arm.targets[mode], a=arm.audits[mode], ref=refit.targets[mode];
      counts.push(a);
      check(Object.values(a).every(count) && a.files===327 && arm.training+arm.held<=a.eligible &&
        a.eligible<=109 && a.cues===a.amplitude+a.timing+a.excludedTrials+a.eligibleTrials &&
        a.eligibleTrials===arm.trainTrials[mode]+target.trials+a.unpairedTrials);
      const {within,cross}=target.routes;
      for(const route of [within,cross]) {
        for(const key of Object.keys(modelNames)) {
          const m=route.models[key];
          interval(m.interval,0);
          check(Number.isFinite(m.mean) && m.mean>=0 && m.mean<=1 && m.confusion.length===2 &&
            m.confusion.every((row,i)=>row.length===2 && row.every(count) && sum(row)>0 &&
              sum(row)===sum(within.models.post.confusion[i])) && sum(m.confusion.flat())===target.trials);
        }
        for(const [k,[left,right]] of Object.entries(comparisons))
          matched(route.contrasts[k],route.models[left],route.models[right],arm.held);
      }
      matched(target.shift,within.models.post,cross.models.post,arm.held);
      interval(ref.interval);
      check([ref.positive,ref.tied,ref.negative].every(count) && ref.positive+ref.tied+ref.negative===refit.refits);
      for(const key of ['history','post','control','combined']) {
        transitions(ref.transitions[key],cross.models[key]);
        for(const kind of ['first','repeat','switch'])
          check(ref.transitions[key].cells[kind].every((pair,i)=>pair[1]===ref.transitions.post.cells[kind][i][1]));
      }
    }
  }
  for(const unit of ['files','samples','bytes'])
    check(counts.every(a=>count(a[unit]) && a[unit]>0) && sum(counts.map(a=>a[unit]))===study.totals[unit]);
  return true;
}

// Compare a local reproduction against reviewed aggregate numbers only.
export function sameReport(candidate,reference) {
  if(typeof reference==='number') return close(candidate,reference);
  if(reference===null || typeof reference!=='object') return candidate===reference;
  return candidate!==null && typeof candidate==='object' && Array.isArray(candidate)===Array.isArray(reference)
    && Object.keys(candidate).length===Object.keys(reference).length
    && Object.keys(reference).every(k=>Object.hasOwn(candidate,k) && sameReport(candidate[k],reference[k]));
}

export function motorReport(study,stability) {
  checkStudy(study,stability);
  return {schema:'cerbro-motor-bundle-v1',protocol:study.protocol,files:study.totals.files,
    doi:'10.13026/C28G6P',license:'ODC-By-1.0',licenseUrl:'https://physionet.org/content/eegmmidb/view-license/1.0.0/',
    attribution:study.attribution,limitations:study.limitations,study,stability};
}

// Hold the two observed class-conditional recalls fixed. This estimates a
// change in pooled accuracy, never the person-balanced primary endpoint.
export function instructionMix(cells, firstShare) {
  check(Array.isArray(cells) && cells.length===2 && Number.isFinite(firstShare)
    && firstShare>=0 && firstShare<=1);
  const rows=cells.map(v=>{
    check(Array.isArray(v) && v.length===4 && v.every(count) && sum(v)>0 && count(sum(v)));
    const [both,gained,lost]=v, n=sum(v);
    return {n,first:(both+lost)/n,second:(both+gained)/n,change:(gained-lost)/n};
  });
  const [a,b]=rows, weighted=key=>firstShare*a[key]+(1-firstShare)*b[key];
  const crosses=(a.change<0 && b.change>0)||(a.change>0 && b.change<0);
  return {rows,first:weighted('first'),second:weighted('second'),change:weighted('change'),
    observed:a.n/(a.n+b.n), crossover:crosses ? b.change/(b.change-a.change) : null};
}

export const pcaPairs={post:['post','pca_post'],pre:['pre','pca_pre'],
  spatialTiming:['pre','post'],pcaTiming:['pca_pre','pca_post']};

export function checkPca(r, study) {
  const arm=study.tasks.unilateral, ref=arm.targets.imagery.routes.within.models;
  check(r.schema==='cerbro-covariance-pca-v1' && r.protocol==='571d89675ee6346830d01ad7779005add9597f11' &&
    r.indexSha256===study.indexSha256 && r.reductionSha256===study.reductionSha256 &&
    r.training===arm.training && r.trainingTrials===arm.trainTrials.imagery &&
    r.held===arm.held && r.trials===arm.targets.imagery.trials && r.files===arm.audits.imagery.files &&
    r.seed===61224 && r.draws===10000);
  for(const key of ['post','pre']) {
    check(r.variance[key].length===3 && r.variance[key].every(v=>Number.isFinite(v.fraction) &&
      v.fraction>=4/55 && v.fraction<=1 && Number.isFinite(v.projectorMaxError) &&
      v.projectorMaxError>=0 && v.projectorMaxError<1e-9));
    check(close(r.models[key].mean,ref[key].mean) && sameReport(r.models[key].confusion,ref[key].confusion));
    for(const model of [r.models[key],r.models['pca_'+key]]) {
      check(Number.isFinite(model.mean) && model.mean>=0 && model.mean<=1 &&
        model.confusion.length===2 && model.confusion.every(row=>row.length===2 && row.every(count))
        && sum(model.confusion.flat())===r.trials);
      interval(model.interval,0);
    }
  }
  for(const [name,[a,b]] of Object.entries(pcaPairs)) matched(r.contrasts[name],r.models[a],r.models[b],r.held);
  return true;
}
