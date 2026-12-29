// Relative supervisor times for one complete CPU fold. No process IDs,
// absolute instants, checkpoint paths, model parameters or participant rows.
import {sha256} from './science.mjs';
import {developmentLock} from './encoder-cohort-lock.mjs';
export const clockSha256='1c9c6bb2429884eabdbf6c30b8485a17442a3b4f2e0761dc66c4f446801e9f4b';
const recorded={"schema":"cerebro-development-clock-v1","fold":5,"plan":"c106407ed58eebcc00c74fbeb8e183c330597aff","trainingOperator":"89444a82e30491156a64c83c8813d55b1422b18946e60e3e98b4e2ec0498bb94","clockResolutionSeconds":1,"objectiveSeconds":null,"settledCost":null,"attempts":[{"attempt":1,"launchSecond":0,"observedSecond":52,"boundary":"stop-request","verifiedEpochs":0,"finalized":0,"verificationMillis":8427},{"attempt":2,"launchSecond":276,"observedSecond":421,"boundary":"budget","verifiedEpochs":14,"finalized":0,"elapsedMillis":131783,"processCpuMillis":89713,"peakKiB":482308},{"attempt":3,"launchSecond":441,"observedSecond":564,"boundary":"stop-request","verifiedEpochs":26,"finalized":0,"verificationMillis":5617},{"attempt":4,"launchSecond":867,"observedSecond":1186,"boundary":"budget","verifiedEpochs":65,"finalized":1,"elapsedMillis":313118,"processCpuMillis":238520,"peakKiB":475612},{"attempt":5,"launchSecond":1258,"observedSecond":1305,"boundary":"signal-9","verifiedEpochs":65,"finalized":1,"verificationMillis":2793},{"attempt":6,"launchSecond":1403,"observedSecond":1697,"boundary":"signal-9","verifiedEpochs":99,"finalized":2,"verificationMillis":4828},{"attempt":7,"launchSecond":3634,"observedSecond":3833,"boundary":"signal-9","verifiedEpochs":121,"finalized":3,"verificationMillis":1345},{"attempt":8,"launchSecond":4016,"observedSecond":4096,"boundary":"signal-9","verifiedEpochs":129,"finalized":3,"verificationMillis":5213},{"attempt":9,"launchSecond":4285,"observedSecond":4772,"boundary":"budget","verifiedEpochs":239,"finalized":5,"elapsedMillis":483017,"processCpuMillis":453285,"peakKiB":488728},{"attempt":10,"launchSecond":4846,"observedSecond":5106,"boundary":"signal-9","verifiedEpochs":262,"finalized":6,"verificationMillis":3413},{"attempt":11,"launchSecond":5212,"observedSecond":5700,"boundary":"budget","verifiedEpochs":364,"finalized":9,"elapsedMillis":481199,"processCpuMillis":426088,"peakKiB":487880},{"attempt":12,"launchSecond":5795,"observedSecond":5904,"boundary":"signal-9","verifiedEpochs":377,"finalized":9,"verificationMillis":1513},{"attempt":13,"launchSecond":5999,"observedSecond":6483,"boundary":"budget","verifiedEpochs":502,"finalized":12,"elapsedMillis":480833,"processCpuMillis":432572,"peakKiB":468648},{"attempt":14,"launchSecond":6531,"observedSecond":7018,"boundary":"budget","verifiedEpochs":643,"finalized":16,"elapsedMillis":484139,"processCpuMillis":465508,"peakKiB":486104},{"attempt":15,"launchSecond":7137,"observedSecond":7498,"boundary":"signal-9","verifiedEpochs":710,"finalized":17,"verificationMillis":2975},{"attempt":16,"launchSecond":7586,"observedSecond":7758,"boundary":"signal-9","verifiedEpochs":751,"finalized":18,"verificationMillis":2394},{"attempt":17,"launchSecond":7828,"observedSecond":8054,"boundary":"complete","verifiedEpochs":800,"finalized":20,"elapsedMillis":223088,"processCpuMillis":214749,"peakKiB":477728}]};

