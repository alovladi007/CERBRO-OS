import {imageryInputs} from './eeg-release-files.mjs';
// Local reanalysis of the exact unilateral motor imagery release. No network calls.
import { participantIntervals } from './imagery-uncertainty.mjs';
import { countPairs } from './imagery-overlap.mjs';
import { readEdf } from './edf.mjs';
import { hannPeriodic, segmentPSD } from './signal.mjs';
import { trainingSet, openRelease, indexHash, digest } from './eegmmidb.mjs';
import { ridge } from './ml-impute.mjs';

const runs = [4,8,12], sides = [-1,1];
const subjects = Array.from({length:109},(_,i) => 'S'+String(i+1).padStart(3,'0'));
const fileName = (id,run) => id+'R'+String(run).padStart(2,'0')+'.edf';
const channels = ['C3','FC3','CP3','C1','C5','C4','FC4','CP4','C2','C6'];
const win = hannPeriodic(320);
const mean = a => a.reduce((s,v)=>s+v,0)/a.length;

function recording(buffer) {
  const ascii = new TextDecoder('ascii');
  const field = (start,n) => ascii.decode(new Uint8Array(buffer,start,n)).trim();
  if (field(192,44)!=='EDF+C' || +field(252,4)!==65 || +field(244,8)!==1 ||
      field(1280,16)!=='EDF Annotations' || +field(14296,8)!==160) return null;
  const labels = Array.from({length:64},(_,i)=>field(256+16*i,16));
  const map = new Map(labels.map(s=>[s.toUpperCase().replace(/\.+$/,''),s]));
  if (map.size!==64 || channels.some(c=>!map.has(c))) return null;
  const {rows,unit,events} = readEdf(buffer,{select:channels.map(c=>map.get(c)),includeEvents:true});
  if (rows[0][0]!==0 || !['uV','µV'].includes(unit) || !events.length ||
      events.some(e=>!['T0','T1','T2'].includes(e.label))) return null;
  const local = [1,6].map(j=>Float64Array.from(rows,r=>r[j]-(r[j+1]+r[j+2]+r[j+3]+r[j+4])/4));
  return {local,events:events.map(e=>[Math.round(e.onset*160),Math.round(e.duration*160),e.label])};
}

export function contrast(samples) {
  const powers = samples.map(x=>{
    const psd = segmentPSD(x,160,win);
    return [[8,13],[13,20],[20,30]].map(([a,b])=>Math.log10(Math.max(1e-12,
      psd.slice(2*a,2*b).reduce((sum,v)=>sum+v.power*.5,0))));
  });
  return powers[0].map((v,i)=>v-powers[1][i]);
}

export function trials({local,events},run,audit) {
  if (!runs.includes(run)) throw Error('Wrong imagery run.');
  const rows = [];
  let previous = 0, index = 0;
  events.forEach(([at,duration,code],i)=>{
    if (code==='T0') return;
    if (code!=='T1' && code!=='T2') throw Error('Unexpected cue.');
    audit.cues++;
    const label = code==='T1' ? -1 : 1, sequence = [previous,++index];
    previous = label;
    const before = events[i-1], after = events[i+1];
    if (!before || before[2]!=='T0' || before[0]>at-359 || before[0]+before[1]<at-41 ||
        before[0]+before[1]>at+1 || duration<439 || at<360 || at+440>local[0].length ||
        (after && after[0]<at+439)) { audit.timing++; return; }
    const pre = local.map(x=>x.slice(at-360,at-40)), post = local.map(x=>x.slice(at+120,at+440));
    if ([...pre,...post].some(a=>{
      const span = Math.max(...a)-Math.min(...a);
      return !Number.isFinite(span) || span<1-1e-9 || span>300+1e-9;
    })) { audit.amplitude++; return; }
    rows.push({label,run,sequence,pre:contrast(pre),post:contrast(post)});
  });
  return rows;
}

export const eligible = rows => runs.every(run=>sides.every(side=>
  rows.filter(r=>r.run===run && r.label===side).length>=3));

