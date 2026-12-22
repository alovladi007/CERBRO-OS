// Only paired, group-level results from the two reviewed studies may be bundled.
const plan='539112372b2092fd6b17dc8c58f9e90a53a928de';
const modes=['imagery','execution'];
const kinds=['first','repeat','switch'];
const count=n=>Number.isSafeInteger(n)&&n>=0;
const rate=n=>Number.isFinite(n)&&n>=0&&n<=1;
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-12;
const sum=a=>a.reduce((x,y)=>x+y,0);
function requireValid(value) {
  if(!value) throw Error('Inconsistent transfer refit results');
}
function keys(obj,names) {
  requireValid(obj && !Array.isArray(obj) && Object.keys(obj).length===names.length &&
    names.every(k=>Object.hasOwn(obj,k)));
}
function interval(v,limit) {
  requireValid(Array.isArray(v) && v.length===2 && v.every(x=>Number.isFinite(x)&&Math.abs(x)<=limit)
    && v[0]<=v[1]);
}
function contrast(row,interaction=false) {
  const limit=interaction?2:1;
  keys(row,interaction?['mean','interval','refit']:['mean','interval','refit','ordinary','balanced','cells']);
  interval(row.interval,limit);
  const r=row.refit, counts=[r.positive,r.negative,r.tied];
  keys(r,['positive','negative','tied','interval']);
  interval(r.interval,limit);
  requireValid(counts.every(count)&&sum(counts)===1000);
  // Linear interpolation at ranks 24.975 and 974.025 requires at least 25 such draws.
  if(r.interval[0]<-1e-12) requireValid(r.negative>=25);
  if(r.interval[1]>1e-12) requireValid(r.positive>=25);
  if(r.interval[0]>1e-12) requireValid(r.positive>=975);
  if(r.interval[1]<-1e-12) requireValid(r.negative>=975);
}

export function transferReport(data,study,balance) {
  const tasks=['unilateral','bilateral'];
  keys(data,tasks);
  tasks.forEach((task,i)=>{
    const arm=study.tasks[task], d=data[task];
    keys(d,['schema','task','protocol','indexSha256','reductionSha256','attribution','scriptSha256',
      'training','held','refits','seed','testDraws','testSeed','targets']);
    requireValid(d.schema==='cerbro-history-transfer-v1' && d.protocol===plan && d.task===task &&
      d.seed===8351+i && d.testSeed===3701+i && d.testDraws===10000 && d.refits===1000 &&
      d.indexSha256===study.indexSha256 && d.reductionSha256===study.reductionSha256 &&
      d.attribution===study.attribution && d.training===arm.training && d.held===arm.held &&
      /^[a-f0-9]{64}$/.test(d.scriptSha256) && d.scriptSha256===data.unilateral.scriptSha256);
    keys(d.targets,modes);
    for(const mode of modes) {
      const result=d.targets[mode], same=balance.tasks[task][mode].rows[0];
      keys(result,['cross','within','interaction']);
      for(const route of ['cross','within']) {
        const row=result[route], original=arm.targets[mode].routes[route].models.post;
        contrast(row);
        requireValid(near(row.ordinary,original.mean) && rate(row.balanced)
          && near(row.mean,row.balanced-row.ordinary) && Array.isArray(row.cells) && row.cells.length===2);
        row.cells.forEach((v,j)=>{
          requireValid(Array.isArray(v)&&v.length===4&&v.every(count));
          const [both,gain,loss,neither]=v;
          requireValid(both+loss===original.confusion[j][j] && gain+neither===original.confusion[j][1-j]);
          if(route==='within') requireValid(near(row.balanced,same.balanced)
            && v.every((n,k)=>n===sum(kinds.map(kind=>same.cells[kind][j][k]))));
        });
      }
      contrast(result.interaction,true);
      requireValid(near(result.interaction.mean,result.cross.mean-result.within.mean));
    }
  });
  return {schema:'cerbro-history-transfer-bundle-v1',protocol:plan,files:1308,
    doi:'10.13026/C28G6P',license:'ODC-By-1.0',licenseUrl:'https://physionet.org/content/eegmmidb/view-license/1.0.0/',
    attribution:study.attribution,limitations:'Same public motor task recordings and participants. Exploratory cue decoding only.',
    tasks:data};
}
