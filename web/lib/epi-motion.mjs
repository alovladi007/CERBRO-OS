// Replay of a single frozen aggregate. The browser never sees a scanner image or local run.
import { sha256 } from './science.mjs';
import { epiDigest, reconcileEpi } from './epi-phantom.mjs';
import { motionReportText } from './epi-motion-evidence.mjs';

const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const plan='01a52ae261d0e7045722b7d53ac639d67f245cba';
const implementation='348fe807cda8efc4e5af9caa3673b9e22c2ddf22';
const publication='18460c4989a392ff4466a05a0730ae19611215f7';
export const motionDigest='6d3eafa635da7e8ccd5f6d0e3c481cd8b2b00ac49bc843f75ec1b4de2d9f66c1';
export const motionLinks=Object.freeze({
  plan:repo+plan+'/docs/EPI-MOTION-RECOVERY-PLAN.md',
  method:repo+implementation+'/scripts/epi_motion_recovery.py',
  results:repo+publication+'/docs/EPI-MOTION-RECOVERY-RESULTS.md',
  report:repo+publication+'/docs/EPI-MOTION-RECOVERY-RESULTS.json'
});
export const kinds=Object.freeze({translation:'Translation',rotation:'Rotation'});
const axes=['X','Y','Z'], levels=['low','high'];
const check=ok=>{if(!ok) throw new Error('Inconsistent digital motion study or selection.');};
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-10;
const bounded=(n,upper)=>Number.isFinite(n)&&n>=0&&n<upper;
const same=(a,b)=>a===b||Boolean(a&&b&&typeof a==='object'&&typeof b==='object'&&
  Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&
  Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k])));
function freeze(x) {
  if(x&&typeof x==='object') {
    Object.values(x).forEach(freeze);
    Object.freeze(x);
  }
  return x;
}

function verifySource(r,base) {
  reconcileEpi(base);
  const methods=r.methodSha256;
  check(r.schema==='cerbro-epi-motion-recovery-v1'&&r.protocolCommit===plan&&
    r.planSha256==='976e5d3394a667eb97ec6f389c3420c191a3f48b6ffc623a23a511b3bd10384b'&&
    methods['docs/EPI-MOTION-RECOVERY-PLAN.md']===r.planSha256&&
    methods['scripts/epi_motion_recovery.py']==='25c155e0915be400dac00d2263383acaea77884362ac4e2e2c84f10d08c26896'&&
    methods['docs/EPI-WATER-PHANTOM-RESULTS.json']===epiDigest&&
    methods['docs/EPI-WATER-PHANTOM-PLAN.md']===base.planSha256&&
    Object.entries(base.codeSha256).every(([k,v])=>methods['scripts/'+k]===v));
  check(['dataset','release','sourceCommit','files','gitAnnexMd5','license','versions'].every(k=>same(r[k],base[k]))&&
    r.originalProtocolCommit===base.protocolCommit&&r.doi==='10.1371/journal.pone.0148393'&&
    r.acquisitions===1&&r.additionalAcquisitions===0&&r.participants===0&&
    r.referenceIndex===base.realignment.referenceIndex&&same(r.mask,{...base.mask,measurementVoxels:base.nativeQc.voxels}));
  check(r.maskSha256.fit==='f038bd44f7fad048ad1dd888511b23c5f1813b9e25dacf4cca31cb5b6420e7ae'&&
    r.maskSha256.measurement==='06220a20e3bf1ce6603d970183b6bf832793e13763cf04c914f019372819dd19');
  const a=base.realignment;
  check(same(r.policy,{fitSamples:a.fitVoxels,maxTranslationMm:a.maxTranslationMm,maxRotationRad:a.maxRotationRad,
    minCorrelation:a.minCorrelation,fdRadiusMm:a.censor.radiusMm,fdStrictlyAboveMm:a.censor.fdLimitMm,tieThroughMm:1e-7}));
  const errors=['inverseIndex','trilinearIntensity','roundTripMm','centerMm','fittedMapMm',
    'baselineAnalyticMm','baselineMomentMm','fittedMomentMm','fdMm'];
  check(Object.keys(r.maxErrors).length===errors.length&&errors.every(key=>bounded(r.maxErrors[key],
    key==='trilinearIntensity'?1e-6:key==='fdMm'?1e-10:1e-7)));
  const z=r.sham;
  check(z.imageBitwiseEqual===true&&z.initialCorrelation===1&&Number.isFinite(z.finalCorrelation)&&
    Math.abs(z.finalCorrelation-1)<=1e-8&&z.rmsMm>=0&&z.rmsMm<=1e-6&&z.fdMm>=0&&z.fdMm<=1e-6&&
    Number.isFinite(z.rmsMm)&&Number.isFinite(z.fdMm)&&near(z.improvementMm,-z.rmsMm));
}

