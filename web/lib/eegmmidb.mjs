// Independent browser implementation of docs/PHYSIONET-PROTOCOL.md.
import { readEdf } from './edf.mjs';
import { hannPeriodic, segmentPSD } from './signal.mjs';
import { ridge } from './ml-impute.mjs';

export const indexHash = '7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208';
const subjects = Array.from({length:109}, (_,i) => 'S'+String(i+1).padStart(3,'0'));
const sources = subjects.flatMap(id => [id+'R01.edf',id+'R02.edf']);
const indexName = 'SHA256SUMS.txt';
const encoder = new TextEncoder();
const median = values => {
  const a = [...values].sort((a,b) => a-b);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
};
const mean = a => a.reduce((sum,v) => sum+v,0)/a.length;
export const digest = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
  b => b.toString(16).padStart(2,'0')).join('');
function check(ok, reason) { if (!ok) throw Error(reason); }

export async function trainingSet() {
  const keys = await Promise.all(subjects.map(async id => [await digest(encoder.encode('cerbro-eegmmidb-v1|'+id)),id]));
  return new Set(keys.sort().slice(0,64).map(row => row[1]));
}

export function posterior(buffer) {
  const bytes = new Uint8Array(buffer);
  const ascii = new TextDecoder('ascii');
  const field = (start,n) => ascii.decode(bytes.subarray(start,start+n)).trim();
  check(field(192,44).startsWith('EDF+C') && Number(field(252,4)) === 65, 'Expected EDF+ with 64 EEG channels.');
  const labels = Array.from({length:65},(_,i) => field(256+16*i,16)).filter(s => s !== 'EDF Annotations');
  const byName = new Map(labels.map(s => [s.replace(/\.+$/,'').toUpperCase(),s]));
  check(byName.size === 64 && labels.length === 64, 'Unexpected electrode labels.');
  const {rows,unit,average} = readEdf(buffer, {includeAverage:true, select:['O1','OZ','O2','PZ'].map(c => byName.get(c))});
  check(['uV','µV'].includes(unit) && Math.abs(rows[1][0]-rows[0][0]-6.25) < 1e-8, 'Expected 160 Hz and microvolt calibration.');
  if (rows.length < 9600) return null;
  return {raw:[1,2,3,4].map(c => Float64Array.from(rows.slice(0,9600),r => r[c])), average:average.slice(0,9600)};
}

// Symmetric Hann-windowed band-pass, scaled at the 20.5 Hz passband center.
// Store the middle tap and the 240 coefficients to its right.
const taps = (() => {
  const w = 2*Math.PI/160;
  const h = Array.from({length:241},(_,i) => i === 0 ? 2*39/160 :
    (Math.sin(w*40*i)-Math.sin(w*i))/(Math.PI*i)*(.5+.5*Math.cos(Math.PI*i/240)));
  const gain = h.reduce((sum,v,i)=>sum+(i?2:1)*v*Math.cos(20.5*w*i),0);
  return Float64Array.from(h,v=>v/gain);
})();

export function preprocess({raw,average}) {
  return raw.map(channel => {
    const n = channel.length, x = new Float64Array(n+480), y = new Float64Array(n);
    for (let i=0;i<n;i++) x[i+240] = channel[i]-average[i];
    for (let i=1;i<=240;i++) {
      x[240-i] = x[240+i];
      x[n+239+i] = x[n+239-i];
    }
    for (let k=240;k<n+240;k++) {
      let v = taps[0]*x[k];
      for (let j=1;j<=240;j++) v += taps[j]*(x[k-j]+x[k+j]);
      y[k-240] = v;
    }
    return y;
  });

}

export function extract(channels) {
  check(channels.length === 4 && channels.every(a => a.length === 9600 && a.every(Number.isFinite)), 'Invalid EEG dimensions.');
  const powers = Array.from({length:12},() => []);
  const density = Array.from({length:4},() => Array.from({length:59},() => []));
  const win = hannPeriodic(320);
  let kept = 0;
  for (let i=0; i<9600; i+=320) {
    const windows = channels.map(a => a.slice(i,i+320));
    if (windows.some(a => {
      const span = Math.max(...a)-Math.min(...a);
      return span < 1-1e-9 || span > 200+1e-9;
    })) continue;
    kept++;
    windows.forEach((a,ch) => {
      const psd = segmentPSD(a,160,win);
      [[4,8],[8,13],[13,30]].forEach(([lo,hi],b) => {
        powers[b*4+ch].push(psd.slice(lo*2,hi*2).reduce((sum,v) => sum+.5*v.power,0));
      });
      density[ch].forEach((bin,k) => bin.push(psd[k+2].power));
    });
  }
  if (kept < 24) return {kept};
  const spectral = powers.map(a => Math.log10(Math.max(1e-12,median(a))));
  return { kept, spectral, alpha:spectral.slice(4,8), quality:[kept/30],
    curve:density[0].map((_,k) => mean(density.map(ch => median(ch[k])))) };
}

