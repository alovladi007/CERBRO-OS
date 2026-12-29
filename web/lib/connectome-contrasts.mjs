// Only the two-atlas aggregate is imported. The original maps are unnecessary on this route.
import { CONNECTOME_CONTRASTS } from './connectome-contrasts-evidence.mjs';

const repo = 'https://github.com/alovladi007/CERBRO-OS/blob/';
const protocol = 'be702f0a35293d9096c5936e15a459568f0b69f4';
const revision = '5de656328aa165b03be45f8d3ed0283bbdac4359';
export const contrastLinks = Object.freeze({
  plan:repo+protocol+'/docs/CONNECTOME-CONTRASTS-PLAN.md',
  results:repo+revision+'/docs/CONNECTOME-CONTRASTS-RESULTS.md',
  reader:repo+revision+'/scripts/connectome_contrasts.py',
  calculations:repo+revision+'/scripts/contrast_statistics.py',
  dataset:'https://doi.org/10.5281/zenodo.3905103',
  article:'https://doi.org/10.1016/j.neuroimage.2021.117864',
  license:'https://creativecommons.org/licenses/by/4.0/'
});

export const centers = Object.freeze({
  '64Ch1_5T':'1.5 T · 64 channels', '64Ch3T':'3 T · 64 channels',
  '64Ch7T':'7 T · 64 channels', '256Ch3T':'3 T · 256 channels'
});
export const atlases = Object.freeze({desikan:'Desikan',destrieux:'Destrieux'});
export const scenarios = Object.freeze({
  adjusted:'Adjusted · all sessions',raw:'Unadjusted · all sessions',firstSession:'Adjusted · first session'
});
export const comparators = Object.freeze({zero:'Zero difference',mismatch:'Different people'});
const repeat = '64Ch3T';
const pinned = {
  'atlas_labels.zip':[2728,'17284efcb169e115ce70b18a85b8a938783063df40f7c191980637884989f7d4'],
  'eeg-fmri_connectomes_desikan.zip':[33881215,'b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346'],
  'eeg-fmri_connectomes_destrieux.zip':[159927715,'c9383b108410c8cf412a68e6ed2fbf2e0570547b72a1ff5c75b49fdff5f13886']
};
const nByCenter = [16,26,9,21];
const keys = Object.keys(centers);
const pairs = n=>n*(n-1)/2;
const sum = values=>values.reduce((s,x)=>s+x,0);
const close = (a,b,tolerance=1e-12)=>Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<tolerance;
function check(valid) {
  if(!valid) throw new Error('Inconsistent paired contrast evidence or selection.');
}

// Every interval in this frozen report lies inside the displayed ±0.03% scale.
function interval(values) {
  check(Array.isArray(values) && values.length===2 && values.every(Number.isFinite) &&
    values[0]<=values[1] && values[0]>=-.0003 && values[1]<=.0003);
}

function counts(coverage) {
  check(coverage.repeatCenter===repeat && Object.keys(coverage.centers).length===4);
  const rows = keys.map((name,i)=>{
    const row=coverage.centers[name], n=nByCenter[i];
    const sessions = name===repeat ? 2*3+3*23 : n;
    const sessionPairs = name===repeat ? pairs(2)*3+pairs(3)*23 : 0;
    check(row.people===n && row.sessions===sessions && row.personPairs===pairs(n) &&
      row.sessionPairs===sessionPairs);
    return row;
  });
  for(const key of ['people','sessions','personPairs','sessionPairs'])
    check(sum(rows.map(r=>r[key]))===coverage.totals[key]);
}