function fit(rows,key) {
  const x = rows.map(r=>r[key]);
  const mu = x[0].map((_,j)=>mean(x.map(row=>row[j])));
  const scale = mu.map((m,j)=>{
    const sd = Math.sqrt(mean(x.map(row=>(row[j]-m)**2)));
    return sd < 1e-10 ? 1 : sd;
  });
  const standard = a => a.map((v,j)=>(v-mu[j])/scale[j]);
  const {coef,intercept} = ridge(x.map(standard),rows.map(r=>r.label),10);
  return row => {
    const score = standard(row[key]).reduce((s,v,i)=>s+v*coef[i],intercept);
    if (!Number.isFinite(score)) throw Error('Invalid model output.');
    return Number(score>=0);
  };
}

function score(groups,key) {
  const confusion = [[0,0],[0,0]];
  const values = groups.map(rows=>{
    const m = [[0,0],[0,0]];
    for (const r of rows) {
      const y = r.side, pred = r[key];
      confusion[y][pred]++;
      m[y][pred]++;
    }
    return mean(m.map((row,i)=>row[i]/(row[0]+row[1])));
  });
  const above=values.filter(x=>x>.5+1e-12).length, below=values.filter(x=>x<.5-1e-12).length;
  return {balancedAccuracy:mean(values),confusion,above,below,tied:values.length-above-below};
}

export function evaluate(training,test,{uncertainty=false}={}) {
  if (training.length<30 || test.length<20) throw Error('Insufficient eligible participants.');
  const rows = training.flat(), models = {}, power = {};
  const post=fit(rows,'post'), pre=fit(rows,'pre'), sequence=fit(rows,'sequence');
  const aligned=test.map(person=>{
    const personal=fit(person.filter(r=>r.run===4 || r.run===8),'post');
    return person.map(r=>{
      const after=post(r);
      return {side:Number(r.label===1), run:r.run, previous:r.sequence[0],
        post:after, pre:pre(r), sequence:sequence(r),
        ...(r.run===12 ? {frozen:after,personal:personal(r)} : {})};
    });
  });
  const last=aligned.map(person=>person.filter(r=>r.run===12));
  for(const key of ['post','pre','sequence'])models[key]=score(aligned,key);
  for(const key of ['frozen','personal'])models[key]=score(last,key);
  for(const key of ['post','pre'])power[key]=sides.map(side=>[0,1,2].map(i=>
    mean(test.map(p=>mean(p.filter(r=>r.label===side).map(r=>r[key][i]))))));
  return {...(uncertainty?{uncertainty:participantIntervals(aligned)}:{}),models,power,overlap:countPairs(aligned),train:training.length,test:test.length,trainTrials:rows.length,testTrials:test.flat().length};
}

export async function reproduce(files,progress=()=>{}) {
  const read = await openRelease(imageryInputs(files),subjects.flatMap(id=>runs.map(n=>fileName(id,n))));
  const training = await trainingSet(), train=[], test=[], seen=new Set();
  const audit = {bytes:0,cues:0,timing:0,amplitude:0,invalidRuns:0,excluded:0,excludedTrials:0};
  let done=0;
  for (const id of subjects) {
    const person=[];
    for (const run of runs) {
      const buffer = await read(fileName(id,run));
      audit.bytes += buffer.byteLength;
      const item = recording(buffer);
      if (!item) { audit.invalidRuns++; continue; }
      const fp = await digest(Float64Array.from(item.local.flatMap(a=>Array.from(a))));
      if (seen.has(fp)) throw Error('Duplicate local signals.');
      seen.add(fp);
      person.push(...trials(item,run,audit));
    }
    if (eligible(person)) (training.has(id)?train:test).push(person);
    else { audit.excluded++; audit.excludedTrials+=person.length; }
    progress(++done);
  }
  return {audit,...evaluate(train,test,{uncertainty:true})};
}

export function matches(actual,reference) {
  const close = (a,b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<1e-8;
  if (reference.indexSha256!==indexHash ||
      !['train','test','trainTrials','testTrials'].every(k=>close(actual?.[k],reference[k])) ||
      !Object.keys(reference.audit).every(k=>close(actual.audit?.[k],reference.audit[k]))) return false;
  for (const key of ['post','pre','sequence','personal','frozen']) {
    const a=actual.models?.[key], b=reference.models[key];
    if (!a || !['balancedAccuracy','above','tied','below'].every(k=>close(a[k],b[k])) ||
        JSON.stringify(a.confusion)!==JSON.stringify(b.confusion)) return false;
  }
  return ['post','pre'].every(key=>reference.power[key].every((row,i)=>
    row.every((v,j)=>close(actual.power?.[key]?.[i]?.[j],v))));
}
