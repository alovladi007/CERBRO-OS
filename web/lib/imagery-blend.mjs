// Secondary audit derived exclusively from the existing signed-score calibration aggregate.
import {verifiedImageryCalibration,calibrationComparison} from './imagery-calibration.mjs';
import {sha256} from './science.mjs';

export const imageryBlendDigest='e382f2ed5948e4b324223d7c26da9d157d7dcc8f6f358e250f1f5771b3e5cbf8';
const inputs=Object.freeze({
  'docs/IMAGERY-BLEND-PLAN.md':'efb7c010aff02de001509bebb0c33b938a8554e6bafe1a3801ef887678e89d94',
  'docs/IMAGERY-CALIBRATION-PLAN.md':'a91b7b43215073a20ea0f84897bf99ed4b6c7cbada1290351a9968841d7177b3',
  'scripts/imagery_calibration.py':'efc35e1629bb1729f2893aae7853a564c8403340dbe2778919a41a52fdd624e7',
  'web/lib/imagery-calibration-evidence.mjs':'2cf556fe76629b90f372d41298fd519cedd9e1e07967f83ddf48200e571d6e0c'
});
const settings={postOne:['post',''],postTwo:['post','Two'],preOne:['pre',''],anteriorOne:['anterior','']};
const check=ok=>{if(!ok)throw Error('Inconsistent blend comparison.');};
const count=v=>Number.isSafeInteger(v) && v>=0;
const sum=values=>values.reduce((total,v)=>total+v,0);
const rate=(a,b)=>b?a/b:null;

// Independent of the Python order enumeration. Cross-tabulate how the blend
// ranks vs personal (rows) and donor (columns), ordered wins, ties, losses.
// Off-diagonal cells determine the personal vs donor sign by transitivity.
// In the two corners WW and LL all three signs are possible independently.
export function participantBlendBounds(bp,bd,pd) {
  check([bp,bd,pd].every(r=>Array.isArray(r) && r.length===3 && Array.from(r).every(count)));
  const n=sum(bp);
  check(n>0 && n<=40 && sum(bd)===n && sum(pd)===n);
  const out={strictlyAboveBoth:[n,-1],strictlyBelowBoth:[n,-1],atLeastBoth:[n,-1]};
  function observe(range,k){
    range[0]=Math.min(range[0],k);
    range[1]=Math.max(range[1],k);
  }
  for(let ww=0;ww<=Math.min(bp[0],bd[0]);ww++){
    for(let wt=0;wt<=Math.min(bp[0]-ww,bd[1]);wt++){
      const wl=bp[0]-ww-wt;
      for(let tw=0;tw<=Math.min(bd[0]-ww,bp[1]);tw++){
        const lw=bd[0]-ww-tw;
        for(let tt=0;tt<=Math.min(bp[1]-tw,bd[1]-wt,pd[1]);tt++){
          const tl=bp[1]-tw-tt, lt=bd[1]-wt-tt, ll=bp[2]-lw-lt;
          if(ll<0 || tw+lw+lt>pd[0] || wt+wl+tl>pd[2])continue;
          check(wl+tl+ll===bd[2]);
          observe(out.strictlyAboveBoth,ww);
          observe(out.strictlyBelowBoth,ll);
          observe(out.atLeastBoth,ww+wt+tw+tt);
        }
      }
    }
  }
  check(out.strictlyAboveBoth[1]>=0);
  return out;
}

function signSummary([wins,ties,losses],reference=true) {
  if(!reference)return {wins,ties,losses};
  const m=wins+losses;
  let fairSignReference=null;
  if(m){
    // Pascal's triangle counts all sign sequences exactly for up to 40 targets.
    const row=[1];
    for(let i=1;i<=m;i++)for(let j=i;j>0;j--)row[j]=(row[j]||0)+row[j-1];
    const atLeastObserved=sum(row.slice(wins)),sequences=2**m;
    check(sum(row)===sequences);
    fairSignReference={atLeastObserved,sequences,fraction:atLeastObserved/sequences};
  }
  return {wins,ties,losses,winsAmongAll:wins/(m+ties),winsAmongNonTies:rate(wins,m),fairSignReference};
}

function describe(cells){
  const {bothRight,bothWrong,followDonorRight:dr,followDonorWrong:dw,
    followPersonalRight:pr,followPersonalWrong:pw}=cells;
  const conflicts=dr+dw+pr+pw, cues=bothRight+bothWrong+conflicts;
  const conflictHits={personal:pr+dw,donor:dr+pw,blend:dr+pr};
  const conflictAccuracy=Object.fromEntries(Object.entries(conflictHits).map(([k,v])=>[k,rate(v,conflicts)]));
  return {cells,cues,conflicts,conflictHits,conflictAccuracy,netVsPersonal:dr-dw,netVsDonor:pr-pw,
    oracleCorrect:cues-bothWrong,missedByBlend:dw+pw};
}

export function blendSetting(report,key){
  check(Object.hasOwn(settings,key));
  const [scope,suffix]=settings[key], b='blend'+suffix, p='personal'+suffix;
  const pairs=[b+'-'+p,b+'-donor',p+'-donor'].map(k=>calibrationComparison(report,scope,k));
  const sides=[0,1].map(i=>{
    const [bp,bd,pd]=pairs.map(pair=>pair.bySide[i]);
    check(bp.bothCorrect===pd.bothCorrect+bd.corrected && bp.bothWrong===pd.bothWrong+bd.lost &&
      bd.bothCorrect===pd.bothCorrect+bp.corrected && bd.bothWrong===pd.bothWrong+bp.lost &&
      pd.corrected===bd.corrected+bp.lost && pd.lost===bp.corrected+bd.lost);
    return {bothRight:pd.bothCorrect,bothWrong:pd.bothWrong,
      followDonorRight:bp.corrected,followDonorWrong:bp.lost,followPersonalRight:bd.corrected,followPersonalWrong:bd.lost};
  });
  const [left,right]=sides.map(describe);
  const pooled=describe(Object.fromEntries(Object.keys(sides[0]).map(k=>[k,sides[0][k]+sides[1][k]])));
  check(pooled.cues===report.testTrials);
  const margins=pairs.map(({paired})=>[paired.improved,paired.tied,paired.declined]);
  const participantBounds=participantBlendBounds(...margins);
  return {cueTables:{left,right,pooled},participantBounds,signMargins:{
    blendPersonal:signSummary(margins[0]),blendDonor:signSummary(margins[1]),personalDonor:signSummary(margins[2],false)}};
}

export async function verifiedImageryBlend(input){
  const original=await verifiedImageryCalibration(input);
  const report={schema:'cerebro-imagery-blend-v1',inputs,
    scriptSha256:'b2d3424f2ffe5f2c4b3dbf351be744a7b7635391e0618b1c26dec7344402483c',
    source:original.source,doi:original.doi,license:original.license,calibrationProtocol:original.protocol,
    donors:original.donors,targets:original.targets,commonCues:original.testTrials,
    limits:'Exploratory secondary audit. Reused people and cues. Shared donor fit. '+
      'Fair-sign fractions are descriptive only. Rank bounds use only three sign margins. '+
      'Oracle requires true labels. No individualized, physiological or device claims.'};
  for(const key of Object.keys(settings))report[key]=blendSetting(original,key);
  const text=JSON.stringify(report,(_,v)=>v && typeof v==='object' && !Array.isArray(v)?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v,2)+'\n';
  check(await sha256(text)===imageryBlendDigest);
  return {report,text};
}