function verifyCase(row,expected,policy) {
  const {fit:f,baselineRmsMm:b,truthFdMm:truth}=row;
  check(Object.entries(expected).every(([k,v])=>v===row[k])&&bounded(b,1.1)&&b>0&&row.reason===null&&f);
  const weight=row.kind==='translation'?1:policy.fdRadiusMm;
  if(row.kind==='translation') check(near(b,Math.abs(row.command)));
  check(truth===Math.abs(row.command)*weight&&bounded(f.rmsMm,1.1)&&near(f.improvementMm,b-f.rmsMm));
  const change=b-f.rmsMm;
  check(row.status===(Math.abs(change)<=policy.tieThroughMm?'tied':change>0?'improved':'worse'));
  check([f.initialCorrelation,f.finalCorrelation].every(n=>Number.isFinite(n)&&Math.abs(n)<=1+1e-12)&&
    f.finalCorrelation>=policy.minCorrelation&&f.finalCorrelation+1e-7>=f.initialCorrelation&&
    Number.isFinite(f.signedEstimate)&&Math.abs(f.signedEstimate)<.9999*(row.unit==='mm'?policy.maxTranslationMm:policy.maxRotationRad));
  check(bounded(f.offAxisFdMm,Infinity)&&near(f.fdMm,Math.abs(f.signedEstimate)*weight+f.offAxisFdMm)&&
    f.aboveLimit===(f.fdMm>policy.fdStrictlyAboveMm)&&
    f.fdDecision===(f.aboveLimit===(truth>policy.fdStrictlyAboveMm)?'correct':'incorrect'));
}

export function reconcileMotion(report,base) {
  verifySource(report,base);
  const {cases,signPairs,policy,primary}=report;
  check(cases.length===24&&signPairs.length===12&&same(report.refusalReasons,{}));
  // Rebuild the protocol order, including signs. Rotation baselines on each axis
  // must correspond to one fixed RMS distance from that axis at both amplitudes.
  let i=0;
  for(const kind of Object.keys(kinds)) for(const axis of axes) {
    const rotating=kind==='rotation', unit=rotating?'rad':'mm';
    let radius;
    for(const level of levels) {
      const magnitude=(level==='low'?.25:1)/(rotating?policy.fdRadiusMm:1);
      const [minus,plus]=cases.slice(i*2,i*2+2);
      verifyCase(minus,{kind,axis,level,unit,command:-magnitude},policy);
      verifyCase(plus,{kind,axis,level,unit,command:magnitude},policy);
      check(near(minus.baselineRmsMm,plus.baselineRmsMm));
      if(rotating) {
        const implied=plus.baselineRmsMm/(2*Math.sin(magnitude/2));
        if(radius!==undefined) check(near(implied,radius));
        radius=implied;
      }
      const pair=signPairs[i++];
      check(pair.kind===kind&&pair.axis===axis&&pair.level===level&&pair.unit===unit&&
        near(pair.absoluteSum,Math.abs(minus.fit.signedEstimate+plus.fit.signedEstimate)));
    }
  }
  const tally=(rows,key,options)=>Object.fromEntries(options.map(k=>[k,rows.filter(r=>key(r)===k).length]));
  const counts=rows=>tally(rows,r=>r.status,['improved','tied','worse','refused']);
  check(same(counts(cases),report.counts)&&primary.improved===report.counts.improved&&
    primary.total===cases.length&&primary.fraction===primary.improved/primary.total);
  for(const level of levels) {
    const group=cases.filter(r=>r.level===level);
    check(same(report.fdByLevel[level],tally(group,r=>r.fit.fdDecision,['correct','incorrect','unavailable'])));
    for(const kind of Object.keys(kinds)) {
      const rows=group.filter(r=>r.kind===kind);
      check(rows.length===6&&same(report.byLevelAndKind[level][kind],counts(rows)));
    }
  }
  return report;
}

export async function verifiedMotion(base,text=motionReportText) {
  check(typeof text==='string'&&await sha256(text)===motionDigest);
  const report=freeze(reconcileMotion(JSON.parse(text),base));
  function review(kind='translation',axis='X',level='low') {
    check(typeof kind==='string'&&Object.hasOwn(kinds,kind)&&axes.includes(axis)&&levels.includes(level));
    const group=report.cases.filter(r=>r.kind===kind&&r.level===level);
    const [minus,plus]=group.filter(r=>r.axis===axis);
    const pair=report.signPairs.find(r=>r.kind===kind&&r.axis===axis&&r.level===level);
    return {group,minus,plus,pair,counts:report.byLevelAndKind[level][kind]};
  }
  return Object.freeze({report,text,review});
}