function compare(row, other, kernel=false) {
  const ref = row[other.toLowerCase()+'Mse'];
  check(row.mse>=0 && row.zeroMse>0 && ref>0 && [row.mse,row.zeroMse,ref].every(Number.isFinite));
  check(close(row.gain,1-row.mse/row.zeroMse) && close(row['gainVs'+other],1-row.mse/ref));
  check(Math.abs(row.gain)<=.0003 && Math.abs(row['gainVs'+other])<=.0003);
  if(other==='Mismatch') check(ref>=row.zeroMse);
  if(other==='Swap') check((ref+row.mse)/2>=row.zeroMse);
  if(kernel) check(row.kernelMse>=0 && close(row.kernelGain,1-row.kernelMse/row.zeroMse));
}

function checkFolds(study, mode) {
  const {centers:sites,pooled} = study[mode], adjusted = mode==='adjusted';
  check(Object.keys(sites).length===keys.length);
  const rows=keys.map(name=>sites[name]);
  for(const row of [...rows,pooled]) compare(row,'Mismatch',adjusted);
  for(const measure of ['mse','zeroMse','mismatchMse',...(adjusted?['kernelMse']:[])])
    check(close(pooled[measure],sum(rows.map(row=>row[measure]))/rows.length));

  // The mismatch mean B + b² A and matched mean B + b² A - 2 b C
  // recover the held center's moments. All released slopes are nonzero.
  const moments=rows.map(r=>{
    check(Number.isFinite(r.slope) && r.slope!==0);
    const xx=(r.mismatchMse-r.zeroMse)/r.slope**2;
    const xy=(r.mismatchMse-r.mse)/(2*r.slope);
    check(xx>0 && Number.isFinite(xx) && xy**2<=xx*r.zeroMse);
    return {xx,xy};
  });
  rows.forEach((row,i)=>{
    const train=moments.filter((_,j)=>i!==j);
    // Subtracting near-equal MSEs loses precision before we divide by b².
    const recovered=sum(train.map(m=>m.xy))/sum(train.map(m=>m.xx));
    check(close(recovered,row.slope,4e-10));
  });
  if(adjusted) {
    interval(pooled.gain95);
    interval(pooled.gainVsMismatch95);
  } else {
    check(!('gain95' in pooled) && !('gainVsMismatch95' in pooled) && !('kernelMse' in pooled));
  }
}

export function verifyContrasts(report=CONNECTOME_CONTRASTS) {
  check(report.schema==='cerbro-connectome-contrasts-v1' && report.protocolCommit===protocol &&
    report.protocolSha256==='ce9a6ba4f5bd743e2b1846fe8d7546c57a5be33ee102833383d3ad57dd6207a6' &&
    report.manifestSha256==='5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c' &&
    report.primary==='desikan/adjusted/pooled/gain' && report.doi==='10.5281/zenodo.3905103' &&
    report.bootstrap.seed===3905113 && report.bootstrap.draws===10000 &&
    report.bootstrap.unit==='person within center' && Object.keys(report.results).length===2);
  check(Object.keys(report.files).length===3 && Object.keys(report.codeSha256).length===7 &&
    Object.values(report.codeSha256).every(digest=>/^[a-f0-9]{64}$/.test(digest)));
  for(const [name,[size,digest]] of Object.entries(pinned)) {
    const file=report.files[name];
    check(file?.bytes===size && file.sha256===digest && /^[a-f0-9]{32}$/.test(file.md5));
  }
  counts(report.coverage);
  for(const [atlas,n] of [['desikan',68],['destrieux',148]]) {
    const study=report.results[atlas];
    check(study.regions===n && study.edges===pairs(n));
    for(const mode of Object.keys(scenarios)) checkFolds(study,mode);
    // In the first-session check only one center can change its observations.
    for(const key of keys) {
      const measure=key===repeat ? 'slope' : 'zeroMse';
      check(close(study.adjusted.centers[key][measure],study.firstSession.centers[key][measure]));
    }
    compare(study.withinPerson,'Swap');
    interval(study.withinPerson.gain95);
    interval(study.withinPerson.gainVsSwap95);
  }
  const {identityCheck:test} = report.results.desikan.adjusted;
  check(test.draws===19999 && test.seed===3905114 && test.tieTolerance===1e-12 &&
    Number.isInteger(test.extreme) && test.extreme>=0 && test.extreme<=test.draws &&
    close(test.tail,(test.extreme+1)/(test.draws+1)) && !('identityCheck' in report.results.destrieux.adjusted));
  interval(test.gain95);
  return true;
}

