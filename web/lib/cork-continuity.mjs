// Independently reconcile group-only denominators before allowing inspection or export.
import {corkContinuity} from './cork-continuity-evidence.mjs';
import {sha256} from './science.mjs';

export const corkContinuityDigest='fb393fc39ca8cff91dda3969731d0dc4714f016ed1c63480fb4a299832440371';
const fixed={
  schema:'cerebro-cork-continuity-v1',
  protocol:'ceee196c4114fc428c4ba659b040aa814b557955',
  version:'2.0',doi:'10.5281/zenodo.7477575',license:'CC BY 4.0',descriptor:'10.1038/s41597-023-02002-8'
};
const digests={
  'EDF_format.zip':'6e92f7436bbca9a203a8d8c30e207fd210c3ee19a43374688ac49b08e0d8949f',
  'eeg_grades.csv':'6d6517c2239492428fc619a80b07779797a593c71b1a52b23359cfc65246a9fc',
  'metadata.csv':'02ae0defdc60bac356b4865b71330d5e584b428dcbe877add8825bb8a8695e55'
};
const method={windowSeconds:1,blockSeconds:60,quietSeconds:12,randomExpectation:2.2,
  minMinutes:45,minPrimary:10,minSecondary:5,shuffleSeed:71053,bootstrapSeed:53169,
  bootstrapDraws:10000,minDraws:9500,difference:'grades 2–3 minus grade 1, equal person weights within group'};
const variants=['paired','first','complete','hz200','hz256'];
const fields=['observed','shuffled','observedMinusShuffled','level'];
const groups=['grade1','grades23'];
const ok=x=>{if(!x) throw Error('The Cork EEG aggregate is inconsistent with the frozen release.');};
const count=x=>Number.isSafeInteger(x) && x>=0;
const near=(x,y)=>Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<1e-11;
const exact=(obj,keys)=>ok(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));
const same=(obj,expected)=>ok(Object.entries(expected).every(([k,v])=>obj[k]===v));
const total=(xs,k)=>xs.reduce((sum,x)=>sum+x[k],0);

function support(x,min=45) {
  exact(x,['people','hours','minutes']);
  ok(Object.values(x).every(count) && x.people<=53 && x.hours>=x.people && x.hours<=Math.min(169,5*x.people)
     && x.minutes>=min*x.hours && x.minutes<=60*x.hours);
}

function coverage(c) {
  exact(c,['all','eligible','rates','quality','explicitTiming','seconds','availableSeconds','selectedInputs',
    'derivations','inputMeasurements','usableBipolarSeconds','eligibleBipolarSeconds']);
  const a=c.all,b=c.eligible,q=c.quality;
  support(a,0); support(b);
  ok(a.people===53 && a.hours===169 && b.minutes<=a.minutes && a.minutes-b.minutes<=(a.hours-b.hours)*44);
  exact(q,['rail','flatInput','flatLead','rejected','invalidMinutes','ties','minutes']);
  const flags=[q.rail,q.flatInput,q.flatLead];
  ok(Object.values(q).every(count) && Math.max(...flags)<=q.rejected && q.rejected<=q.rail+q.flatInput+q.flatLead &&
    q.invalidMinutes<=q.rejected && q.rejected<=60*q.invalidMinutes && q.minutes===a.minutes &&
    q.minutes+q.invalidMinutes+q.ties===a.hours*60);
  exact(c.rates,['200','256']);
  for(const rate of Object.values(c.rates)) { support(rate,0); ok(rate.people>0); }
  for(const k of Object.keys(a)) ok(total(Object.values(c.rates),k)===a[k]);
  ok(count(c.explicitTiming) && c.explicitTiming<=a.hours && c.seconds===a.hours*3600 &&
    c.availableSeconds===c.seconds-q.rejected && c.selectedInputs===8 && c.derivations===6 &&
    c.usableBipolarSeconds===6*60*a.minutes && c.eligibleBipolarSeconds===6*60*b.minutes &&
    c.inputMeasurements===8*3600*(200*c.rates['200'].hours+256*c.rates['256'].hours));
}

function estimate(x,key,contrast=false) {
  exact(x,['value','bootstrap95','undefinedDraws']);
  const bounded=v=>Number.isFinite(v) && (key==='level' ? contrast || v>=0 :
    key==='observedMinusShuffled'?Math.abs(v)<=(contrast?22:11)+1e-10 :
    contrast?Math.abs(v)<=11+1e-10:v>=-2.2-1e-10 && v<=8.8+1e-10);
  ok(bounded(x.value) && count(x.undefinedDraws) && x.undefinedDraws<=method.bootstrapDraws);
  const ci=x.bootstrap95;
  if(method.bootstrapDraws-x.undefinedDraws<method.minDraws) return ok(ci===null);
  ok(Array.isArray(ci) && ci.length===2 && bounded(ci[0]) && bounded(ci[1]) && ci[0]<=ci[1]);
}

