// Aggregate-only repeat-session sensitivity analysis. Source calculations use scripts/fmri_repeatability.py.
import { evidence } from './connectome-evidence.mjs';

const protocol='0cf7e07666a9e7b8609e6ad792002475112ca656';
const reportRevision='3f53188fdba1cba906172187911d26ee26116e02';
const measures=['fmri','eegImaginaryCoherency'];
const atlases=['desikan','destrieux'];
const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const sources={
  desikan:{name:'Desikan',regions:68,bytes:33881215,
    sha256:'b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346',
    fmri:{withinMse:0.04249737716192761,betweenMse:0.06392315957693188,
      contrast:0.3351802782717306,conditional95:[0.2839095150535388,0.3852597427473145]},
    eegImaginaryCoherency:{withinMse:0.0005085114091310958,betweenMse:0.001292777468372509,
      contrast:0.6066520174030677,conditional95:[0.5215458798121239,0.6892114808401579]}},
  destrieux:{name:'Destrieux',regions:148,bytes:159927715,
    sha256:'c9383b108410c8cf412a68e6ed2fbf2e0570547b72a1ff5c75b49fdff5f13886',
    fmri:{withinMse:0.03908039419639491,betweenMse:0.05830901309536194,
      contrast:0.3297709544066443,conditional95:[0.28448610817004294,0.37364607581756776]},
    eegImaginaryCoherency:{withinMse:0.00043954122660031295,betweenMse:0.0010517379698131543,
      contrast:0.5820810513493211,conditional95:[0.48697960385503664,0.6696332493785017]}}
};

const pairs=n=>n*(n-1)/2;
function check(valid) {
  if(!valid)throw Error('Inconsistent repeat-session evidence.');
}

export function checkContrast({withinMse,betweenMse,contrast,conditional95}) {
  const computed=1-withinMse/betweenMse;
  check([withinMse,betweenMse,contrast,computed].every(Number.isFinite) &&
    withinMse>=0 && betweenMse>0 && Math.abs(contrast-computed)<1e-12 &&
    Array.isArray(conditional95) && conditional95.length===2 &&
    Number.isFinite(conditional95[0]) && Number.isFinite(conditional95[1]) &&
    conditional95[0]<=conditional95[1] && conditional95[1]<=1);
  return {withinMse,betweenMse,contrast:computed,conditional95:[...conditional95]};
}

export function repeatReport(selectedMeasure='fmri',original=evidence) {
  check(measures.includes(selectedMeasure));
  const twoSessions=3, threeSessions=23, people=twoSessions+threeSessions;
  const sessions=2*twoSessions+3*threeSessions;
  const withinPairs=twoSessions*pairs(2)+threeSessions*pairs(3);
  const singletonPeople=16+9+21;
  check(original.participants===people+singletonPeople && original.sites['64Ch3T']===people &&
    original.sites['64Ch1_5T']===16 && original.sites['64Ch7T']===9 && original.sites['256Ch3T']===21);
  const matchedSessions=sessions+singletonPeople;
  const results=atlases.map(atlas=>{
    const item=sources[atlas], full=original.studies[atlas+'-full'];
    check(full.sessions===matchedSessions && full.edges===pairs(item.regions));
    const row={atlas,name:item.name,regions:item.regions,edges:full.edges,
      archive:'eeg-fmri_connectomes_'+atlas+'.zip',bytes:item.bytes,sha256:item.sha256};
    for(const key of measures) row[key]=checkContrast(item[key]);
    return row;
  });
  return {
    schema:'cerbro-session-repeatability-v1',selectedMeasure,protocol,
    protocolUrl:repo+protocol+'/docs/FMRI-REPEATABILITY-PLAN.md',
    reportUrl:repo+reportRevision+'/docs/FMRI-REPEATABILITY.md',
    doi:original.doi,attribution:original.attribution,license:original.license,licenseUrl:original.licenseUrl,
    participants:original.participants,matchedSessions,singletonPeople,
    repeated:{center:'64Ch3T',people,sessions,twoSessions,threeSessions,withinPairs,
      personPairs:pairs(people),crossPersonSessionPairs:pairs(sessions)-withinPairs},
    method:'Full sessions. One minus within-person MSE divided by same-site between-person MSE. Equal weight per person within and per distinct person pair between. EEG averages five bands.',
    bootstrap:{unit:'person',resamples:10000,seed:3905103,interval:'Conditional 2.5th and 97.5th percentiles'},
    limitations:'One acquisition group with repeats. Both atlases use the same sessions. This cannot establish cross-modal prediction, new-site performance or raw-image alignment quality.',
    results
  };
}