export function makeContrastReview({atlas='desikan',scenario='adjusted',comparator='zero',center=repeat}={}) {
  for(const [key,labels] of [[atlas,atlases],[scenario,scenarios],[comparator,comparators],[center,centers]])
    check(typeof key==='string' && Object.hasOwn(labels,key));
  verifyContrasts();
  const report=structuredClone(CONNECTOME_CONTRASTS);
  const study=report.results[atlas], comparison=study[scenario];
  const primary=atlas==='desikan' && scenario==='adjusted' && comparator==='zero';
  const gainKey=comparator==='zero' ? 'gain' : 'gainVsMismatch';
  const mseKey=comparator+'Mse';
  const detail=(value,coverage)=>({
    ...value,...coverage,sessions:scenario==='firstSession'?coverage.people:coverage.sessions,
    selectedGain:value[gainKey],referenceMse:value[mseKey]
  });
  const rows=keys.map(key=>({
    key,name:centers[key],...detail(comparison.centers[key],report.coverage.centers[key])
  }));
  const pooled=detail(comparison.pooled,report.coverage.totals);
  const ci=scenario==='adjusted' ? pooled[gainKey+'95'] : null;
  const selected=rows.find(row=>row.key===center);
  const main=report.results.desikan.adjusted;
  return {
    selection:{atlas,scenario,comparator,center},primary,report,study,rows,pooled,ci,selected,
    trainingPeople:pooled.people-selected.people,lowerErrors:rows.filter(row=>row.selectedGain>0).length,
    primaryPass:main.pooled.gain95[0]>0 && main.identityCheck.tail<.05
  };
}

export function contrastExport(selection={}) {
  const {report,selection:chosen}=makeContrastReview(selection);
  return {
    schema:'cerbro-contrast-review-v1',selection:chosen,links:contrastLinks,
    units:'Gain is 1 − model MSE / reference MSE as a fraction. Positive favors the model.',
    method:'Alpha imaginary coherency to fMRI on corresponding edges. One signed slope fitted on three centers. Equal center weights before pooling. Full session means within person except in the first-session check.',
    controls:'Mismatches exclude both target people. Swaps reverse the two EEG sessions of one person. The whole-map kernel comparator uses adjusted alpha maps only.',
    uncertainty:'Participant resampling within center with all slopes refitted. Intervals condition on the available centers and sessions.',
    limits:'Exploratory reuse of one cohort. Processed connectivity matrices. No diagnostic or prospective validation.',
    report
  };
}

export function contrastCsv(selection={}) {
  const {selection:{atlas,scenario},rows,pooled}=makeContrastReview(selection);
  const header=['atlas','scenario','center','people','sessions_used','person_pairs','slope','matched_mse',
    'zero_mse','mismatch_mse','gain_vs_zero','gain_vs_mismatch','kernel_mse','kernel_gain_vs_zero',
    'gain_vs_zero_p025','gain_vs_zero_p975','gain_vs_mismatch_p025','gain_vs_mismatch_p975','protocol_commit'];
  // Only whitelisted identifiers and numeric fields. Empty cells denote unavailable estimates.
  return [header,...[...rows,pooled].map(r=>[
    atlas,scenario,r.key??'equal_centers',r.people,r.sessions,r.personPairs,r.slope,r.mse,r.zeroMse,
    r.mismatchMse,r.gain,r.gainVsMismatch,r.kernelMse,r.kernelGain,r.gain95?.[0],r.gain95?.[1],
    r.gainVsMismatch95?.[0],r.gainVsMismatch95?.[1],protocol
  ])].map(row=>row.join(',')).join('\r\n')+'\r\n';
}
