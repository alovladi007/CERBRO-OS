// Immutable aggregate. Guttag J. CHB-MIT 1.0.0, PhysioNet, ODC-By 1.0.
// The app receives no clinical records, person codes, event coordinates or additional waveform data.
import {readCHBSignalEvidence} from './chb-signal-evidence.mjs';

export const ENRICHMENT_SHA256='a9000a2da695a3ec9bf7dc1fb7530d81620699b6958248a6adb3fcb6d1bbbfda';
const text=String.raw`{
  "contrast": {
    "eventPairing": {
      "estimate": 0.22570591564073178,
      "mixInterval95": [
        0.1489084961474096,
        0.3321267942211168
      ]
    },
    "fileAllocation": {
      "estimate": -0.00665757932362637,
      "mixInterval95": [
        -0.03425385621465544,
        0.051884762539487636
      ]
    },
    "firstInList": {
      "estimate": -0.044535797694417525,
      "mixInterval95": [
        -0.1347528329121805,
        0.02412889078456834
      ]
    },
    "netDifference": {
      "estimate": 0.1745125386226879,
      "mixInterval95": [
        0.06014053556213407,
        0.3087922747840134
      ]
    },
    "rateRatio": {
      "estimate": 1.7890932095522871,
      "mixInterval95": [
        1.1743235354047494,
        3.0482942523686596
      ]
    }
  },
  "designs": {
    "balancedPairs": {
      "eventCountDesign": {
        "distinctTotals": 12,
        "interval95": [
          15,
          23
        ],
        "maximum": 26,
        "median": 18,
        "minimum": 15,
        "probabilityAtLeastObserved": 0.6666666666666666
      },
      "events": 18.005494505494507,
      "eventsPerHour": 0.44020413452971735,
      "files": 30,
      "mixInterval95": [
        0.3039125266753794,
        0.662445451643155
      ],
      "positiveFiles": 15,
      "seconds": 147249.36713515662
    },
    "eligible": {
      "events": 128,
      "eventsPerHour": 0.22115579821261191,
      "files": 473,
      "mixInterval95": [
        0.12071520815148759,
        0.3980829151893797
      ],
      "positiveFiles": 92,
      "seconds": 2083599
    },
    "observed": {
      "events": 17,
      "eventsPerHour": 0.39566833683529984,
      "files": 30,
      "mixInterval95": [
        0.29069252758928926,
        0.5605622556220621
      ],
      "positiveFiles": 15,
      "seconds": 154675
    },
    "uniformPairs": {
      "eventCountDesign": {
        "distinctTotals": 50,
        "interval95": [
          3,
          17
        ],
        "maximum": 49,
        "median": 9,
        "minimum": 0,
        "probabilityAtLeastObserved": 0.031474395802062766
      },
      "events": 9.031032513233617,
      "eventsPerHour": 0.21449821888898557,
      "files": 30,
      "mixInterval95": [
        0.10799091182443069,
        0.42716122194581396
      ],
      "positiveFiles": 6.225454419927329,
      "seconds": 151571.0350232213
    }
  },
  "license": "Open Data Commons Attribution License 1.0",
  "manifestSha256": "f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b",
  "missing": {
    "events": 111,
    "files": 443,
    "positiveFiles": 77,
    "seconds": 1928924
  },
  "observedFractions": {
    "events": 0.1328125,
    "files": 0.06342494714587738,
    "positiveFiles": 0.16304347826086957,
    "seconds": 0.07423453361227376
  },
  "participantResampling": {
    "draws": 10000,
    "generator": "PCG64",
    "quantiles": "linear",
    "seed": 358917
  },
  "people": 15,
  "performanceOuterBounds": {
    "additionalAlarmCap": 317056,
    "additionalMatchCap": 111,
    "falseAlarmsPerHour": [
      0.05010561053254489,
      547.8530177831723
    ],
    "precision": [
      1.2614754848007973e-05,
      0.7986111111111112
    ],
    "sensitivity": [
      0.03125,
      0.8984375
    ]
  },
  "protocolCommit": "b4c009b8e5c451621aead2382d841c55178245c7",
  "protocolSha256": "d47654f4cd6912ef23602dfd2710c177952f15e1913672357d21fc23c67206c4",
  "schema": "cerbro-chb-enrichment-v1",
  "scope": "Finite text-inventory comparison. Hypothetical durations outside the original signal evaluation. Performance bounds are conditional extremes. No new waveform analysis or clinical inference.",
  "scriptSha256": "431b30342c6b86dd94765baad912ac71b3558e25eb62182b59306642411b58f0",
  "selectorSha256": "c0d4c8ed6119a02c291f2eb9041114d564283f7f07dce03b9830179c0535eb53",
  "signalAggregateSha256": "f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976",
  "software": {
    "numpy": "2.3.5",
    "python": "3.12.16"
  },
  "source": "Guttag J. CHB-MIT Scalp EEG Database 1.0.0. PhysioNet (2010). DOI 10.13026/C2K01R."
}
`;
const stages=['eligible','uniformPairs','balancedPairs','observed'];
const pairs={fileAllocation:[0,1],eventPairing:[1,2],firstInList:[2,3],netDifference:[0,3]};
const verify=ok=>{ if (!ok) throw Error('The CHB-MIT sampling evidence could not be verified.'); };
const same=(x,y)=>Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<1e-12;
const whole=x=>Number.isSafeInteger(x) && x>=0;
const interval=(row,estimate)=>Array.isArray(row) && row.length===2 && row.every(Number.isFinite) &&
  row[0]<=estimate && estimate<=row[1];
const bounds=(row,lo,hi)=>Array.isArray(row) && row.length===2 && same(row[0],lo) && same(row[1],hi);

