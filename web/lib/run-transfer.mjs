// Group-level checks against the earlier, independently scored single runs.
const modes=['execution','imagery'];
const tasks=['unilateral','bilateral'];
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-12;
const count=x=>Number.isSafeInteger(x)&&x>=0;
const rate=x=>Number.isFinite(x)&&x>=0&&x<=1;
function check(ok) { if(!ok) throw Error('Inconsistent run transfer results'); }
function shape(value,keys) {
  check(value && !Array.isArray(value) && Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k)));
}
function estimate(row,expected,limit=1) {
  shape(row,['mean','interval']);
  const {interval}=row;
  check(near(row.mean,expected) && Array.isArray(interval) && interval.length===2 &&
    interval.every(v=>Number.isFinite(v)&&Math.abs(v)<=limit) && interval[0]<=interval[1]);
}
function rates(row) {
  check(rate(row.ordinary)&&rate(row.balanced));
  estimate(row.change,row.balanced-row.ordinary);
}

function verifyTarget(result,source,target,mode) {
  shape(result,['source','trials','rows','summary']);
  check(result.source===mode && result.trials===target.rows[0].trials &&
    Array.isArray(result.rows) && result.rows.length===3);
  const sets={same:[],other:[]};
  result.rows.forEach((row,i)=>{
    shape(row,['omitted','trainingTrials','tests']);
    const ref=source.rows[i+1];
    check(row.omitted===ref.run && row.trainingTrials===sum(Object.values(ref.training.counts).flat())
      && Array.isArray(row.tests) && row.tests.length===3);
    row.tests.forEach((cell,j)=>{
      shape(cell,['run','trials','ordinary','balanced','change','cells']);
      const original=target.rows[j+1];
      check(cell.run===original.run && cell.trials===original.trials && Array.isArray(cell.cells) && cell.cells.length===2);
      cell.cells.forEach((v,k)=>{
        const total=sum(Object.values(original.cells).map(pair=>sum(pair[k])));
        check(Array.isArray(v)&&v.length===4&&v.every(count)&&sum(v)===total);
      });
      rates(cell);
      sets[i===j?'same':'other'].push(cell);
    });
    check(sum(row.tests.map(cell=>cell.trials))===result.trials);
  });
  const summary=result.summary;
  shape(summary,['same','other','ordinary','balanced','interaction']);
  for(const [key,rows] of Object.entries(sets)) {
    shape(summary[key],['ordinary','balanced','change']);
    rates(summary[key]);
    for(const strategy of ['ordinary','balanced'])
      check(near(summary[key][strategy],sum(rows.map(cell=>cell[strategy]))/rows.length));
  }
  for(const strategy of ['ordinary','balanced'])
    estimate(summary[strategy],summary.same[strategy]-summary.other[strategy]);
  estimate(summary.interaction,summary.balanced.mean-summary.ordinary.mean,2);
}

export function checkRunTransfer(report,study,balance) {
  shape(report,['schema','protocol','indexSha256','reductionSha256','scriptSha256','draws','attribution','tasks']);
  check(report.schema==='cerbro-run-transfer-v1' && report.protocol==='c7010c990b31ef23f03ef5b62b7169436fd19896'
    && report.draws===10000 && report.indexSha256===study.indexSha256 && report.attribution===study.attribution
    && report.reductionSha256===study.reductionSha256 && /^[a-f0-9]{64}$/.test(report.scriptSha256));
  shape(report.tasks,tasks);
  tasks.forEach((task,index)=>{
    const arm=report.tasks[task], original=study.tasks[task], runs=balance.tasks[task];
    shape(arm,['training','held','seed','targets']);
    check(arm.training===original.training && arm.held===original.held && arm.seed===61225+index);
    shape(arm.targets,modes);
    modes.forEach((mode,i)=>verifyTarget(arm.targets[mode],runs[modes[1-i]],runs[mode],modes[1-i]));
  });
  return true;
}

export function checkRunRefits(refits,grid) {
  shape(refits,tasks);
  tasks.forEach((task,i)=>{
    const entry=refits[task];
    shape(entry,['schema','task','protocol','gridSha256','indexSha256','scriptSha256',
      'seed','refits','targets','attribution']);
    check(entry.schema==='cerbro-run-refit-v1' && entry.task===task &&
      entry.protocol==='1657def9c7e22ae272aac9a17ec6ec301f8fa9c0' &&
      entry.gridSha256===grid.scriptSha256 && entry.indexSha256===grid.indexSha256 &&
      entry.attribution===grid.attribution && entry.seed===8351+i && entry.refits===1000 &&
      /^[a-f0-9]{64}$/.test(entry.scriptSha256) && entry.scriptSha256===refits.unilateral.scriptSha256);
    shape(entry.targets,modes);
    for(const results of Object.values(entry.targets)) {
      shape(results,['ordinary','balanced','interaction','same','other']);
      for(const [key,row] of Object.entries(results)) {
        shape(row,['interval','positive','negative','tied']);
        const {positive,negative,tied,interval}=row, limit=key==='interaction'?2:1;
        check([positive,negative,tied].every(count) && positive+negative+tied===entry.refits &&
          Array.isArray(interval) && interval.length===2 && interval.every(n=>Number.isFinite(n)&&Math.abs(n)<=limit)
          && interval[0]<=interval[1]);
        if(interval[0]<-1e-12) check(negative>=25);
        if(interval[1]>1e-12) check(positive>=25);
        if(interval[0]>1e-12) check(positive>=975);
        if(interval[1]<-1e-12) check(negative>=975);
      }
    }
  });
  return true;
}

export function runReport(grid,refits,study,balance) {
  checkRunTransfer(grid,study,balance);
  checkRunRefits(refits,grid);
  return {schema:'cerbro-run-transfer-bundle-v1',protocol:grid.protocol,files:1308,
    doi:'10.13026/C28G6P',license:'ODC-By-1.0',licenseUrl:'https://physionet.org/content/eegmmidb/view-license/1.0.0/',
    attribution:grid.attribution,limitations:'Repeated scoring of the same motor trials. Exploratory estimates conditional on the study design.',
    grid,refits};
}
