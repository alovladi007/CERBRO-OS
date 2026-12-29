// Validate the public group summaries only. Neither the original graphs nor
// the individual deletion estimates are needed to check this arithmetic.
import {sha256} from './science.mjs';
import {pairingText} from './circuit-pairing-evidence.mjs';

export {pairingText};
export const pairingDigest='38033471f01b37164f2bb8b837153234fd135395d6fa0503af0fc3c1d0e064c7';
const protocol='71c2fa82178a7a2873b876f4a23be8463b3af06d';
const planSha256='bdcf250a115034c0a1b586d5133b8fceb843165da0e224fc6729461d962cfffc';
const methodSha256='719837c68791dfe53e641c6de90572bdd610fd2a819dd0d9f59ddc53e14ec351';
const dependencyLock='5166d564fc150a535626298d3bdad5d1e7a34f27c8426137279b55d55c43d4da';
const archive='b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346';
const sites=['64Ch1_5T','64Ch3T','64Ch7T','256Ch3T'];
const sizes=[16,26,9,21];
const times=[0,0.25,1,4,16];
const fields=['paired','mismatched','template','primary','secondary'];
const eps=1e-12;
const sum=values=>values.reduce((a,b)=>a+b,0);
const check=ok=>{if(!ok)throw Error('The circuit pairing evidence failed its consistency checks.');};
const near=(a,b)=>check(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<=eps);
const array=(x,n)=>check(Array.isArray(x) && x.length===n);
const nonnegative=x=>Number.isFinite(x) && x>=0;
function keys(obj,list){
  check(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).length===list.length && list.every(k=>Object.hasOwn(obj,k)));
}

async function verifyFiles(files,lock){
  check(files && typeof files==='object' && !Array.isArray(files));
  const names=Object.keys(files).sort();
  check(names.every(name=>typeof files[name]==='string' && /^[a-f0-9]{64}$/.test(files[name])));
  const sorted=Object.fromEntries(names.map(name=>[name,files[name]]));
  check(await sha256(JSON.stringify(sorted))===lock);
}

async function design(r){
  keys(r,['schema','protocol','planSha256','methodSha256','methods','dependencies','runtime','input',
    'people','sessions','regions','edges','orderedMismatches','isolated','checks','times','jackknife']);
  check(r.schema==='cerbro-circuit-pairing-v1' && r.protocol===protocol && r.planSha256===planSha256 &&
    r.methodSha256===methodSha256);
  keys(r.runtime,['python','numpy','scipy','numericalThreads']);
  check(r.runtime.python==='3.12.16' && r.runtime.numpy==='2.3.5' && r.runtime.scipy==='1.17.0' &&
    r.runtime.numericalThreads===1);
  keys(r.input,['bytes','sha256']);
  check(r.input.bytes===33881215 && r.input.sha256===archive);
  check(r.people===sum(sizes) && r.sessions===121 && r.regions===68 && r.edges===r.regions*(r.regions-1)/2 &&
    r.orderedMismatches===sum(sizes.map(n=>n*(n-1))));
  keys(r.isolated,['eeg','fmri']);
  for(const n of Object.values(r.isolated)){
    const active=r.people*r.regions-n;
    // A symmetric edge between distinct parcels activates both of its ends.
    check(Number.isSafeInteger(n) && n>=0 && active>=0 && active!==1);
  }
  const c=r.checks;
  const errors=['solverMax','massMax','distanceMax','templateMax'];
  keys(c,['generated','order','tolerance',...errors]);
  check(c.generated===true && c.order===96 && c.tolerance===1e-10 &&
    errors.every(k=>nonnegative(c[k]) && c[k]<=c.tolerance) &&
    c.distanceMax<=eps && c.templateMax<=eps);
  await verifyFiles(r.methods,methodSha256);
  await verifyFiles(r.dependencies,dependencyLock);
}

