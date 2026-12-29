// Audit the published development study without reading recordings or prior test-cohort results.
import {imageryCalibration} from './imagery-calibration-evidence.mjs';
import {sha256} from './science.mjs';

export const imageryCalibrationDigest='da32cd8fe98dfa06ec84e22041eafa8d900471d4201248f45170fcf21bdaeb76';
const plan='157767f0ba8fe38268f08cc6ac0e2bd8564a753d';
const index='7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208';
const tensors='0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf';
const oneRun=['blend-personal','blend-donor','personal-donor'];
export const calibrationPairs=Object.freeze({
  post:Object.freeze([...oneRun,'blendTwo-personalTwo','blendTwo-donor','personalTwo-donor',
    'blendTwo-blend','personalTwo-personal','blend-personalTwo']),
  pre:Object.freeze([...oneRun]), anterior:Object.freeze([...oneRun]),
  realMinusShuffled:Object.freeze(['personal','blend'])
});
const one=['personal','donor','blend'];
const methods={post:[...one,'personalTwo','blendTwo'],pre:one,anterior:one,shuffled:['personal','blend']};
const check=condition=>{if(!condition) throw Error('The imagery calibration release is inconsistent.');};
const count=n=>Number.isSafeInteger(n) && n>=0;
const sum=values=>values.reduce((a,b)=>a+b,0);
const pair=row=>Array.isArray(row) && row.length===2 && row.every(count);
const near=(a,b)=>Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<1e-12;
const exact=(x,keys)=>check(x && typeof x==='object' && !Array.isArray(x) &&
  Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k)));

function estimate(row,lower) {
  check(Array.isArray(row.bootstrap95) && row.bootstrap95.length===2 &&
    row.bootstrap95[0]<=row.bootstrap95[1] && [row.value,...row.bootstrap95].every(
      value=>Number.isFinite(value) && value>=lower && value<=1));
}
function signs(row,reference,difference) {
  const values=[row.improved,row.tied,row.declined];
  check(values.every(count) && sum(values)===40);
  const effect=difference-reference;
  check((row.improved || effect<=1e-12) && (row.declined || effect>=-1e-12));
}
function model(row,bySide,repeats) {
  exact(row,['bootstrap95','confusion','relativeToHalf','value']);
  estimate(row,0);
  exact(row.relativeToHalf,['improved','tied','declined']);
  signs(row.relativeToHalf,.5,row.value);
  check(Array.isArray(row.confusion) && row.confusion.length===2 && row.confusion.every(
    (a,i)=>pair(a) && sum(a)===bySide[i]*repeats));
}

export function calibrationComparison(report,condition,key) {
  check(typeof condition==='string' && Object.hasOwn(calibrationPairs,condition) &&
    typeof key==='string' && calibrationPairs[condition].includes(key));
  const shuffled=condition==='realMinusShuffled';
  const [firstName,secondName]=shuffled ? [key,key] : key.split('-');
  const first=report.models[shuffled?'post':condition][firstName];
  const second=report.models[shuffled?'shuffled':condition][secondName];
  const paired=report.contrasts[condition][key];
  exact(paired,['bootstrap95','corrected','declined','improved','lost','repeats','tied','value']);
  estimate(paired,-1);
  signs(paired,0,paired.value);
  check(near(first.value-second.value,paired.value) && pair(paired.corrected) && pair(paired.lost) &&
    paired.repeats===(shuffled ? report.permutations.count : 1));
  const bySide=report.support.target['12'].map((trials,i)=>{
    const total=trials*paired.repeats;
    const corrected=paired.corrected[i], lost=paired.lost[i];
    const bothCorrect=first.confusion[i][i]*paired.repeats-corrected;
    const bothWrong=total-bothCorrect-corrected-lost;
    check(count(bothCorrect) && count(bothWrong) && second.confusion[i][i]===bothCorrect+lost &&
      first.confusion[i][1-i]*paired.repeats===bothWrong+lost &&
      second.confusion[i][1-i]===bothWrong+corrected);
    return {total,bothCorrect,corrected,lost,bothWrong};
  });
  return {firstName,secondName,first,second,paired,bySide,shuffled};
}

export function reconcileImageryCalibration(r=imageryCalibration) {
  exact(r,['schema','protocol','index','tensors','source','doi','license','acquisition','support','donors',
    'targets','testTrials','order','permutations','bootstrap','limits','models','contrasts','omitDonor']);
  check(r.schema==='cerebro-imagery-calibration-v1' && r.protocol===plan && r.index===index &&
    r.tensors===tensors && r.doi==='10.13026/C28G6P' && r.license==='ODC-By 1.0' &&
    r.targets===40 && r.donors===20 && r.testTrials===600 && JSON.stringify(r.order)==='["left","right"]');
  exact(r.bootstrap,['seed','draws','unit']);
  exact(r.permutations,['seed','count','unit']);
  check(r.bootstrap.draws===10000 && r.bootstrap.seed===88122 && r.bootstrap.unit==='target person' &&
    r.permutations.count===32 && r.permutations.seed===88121 && r.permutations.unit==='target run 04');
  const a=r.acquisition;
  exact(a,['candidates','screened','invalidRecordings','eligible','keptRecordings','cues','timing',
    'amplitude','droppedWithPerson','retained']);
  check(Object.values(a).every(count) && a.candidates===64 && a.screened===a.candidates*3 &&
    r.donors+r.targets===a.eligible && a.keptRecordings===a.eligible*3 && a.retained===2692 &&
    a.invalidRecordings<=a.screened-a.keptRecordings &&
    a.cues===a.timing+a.amplitude+a.droppedWithPerson+a.retained);
  exact(r.support,['donor','target']);
  let retained=0;
  for(const role of ['donor','target']) {
    exact(r.support[role],['4','8','12']);
    for(const sideCounts of Object.values(r.support[role])) {
      check(pair(sideCounts) && sideCounts.every(v=>v>=3*r[role+'s']));
      retained+=sum(sideCounts);
    }
  }
  const sides=r.support.target['12'];
  check(retained===a.retained && sides[0]===300 && sides[1]===300 && sum(sides)===r.testTrials);
  exact(r.omitDonor,['count','minimum','maximum']);
  check(r.omitDonor.count===r.donors && Number.isFinite(r.omitDonor.minimum) && Number.isFinite(r.omitDonor.maximum) &&
    r.omitDonor.minimum>=-1 && r.omitDonor.maximum<=1 && r.omitDonor.minimum<=r.omitDonor.maximum);
  exact(r.models,Object.keys(methods));
  for(const [scope,keys] of Object.entries(methods)) {
    exact(r.models[scope],keys);
    for(const key of keys) model(r.models[scope][key],sides,scope==='shuffled' ? r.permutations.count : 1);
  }
  exact(r.contrasts,Object.keys(calibrationPairs));
  for(const [scope,keys] of Object.entries(calibrationPairs)) {
    exact(r.contrasts[scope],keys);
    for(const key of keys) calibrationComparison(r,scope,key);
  }
  return true;
}

export async function verifiedImageryCalibration(input=imageryCalibration) {
  const data=JSON.stringify(input), report=JSON.parse(data);
  reconcileImageryCalibration(report);
  check(await sha256(data)===imageryCalibrationDigest);
  return report;
}
