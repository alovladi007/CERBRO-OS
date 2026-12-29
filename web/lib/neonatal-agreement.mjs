// Compare the released retrospective counts without appointing a reference observer.
import {neonatalAgreement} from './neonatal-agreement-evidence.mjs';
import {sha256} from './science.mjs';

export const neonatalAgreementDigest='2266dde6df3fbdae18e1fd6033dd08f85689b96ce6cc4562fcc880fe14aa24d4';
const protocol='5640a28f4b61e2a7d73736eab1907c52b56b4609';
const files={
  'annotations_2017_A_fixed.csv':'5e4ad607041b5facd8aadfa5cc504e81d9d535239d1f563ce858846e7df2b6f0',
  'annotations_2017_B.csv':'444a0ad579fcaa69d1caa520a72510da9fcd31ff734d5cefbf6fb04e95977c44',
  'annotations_2017_C.csv':'f8e1075bb07aca99bc37aaa28dc0a8feffb66681384d1ccaa4a60c6934de87e1',
  'annotations_2017.mat':'a82a2a31e8f03565cb065c373c56901aedf4931591bf12dd3a03dea04b511ac6'
};
const pairs=['AB','AC','BC'];
const fields=['agreement','positiveAgreement','negativeAgreement','within1','within5','within10',
  'controlObserved','controlDisplaced','controlDifference'];
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const count=n=>Number.isSafeInteger(n) && n>=0;
const near=(x,y)=>Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<1e-12;
const ratio=(n,d)=>d?n/d:null;
const check=ok=>{if(!ok)throw Error('The neonatal annotation release is inconsistent.');};
const exact=(r,keys)=>check(r && typeof r==='object' && !Array.isArray(r) &&
  Object.keys(r).length===keys.length && keys.every(k=>Object.hasOwn(r,k)));

export function agreementRates(cells) {
  check(Array.isArray(cells) && cells.length===2 && cells.every(row=>
    Array.isArray(row) && row.length===2 && row.every(count)) && sum(cells.flat())<=1208475);
  const [[a,b],[c,d]]=cells;
  return {agreement:ratio(a+d,a+b+c+d),positiveAgreement:ratio(2*d,2*d+b+c),negativeAgreement:ratio(2*a,2*a+b+c)};
}

function auditPair(row,seconds) {
  exact(row,['cells','pairSeconds','disagreements','close','control','pooled']);
  const rates=agreementRates(row.cells), [[a,b],[c,d]]=row.cells;
  const t=row.close, ctrl=row.control, discordant=b+c;
  check(row.pairSeconds===seconds && row.pairSeconds===a+b+c+d && row.disagreements===discordant);
  exact(t,['within1','within5','within10','beyond10']);
  exact(ctrl,['eligible','excluded','observed','displaced']);
  check([...Object.values(ctrl),...Object.values(t)].every(count) && t.within1<=t.within5 &&
    t.within5<=t.within10 && t.within10+t.beyond10===discordant &&
    ctrl.eligible+ctrl.excluded===discordant && ctrl.observed<=ctrl.eligible && ctrl.displaced<=ctrl.eligible &&
    ctrl.observed<=t.within5 && t.within5-ctrl.observed<=ctrl.excluded);
  exact(row.pooled,fields);
  const calculated={...rates,within1:ratio(t.within1,discordant),within5:ratio(t.within5,discordant),
    within10:ratio(t.within10,discordant),controlObserved:ratio(ctrl.observed,ctrl.eligible),
    controlDisplaced:ratio(ctrl.displaced,ctrl.eligible),controlDifference:ratio(ctrl.observed-ctrl.displaced,ctrl.eligible)};
  for(const [key,value] of Object.entries(calculated))
    check(value===null ? row.pooled[key]===null : near(value,row.pooled[key]));
  return [a,b,c,d,discordant,t.within1,t.within5,t.within10,t.beyond10,ctrl.eligible,ctrl.excluded,ctrl.observed,ctrl.displaced];
}