export function classify(train,test,method) {
  const x = train.flat().map(record => record[method]);
  const mu = x[0].map((_,j) => mean(x.map(r => r[j])));
  const scale = mu.map((m,j) => {
    const sd = Math.sqrt(mean(x.map(r => (r[j]-m)**2)));
    return sd < 1e-10 ? 1 : sd;
  });
  const standard = row => row.map((v,j) => (v-mu[j])/scale[j]);
  // Paired classes and centered columns give zero intercept.
  const {coef} = ridge(x.map(standard),x.map((_,i) => i%2 ? 1 : -1),10);
  const confusion = [[0,0],[0,0]], hits = [0,0,0];
  for (const pair of test) {
    let correct = 0;
    pair.forEach((record,label) => {
      const score = standard(record[method]).reduce((sum,v,j) => sum+v*coef[j],0);
      check(Number.isFinite(score),'Non-finite score.');
      const decision = Number(score >= 0);
      confusion[label][decision]++;
      correct += Number(label === decision);
    });
    hits[correct]++;
  }
  return {confusion, neither:hits[0], one:hits[1], both:hits[2]};
}

export async function openRelease(files, expected) {
  const inputs = new Map(Array.from(files, f => [f.name,f]));
  check(files.length === expected.length+1 && inputs.size === files.length && inputs.has(indexName) && expected.every(s => inputs.has(s)),
    'Select SHA256SUMS.txt and all '+expected.length+' required EDF files from one verified release.');
  async function verified(name, hash) {
    const file = inputs.get(name);
    check(file.size > 0 && file.size <= 5000000,'Unexpected file size.');
    const buffer = await file.arrayBuffer();
    check(await digest(buffer) === hash,'Release checksum mismatch. Analysis stopped.');
    return buffer;
  }
  const index = new TextDecoder().decode(await verified(indexName,indexHash));
  const hashes = new Map(index.trim().split(/\r?\n/).map(row => {
    const [hash,path] = row.trim().split(/\s+/);
    return [path,hash];
  }));
  return name => verified(name,hashes.get(name.slice(0,4)+'/'+name));
}

export async function reproduce(files, progress=()=>{}) {
  const read = await openRelease(files,sources);
  const original = {train:0,test:0};
  const training = await trainingSet(), train = [], test = [], seen = new Set();
  let windows = 0, shortPairs = 0, rejectedPairs = 0, bytes = 0, done = 0;
  for (const id of subjects) {
    const pair = [], rawKept = [];
    for (const r of ['01','02']) {
      const name = id+'R'+r+'.edf';
      const buffer = await read(name);
      bytes += buffer.byteLength;
      const data = posterior(buffer);
      if (data) {
        const fingerprint = await digest(Float64Array.from(data.raw.flatMap(a => Array.from(a))));
        check(!seen.has(fingerprint),'Repeated signal detected.');
        seen.add(fingerprint);
      }
      if (data) rawKept.push(extract(data.raw).kept);
      pair.push(data && extract(preprocess(data)));
    }
    if (rawKept.length === 2 && Math.min(...rawKept) >= 24) original[training.has(id)?'train':'test']++;
    if (pair.some(r => !r)) shortPairs++;
    else if (pair.some(r => r.kept < 24)) rejectedPairs++;
    else {
      windows += pair[0].kept+pair[1].kept;
      (training.has(id) ? train : test).push(pair);
    }
    progress(++done);
  }
  check(train.length >= 30 && test.length >= 20,'Insufficient eligible pairs.');
  const models = Object.fromEntries(['spectral','alpha','quality'].map(m => [m,classify(train,test,m)]));
  const curves = [0,1].map(c => test[0][c].curve.map((_,k) => mean(test.map(p => p[c].curve[k]))));
  const delta = test.map(([a,b]) => mean(b.alpha)-mean(a.alpha));
  return {models,curves,original,train:train.length,test:test.length,windows,rejectedPairs,shortPairs,bytes,
    alphaChangeDB:10*mean(delta), alphaIncreased:delta.filter(v=>v>0).length};
}

export function matches(result, reference) {
  return reference.indexSha256 === indexHash &&
    result.original.train === reference.original.train && result.original.test === reference.original.test &&
    ['train','test','windows','rejectedPairs','shortPairs','bytes','alphaIncreased'].every(k => result[k] === reference[k]) &&
    Math.abs(result.alphaChangeDB-reference.alphaChangeDB) < 1e-8 &&
    [0,1].every(i => reference.curves[i].every((v,j) => Math.abs(result.curves[i][j]-v) < 1e-8*Math.max(1,v))) &&
    ['spectral','alpha','quality'].every(m => ['confusion','neither','one','both'].every(
      k => JSON.stringify(result.models[m][k]) === JSON.stringify(reference.models[m][k])));
}