function measurements(m,time){
  keys(m,fields);
  // Every kernel includes its zero-step mass at the source. This survives
  // template averaging, so even disjoint remaining mass can differ by at
  // most 1 - exp(-time) in total variation. At zero all kernels coincide.
  const cap=-Math.expm1(-time);
  for(const value of [m.paired,m.mismatched,m.template]){
    check(nonnegative(value) && value<=cap+eps);
  }
  near(m.primary,m.mismatched-m.paired);
  near(m.secondary,m.template-m.paired);
  if(time===0)check(fields.every(k=>m[k]===0));
}

function timeRow(row,time,people){
  keys(row,['time','groups','equalGroup','equalPerson']);
  check(row.time===time);
  array(row.groups,sites.length);
  row.groups.forEach((g,i)=>{
    keys(g,['site','people','orderedMismatches','means']);
    const n=sizes[i],m=g.means;
    check(g.site===sites[i] && g.people===n && g.orderedMismatches===n*(n-1));
    measurements(m,time);
    // By convexity, distance to a peer fMRI average is no larger than
    // mean distance to individual peer fMRIs. Via each peer's EEG, that
    // mean is at most mismatch + paired by the triangle inequality.
    check(m.template<=m.mismatched+m.paired+eps);
  });
  for(const policy of ['equalGroup','equalPerson']){
    measurements(row[policy],time);
    for(const k of fields){
      const weights=policy==='equalGroup'?sizes.map(()=>1):sizes;
      const denominator=policy==='equalGroup'?sites.length:people;
      near(row[policy][k],sum(row.groups.map((g,i)=>weights[i]*g.means[k]))/denominator);
    }
  }
}

function uncertainty(j,point,primary){
  keys(j,['deletionMeans','centeredSquares','contributions','standardError','interval']);
  for(const values of [j.deletionMeans,j.centeredSquares,j.contributions])array(values,sizes.length);
  const span=-Math.expm1(-1);
  const components=sizes.map((n,i)=>{
    const mean=j.deletionMeans[i],ss=j.centeredSquares[i],v=j.contributions[i];
    check(Number.isFinite(mean) && nonnegative(ss) && nonnegative(v));
    // Every target and every ordered pair has equal multiplicity over
    // the n deletions. Peer templates instead average back to the full
    // template before taking distance. Convexity therefore bounds the
    // change in their mean from below. Replacing 1/(n-1) of a template
    // changes distance by at most span/(n-1), in just one of four groups.
    if(primary)near(mean,point);
    else check(mean>=point-eps && mean<=point+span/((n-1)*sites.length)+eps);

    // Removing a person affects 1/n of paired observations and 2/n of
    // ordered mismatches. For the template it removes one target and
    // also changes each remaining target's reference as bounded above.
    const shift=span*(primary?3/n:2/n+1/(n-1))/sites.length;
    check(ss+n*(mean-point)**2<=n*shift**2+eps);
    const component=ss*(n-1)/n;
    near(v,component);
    return component;
  });
  const se=Math.sqrt(sum(components));
  check(nonnegative(j.standardError));
  near(j.standardError,se);
  array(j.interval,2);
  check(j.interval[0]<=point && j.interval[1]>=point);
  const radius=1.959963984540054*se;
  near(j.interval[0],point-radius);
  near(j.interval[1],point+radius);
}

function freeze(value){
  for(const v of Object.values(value))if(v && typeof v==='object')freeze(v);
  return Object.freeze(value);
}

export async function checkedPairing(raw=pairingText){
  check(typeof raw==='string' && raw.length>0 && raw.length<=32768);
  let r;
  try{r=JSON.parse(raw);}catch{check(false);}
  await design(r);
  array(r.times,times.length);
  r.times.forEach((row,i)=>timeRow(row,times[i],r.people));
  const jack=r.jackknife;
  keys(jack,['time','critical','deletions','primary','secondary']);
  check(jack.time===1 && jack.deletions===r.people && jack.critical===1.959963984540054);
  const point=r.times[times.indexOf(jack.time)].equalGroup;
  uncertainty(jack.primary,point.primary,true);
  uncertainty(jack.secondary,point.secondary,false);
  if(await sha256(raw)!==pairingDigest)throw Error('The circuit pairing data differ from the released bytes.');
  return freeze(r);
}