function auditMeans(means,n) {
  exact(means,fields);
  for(const [key,x] of Object.entries(means)) {
    exact(x,['defined','undefined','value','bootstrap95']);
    check(count(x.defined) && count(x.undefined) && x.defined+x.undefined===n);
    const lower=key==='controlDifference'?-1:0;
    const bounded=v=>Number.isFinite(v) && v>=lower && v<=1;
    check(x.defined?bounded(x.value):x.value===null);
    check(x.defined>=2 ? Array.isArray(x.bootstrap95) && x.bootstrap95.length===2 &&
      x.bootstrap95.every(bounded) && x.bootstrap95[0]<=x.bootstrap95[1] : x.bootstrap95===null);
  }
  const {within1:a,within5:b,within10:c,controlObserved:o,controlDisplaced:d,controlDifference:diff}=means;
  check(means.agreement.defined===n && a.defined===b.defined && b.defined===c.defined &&
    a.value<=b.value && b.value<=c.value && a.bootstrap95.every((v,i)=>v<=b.bootstrap95[i]) &&
    b.bootstrap95.every((v,i)=>v<=c.bootstrap95[i]) &&
    means.positiveAgreement.defined>=a.defined && means.negativeAgreement.defined>=a.defined);
  check(o.defined===d.defined && d.defined===diff.defined && o.defined===b.defined &&
    near(o.value,b.value) && o.bootstrap95.every((v,i)=>near(v,b.bootstrap95[i])) &&
    near(o.value-d.value,diff.value));
}

export function reconcileNeonatalAgreement(r=neonatalAgreement) {
  exact(r,['schema','protocol','doi','version','license','source','descriptor','files','method','bootstrap',
    'limits','coverage','votes','all','pairs','means']);
  check(r.schema==='cerebro-neonatal-agreement-v1' && r.protocol===protocol &&
    r.doi==='10.5281/zenodo.4940267' && r.version==='v4' && r.license==='CC BY 4.0' &&
    r.descriptor==='10.1038/sdata.2019.39');
  exact(r.files,Object.keys(files));
  check(Object.keys(files).every(k=>files[k]===r.files[k]));
  check(r.method.primarySeconds===5 && r.method.minimumControlSeconds===22 && r.method.resolutionHz===1 &&
    r.bootstrap.unit==='recording' && r.bootstrap.seed===79031 && r.bootstrap.draws===10000);
  const c=r.coverage;
  exact(c,['recordings','observers','seconds','complete','incomplete','ratings','missingRatings',
    'csvPaddingCells','csvDataCells']);
  check(c.recordings===79 && c.observers===3 && c.seconds===402825 && c.complete===c.seconds &&
    c.incomplete===0 && Array.isArray(c.missingRatings) && c.missingRatings.length===3 &&
    c.missingRatings.every(x=>x===0) && c.ratings===3*c.seconds &&
    c.csvDataCells===15416*79*3 && c.csvPaddingCells===c.csvDataCells-c.ratings);
  check(Array.isArray(r.votes) && r.votes.length===4 && r.votes.every(count) && sum(r.votes)===c.complete);
  exact(r.pairs,pairs);
  const data=pairs.map(name=>auditPair(r.pairs[name],c.complete));
  const all=auditPair(r.all,3*c.complete);
  check(all.every((v,i)=>sum(data.map(row=>row[i]))===v) && r.all.control.excluded===0);
  const [ab,ac,bc]=data;
  check(ab[2]+ab[3]===ac[2]+ac[3] && ab[1]+ab[3]===bc[2]+bc[3] && ac[1]+ac[3]===bc[1]+bc[3]);
  const [none,one,two,three]=r.votes;
  check(3*none+one===all[0] && 3*three+two===all[3] && 2*(one+two)===all[4]);
  auditMeans(r.means,c.recordings);
  return true;
}

export async function verifiedNeonatalAgreement(input=neonatalAgreement) {
  const serialized=JSON.stringify(input), report=JSON.parse(serialized);
  reconcileNeonatalAgreement(report);
  check(await sha256(serialized)===neonatalAgreementDigest);
  return report;
}

export function agreementWindow(report,pair,radius) {
  check(typeof pair==='string' && ['all',...pairs].includes(pair) && [1,5,10].includes(radius));
  const row=pair==='all'?report.all:report.pairs[pair], close=row.close['within'+radius];
  return {close,far:row.disagreements-close,disagreements:row.disagreements,seconds:row.pairSeconds,
    fraction:ratio(close,row.disagreements),...agreementRates(row.cells),
    recordingMean:pair==='all'?report.means['within'+radius]:null};
}
