// Read only authenticated Sleep Cassette and Sleep Telemetry pairs. Never parse identifying header fields.
import { pairs } from './sleep-pairs.mjs';
import { telemetryPairs } from './telemetry-pairs.mjs';
import { recordReader, classifyEpoch } from './sleep-layout.mjs';
import { digest } from './eegmmidb.mjs';
import { hannPeriodic, segmentPSD } from './signal.mjs';

export const channels=['EEG Fpz-Cz','EEG Pz-Oz','EOG horizontal'];
export const bands=[.5,4,8,12,16,30,45];
const check=(value,reason)=>{if(!value)throw Error(reason);};
const decoder=new TextDecoder('ascii');
const fields=bytes=>(at,n)=>decoder.decode(bytes.subarray(at,at+n)).trim();

export function spectrum(samples) {
  check(samples.length===3000 && samples.every(Number.isFinite),'Expected 30 seconds at 100 Hz.');
  const window=hannPeriodic(400);
  const powers=new Float64Array(6);
  for(let j=0;j<=2600;j+=200){
    const psd=segmentPSD(samples.slice(j,j+400),100,window);
    for(let b=0;b<6;b++)for(let k=4*bands[b];k<4*bands[b+1];k++)powers[b]+=psd[k].power/56;
  }
  const total=powers.reduce((a,b)=>a+b,0);
  return Array.from(powers,p=>({power:p,log:Math.log10(Math.max(p,1e-12)),fraction:total?p/total:0}));
}

function annotation(bytes,n) {
  const field=fields(bytes);
  check(field(192,5)==='EDF+C' && +field(184,8)===512 && field(256,16)==='EDF Annotations' &&
    +field(236,8)===1 && +field(252,4)===1 && bytes.length===512+2*Number(field(472,8)),'Unexpected annotation layout.');
  const entries=decoder.decode(bytes.subarray(512)).replace(/\x00+$/,'').split('\x00');
  check(entries.shift()==='+0\x14\x14','Unexpected initial offset.');
  const labels=Array(n).fill('?');
  let last=0;
  for(const event of entries) {
    const m=/^\+(\d+)\x15(\d+)\x14(?:Sleep stage ([W1234R?])|Movement time)\x14$/.exec(event);
    check(m && +m[1]>=last && +m[1]%30===0 && +m[2]>0 && +m[2]%30===0,'Unexpected stage timing.');
    last=Number(m[1])+Number(m[2]);
    labels.fill(m[3]||'M',m[1]/30,last/30);
  }
  return labels;
}

const approved=new Map();
for(const [group,list] of [['Cassette',pairs],['Telemetry',telemetryPairs]]){
  for(const [signal,events] of list)approved.set(signal,{group,events});
}

export function identifyPair(signal,events) {
  const pair=approved.get(signal);
  check(pair && pair.events===events,'Checksums do not match an original Sleep Cassette or Sleep Telemetry pair.');
  return pair.group;
}

export async function openNight(files) {
  check(files.length===2,'Choose one PSG and its matching hypnogram.');
  const [signal,events]=Array.from(files).sort((a,b)=>b.size-a.size);
  check(signal.size>2048 && signal.size<=60000000 && events.size>512 && events.size<=2000000,'Unexpected release file sizes.');
  const [raw,hyp]=await Promise.all([signal.arrayBuffer(),events.arrayBuffer()]);
  const [key,match]=await Promise.all([digest(raw),digest(hyp)]);
  const group=identifyPair(key,match);
  const field=fields(new Uint8Array(raw)), eventsBytes=new Uint8Array(hyp);
  check(field(168,16)===fields(eventsBytes)(168,16),'Mismatched clocks.');
  const n=+field(252,4),start=+field(184,8),records=+field(236,8),seconds=+field(244,8);
  check(n>=3 && n<=16 && start===256*(n+1) && (group==='Telemetry'?seconds===10:[30,60].includes(seconds)),'Unexpected EDF layout.');
  const channel=(i,at,width=8)=>field(256+n*at+i*width,width);
  const counts=Array.from({length:n},(_,i)=>+channel(i,216));
  const gains=channels.map((name,i)=>{
    check(channel(i,0,16)===name && channel(i,96)==='uV' && counts[i]===100*seconds,'Unexpected channel layout.');
    const [a,b,c,d]=[104,112,120,128].map(at=>+channel(i,at));
    check(b>a && d>c,'Invalid physical units.');
    return [(b-a)/(d-c),a-c*((b-a)/(d-c))];
  });
  const {read,epochs,trailingSeconds}=recordReader(new DataView(raw,start),seconds,records,counts,gains);
  const labels=annotation(eventsBytes,epochs);
  function epoch(index) {
    const leads=read(index);
    const reason=classifyEpoch(labels[index],leads);
    return {label:labels[index],leads,reason,retained:reason==='retained'};
  }
  return {labels,epoch,group,recordSeconds:seconds,trailingSeconds};
}