function gate(row,eligible,details) {
  exact(row,eligible?['status','support',details]:['status','support']);
  ok(row.status===(eligible?'reported':'insufficientPeople'));
}

function comparison(row,key,cap) {
  ok(row && row.support);
  const s=row.support;
  exact(s,['grade1','grades23','either','both']);
  for(const name of groups) support(s[name],key==='complete'?60:45);
  const left=s.grade1,right=s.grades23;
  ok(count(s.either) && count(s.both) && s.both<=Math.min(left.people,right.people) &&
    s.either+s.both===left.people+right.people && s.either<=cap.people &&
    left.hours+right.hours<=cap.hours && left.minutes+right.minutes<=cap.minutes);
  if(key==='paired') ok(s.both===s.either);
  if(key==='first') ok(!s.both && left.hours+right.hours===s.either);
  const main=key==='primary',minimum=main?method.minPrimary:method.minSecondary;
  gate(row,Math.min(left.people,right.people)>=minimum,'measures');
  if(row.status!=='reported') return;
  exact(row.measures,main?fields:['observed']);
  for(const [kind,values] of Object.entries(row.measures)) {
    exact(values,[...groups,'difference']);
    const {grade1:a,grades23:b,difference:d}=values;
    estimate(a,kind); estimate(b,kind); estimate(d,kind,true);
    ok(near(b.value-a.value,d.value) && d.undefinedDraws>=Math.max(a.undefinedDraws,b.undefinedDraws) &&
      d.undefinedDraws<=a.undefinedDraws+b.undefinedDraws);
    if(key==='paired') ok(a.undefinedDraws===d.undefinedDraws && b.undefinedDraws===d.undefinedDraws);
  }
  if(main) for(const k of [...groups,'difference']) {
    const m=row.measures;
    ok(near(m.observed[k].value-m.shuffled[k].value,m.observedMinusShuffled[k].value));
    ok(fields.every(kind=>m[kind][k].undefinedDraws===m.observed[k].undefinedDraws));
  }
}

export function reconcileCorkContinuity(report=corkContinuity) {
  exact(report,[...Object.keys(fixed),'files','source','limits','method','coverage','primary','sensitivity','grade4']);
  same(report,fixed);
  exact(report.files,Object.keys(digests)); same(report.files,digests);
  exact(report.method,[...Object.keys(method),'hz']); same(report.method,method);
  ok(Array.isArray(report.method.hz) && report.method.hz.join(',')==='1,30' &&
    report.method.hz[0]===1 && report.method.hz[1]===30);
  const {coverage:c,primary:p,sensitivity:s,grade4:g}=report;
  coverage(c);
  comparison(p,'primary',c.eligible);
  ok(p.status==='reported');
  support(g.support);
  gate(g,g.support.people>=method.minSecondary,'observed');
  if(g.status==='reported') estimate(g.observed,'observed');
  const frame=p.support;
  for(const k of ['hours','minutes']) ok(frame.grade1[k]+frame.grades23[k]+g.support[k]===c.eligible[k]);
  ok(Math.max(frame.either,g.support.people)<=c.eligible.people && frame.either+g.support.people>=c.eligible.people);
  exact(s,variants);
  for(const key of variants) {
    comparison(s[key],key,key.startsWith('hz')?c.rates[key.slice(2)]:c.eligible);
    for(const name of groups)
      for(const k of ['people','hours','minutes']) ok(s[key].support[name][k]<=frame[name][k]);
  }
  ok(s.paired.support.either===frame.both && s.hz200.support.both+s.hz256.support.both===frame.both);
  for(const name of groups)
    for(const k of ['people','hours','minutes']) ok(s.hz200.support[name][k]+s.hz256.support[name][k]===frame[name][k]);
  return true;
}

export async function verifiedCorkContinuity(input=corkContinuity) {
  const raw=JSON.stringify(input),snapshot=JSON.parse(raw);
  reconcileCorkContinuity(snapshot);
  ok(await sha256(raw)===corkContinuityDigest);
  return snapshot;
}

export function corkComparison(report,key='primary',measure='observed') {
  ok((key==='primary' && fields.includes(measure)) || (variants.includes(key) && measure==='observed'));
  const row=key==='primary'?report.primary:report.sensitivity[key];
  return {support:row.support,status:row.status,values:row.status==='reported'?row.measures[measure]:null};
}

export function quietMinute(runLength) {
  ok([1,2,3,4,6,12].includes(runLength));
  const marks=Array.from({length:60},(_,index)=>index%(5*runLength)<runLength);
  const pairs=marks.filter((mark,i)=>mark && marks[i+1]).length;
  ok(marks.filter(Boolean).length===12 && pairs===12-12/runLength);
  return {marks,pairs,excess:pairs-method.randomExpectation};
}