const check=ok=>{if(!ok)throw Error('The recorded development timeline could not be checked.');};
const integer=(n,min,max)=>Number.isSafeInteger(n) && n>=min && n<=max;
export const clockText=()=>JSON.stringify(recorded,null,2)+'\n';
const sum=(list,key)=>list.reduce((n,r)=>n+r[key],0);
function interval(rows) {
  const a=rows.map(r=>r.nextLaunchSeconds).sort((x,y)=>x-y);
  const n=a.length;
  check(n>0 && a.every(v=>integer(v,0,86400)));
  return {count:n,minimum:a[0],median:(a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2,
    maximum:a[n-1],total:sum(rows,'nextLaunchSeconds'),savedEpochs:sum(rows,'gained')};
}

export async function reviewTrainingClock(text=clockText()) {
  check(typeof text==='string' && text.length<16384 && await sha256(text)===clockSha256);
  const data=JSON.parse(text),rows=data.attempts;
  check(data.schema==='cerebro-development-clock-v1' && data.fold===5 && data.clockResolutionSeconds===1 &&
    data.plan===developmentLock.plan && data.trainingOperator===developmentLock.blockSha256 &&
    data.objectiveSeconds===null && data.settledCost===null && rows.length===17);
  const reviewed=rows.map((r,i)=>{
    const previous=rows[i-1],next=rows[i+1];
    const timed=['complete','budget'].includes(r.boundary);
    check(timed || ['stop-request','signal-9'].includes(r.boundary));
    check(r.attempt===i+1 && integer(r.launchSecond,previous?.observedSecond||0,86400) &&
      (previous || r.launchSecond===0) && integer(r.observedSecond,r.launchSecond+1,86400));
    check(integer(r.finalized,previous?.finalized||0,20) && integer(r.verifiedEpochs,previous?.verifiedEpochs||0,800));
    const checkpoint=r.verifiedEpochs-r.finalized*40;
    check(integer(checkpoint,0,40) && (r.boundary==='complete')===(!next) && (r.finalized===20)===(!next));
    const gained=r.verifiedEpochs-(previous?.verifiedEpochs||0);
    const runSeconds=r.observedSecond-r.launchSecond;
    const nextLaunchSeconds=next?next.launchSecond-r.observedSecond:null;
    if (timed) {
      check(!Object.hasOwn(r,'verificationMillis') && gained>0 &&
        integer(r.elapsedMillis,1,(runSeconds+1)*1000) && integer(r.processCpuMillis,1,1e9) && integer(r.peakKiB,1,1e9));
    } else {
      check(!['elapsedMillis','processCpuMillis','peakKiB'].some(k=>Object.hasOwn(r,k)) &&
        integer(r.verificationMillis,1,(nextLaunchSeconds+1)*1000));
    }
    return {...r,checkpoint,gained,timed,runSeconds,nextLaunchSeconds};
  });
  const category=k=>reviewed.filter(r=>r.boundary===k);
  const killed=interval(category('signal-9')),requested=interval(category('stop-request'));
  const planned=interval(category('budget')),timed=reviewed.filter(r=>r.timed);
  const spanSeconds=reviewed.at(-1).observedSecond;
  const totalTimed=sum(timed,'gained'),noTiming=killed.savedEpochs+requested.savedEpochs;
  check(totalTimed+noTiming===800 && killed.total+requested.total+planned.total+sum(reviewed,'runSeconds')===spanSeconds);
  return {schema:'cerebro-fold-clock-review-v1',sha256:clockSha256,fold:data.fold,spanSeconds,
    killed,requested,planned,totalTimed,noTiming,recordedCpuMillis:sum(timed,'processCpuMillis'),
    recordedBlockMillis:sum(timed,'elapsedMillis'),largestRecordedKiB:Math.max(...timed.map(r=>r.peakKiB)),
    objectiveSeconds:null,settledCost:null,rows:reviewed};
}

export function gapReview(clock,kind,seconds) {
  check(['signal-9','stop-request','budget'].includes(kind) && integer(seconds,1,3600));
  const rows=clock.rows.filter(r=>r.boundary===kind);
  return {within:rows.filter(r=>r.nextLaunchSeconds<=seconds).length,rows,...interval(rows)};
}