function checkDesign(d,i,observedEvents) {
  verify(Number.isFinite(d.events) && d.events>0 && whole(d.files) && d.files>=30 &&
    Number.isFinite(d.positiveFiles) && d.positiveFiles>0 && d.positiveFiles<=Math.min(d.events,d.files) &&
    Number.isFinite(d.seconds) && 600*d.files<=d.seconds && d.seconds<=14400*d.files &&
    same(d.eventsPerHour,d.events*3600/d.seconds) && interval(d.mixInterval95,d.eventsPerHour));
  if (i) verify(d.files===30);
  if (i>=2) verify(d.positiveFiles===15);
  if (i===0 || i===3) {
    verify([d.seconds,d.positiveFiles,d.events].every(whole) && !d.eventCountDesign);
    return;
  }
  const x=d.eventCountDesign;
  verify([x.minimum,x.maximum,x.median,x.distinctTotals].every(whole) && x.minimum<=d.events && d.events<=x.maximum &&
    x.minimum<=observedEvents && observedEvents<=x.maximum && x.distinctTotals>0 &&
    x.distinctTotals<=x.maximum-x.minimum+1 && interval(x.interval95,x.median) &&
    x.interval95.every(whole) && x.minimum<=x.interval95[0] && x.interval95[1]<=x.maximum &&
    Number.isFinite(x.probabilityAtLeastObserved) && x.probabilityAtLeastObserved>=0 && x.probabilityAtLeastObserved<=1);
}

export function reconcileEnrichment(r,signal) {
  const {designs,missing:m,performanceOuterBounds:b,contrast:c}=r;
  const {observed:s,eligible:all}=designs, e=signal.evaluation;
  verify(r.schema==='cerbro-chb-enrichment-v1' && r.people===15 && r.people===e.people &&
    r.protocolCommit==='b4c009b8e5c451621aead2382d841c55178245c7' && r.manifestSha256===signal.manifestSha256 &&
    r.participantResampling.draws===10000 && r.participantResampling.seed===358917 &&
    r.participantResampling.generator==='PCG64' && r.participantResampling.quantiles==='linear' &&
    s.seconds===e.exposure.seconds && s.files===e.exposure.files && s.events===e.events &&
    s.files-s.positiveFiles===e.background.files);
  stages.forEach((key,i)=>checkDesign(designs[key],i,e.events));
  for (const key of ['events','seconds','files','positiveFiles']) {
    verify(whole(m[key]) && m[key]+s[key]===all[key] && same(s[key]/all[key],r.observedFractions[key]));
  }
  for (const [key,[from,to]] of Object.entries(pairs)) {
    const delta=designs[stages[to]].eventsPerHour-designs[stages[from]].eventsPerHour;
    verify(same(c[key].estimate,delta) && interval(c[key].mixInterval95,delta));
  }
  verify(same(c.netDifference.estimate,c.fileAllocation.estimate+c.eventPairing.estimate+c.firstInList.estimate) &&
    same(c.rateRatio.estimate,s.eventsPerHour/all.eventsPerHour) &&
    same(c.rateRatio.estimate,r.observedFractions.events/r.observedFractions.seconds) &&
    interval(c.rateRatio.mixInterval95,c.rateRatio.estimate));
  // Per-file alarm cap is floor((duration-58)/6) for eligible durations.
  // The possible total rounding remainder ranges from 0 to 5 seconds per file.
  const {additionalAlarmCap:a,additionalMatchCap:h}=b;
  verify(whole(a) && whole(h) && h<=Math.min(a,m.events) &&
    6*a>=m.seconds-63*m.files && 6*a<=m.seconds-58*m.files &&
    bounds(b.sensitivity,e.matched/all.events,(e.matched+h)/all.events) &&
    bounds(b.precision,e.matched/(e.alarms+a),(e.matched+h)/(e.alarms+h)) &&
    bounds(b.falseAlarmsPerHour,e.falseAlarms*3600/all.seconds,(e.falseAlarms+a)*3600/all.seconds));
}

function freeze(obj) {
  if (obj && typeof obj==='object') {
    for (const value of Object.values(obj)) freeze(value);
    Object.freeze(obj);
  }
  return obj;
}

function contrast(report,key) {
  if (!Object.hasOwn(pairs,key)) throw Error('Select one of the registered comparisons.');
  const [from,to]=pairs[key].map(i=>stages[i]);
  return Object.freeze({from,to,...report.contrast[key]});
}

function minimumMatches(report,evaluation,percent) {
  if (!Number.isInteger(percent) || percent<0 || percent>100) {
    throw Error('Enter a whole percentage from 0 to 100.');
  }
  // This is an integer feasibility check, never a prediction for any missing event.
  const minimumTotal=Math.ceil(percent*report.designs.eligible.events/100);
  const needed=Math.max(0,minimumTotal-evaluation.matched);
  const cap=report.performanceOuterBounds.additionalMatchCap;
  return Object.freeze({minimumTotal,needed,cap,status:needed>cap ? 'excluded' : needed ? 'unknown' : 'covered'});
}

export async function readCHBEnrichment(raw=text) {
  if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or localhost to check the study digests.');
  verify(typeof raw==='string' && raw.length===text.length);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  const sha256=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  verify(sha256===ENRICHMENT_SHA256);
  const report=freeze(JSON.parse(raw));
  const signal=await readCHBSignalEvidence();
  verify(report.signalAggregateSha256===signal.sha256);
  reconcileEnrichment(report,signal.report);
  const evaluation=signal.report.evaluation;
  return Object.freeze({text:raw,sha256,report,evaluation,compare:key=>contrast(report,key),
    minimumMatches:percent=>minimumMatches(report,evaluation,percent)});
}
