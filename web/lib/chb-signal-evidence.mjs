// Public aggregate only. Exact LF-delimited bytes from docs/CHB-SIGNAL-RESULTS.json,
// so the local export retains the Python report's original numeric representation.
export const CHB_SIGNAL_SHA256 = 'f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976';
const text = String.raw`{
  "attribution": "Guttag J (2010). CHB-MIT Scalp EEG Database v1.0.0. PhysioNet.",
  "checks": {
    "evaluationChecks": 30,
    "independentEventChecks": 37,
    "verifiedBinaryAnnotations": 22,
    "verifiedEventBoundaries": 48,
    "verifiedRecordings": 44
  },
  "coverage": {
    "bytes": 3028022528,
    "checkedChannelSeconds": 30184,
    "clockDiscrepancies": 0,
    "files": 44,
    "markerDifferences": 0,
    "maximumChannels": 8,
    "maximumClockShiftSeconds": 0,
    "maximumMarkerShiftSamples": 0,
    "minimumChannels": 8,
    "qualityFraction": 0.991400117555349,
    "qualitySeconds": 237824,
    "readyFraction": 0.9788442058135706,
    "readySeconds": 234812,
    "samples": 491288576,
    "seconds": 239887,
    "summarySeconds": 239887,
    "unreadyAfterWarmup": 2435,
    "warmupSeconds": 2640
  },
  "development": {
    "calibrationFiles": 7,
    "exposure": {
      "bytes": 1066218752,
      "checkedChannelSeconds": 10704,
      "clockDiscrepancies": 0,
      "files": 14,
      "markerDifferences": 0,
      "maximumChannels": 8,
      "maximumClockShiftSeconds": 0,
      "maximumMarkerShiftSamples": 0,
      "minimumChannels": 8,
      "qualityFraction": 0.9885814204572126,
      "qualitySeconds": 84239,
      "readyFraction": 0.9766464817161902,
      "readySeconds": 83222,
      "samples": 174514176,
      "seconds": 85212,
      "summarySeconds": 85212,
      "unreadyAfterWarmup": 1150,
      "warmupSeconds": 840
    },
    "people": 7,
    "positiveOnly": {
      "alarms": 19,
      "events": 7,
      "falseAlarms": 19,
      "falseAlarmsPerHour": 1.4927653259422535,
      "latencySeconds": {
        "early": 0,
        "max": null,
        "median": null,
        "min": null
      },
      "matched": 0,
      "missed": 7,
      "precision": 0.0,
      "sensitivity": 0.0
    }
  },
  "doi": "10.13026/C2K01R",
  "evaluation": {
    "alarms": 33,
    "background": {
      "falseAlarms": 15,
      "falseAlarmsPerHour": 0.6814998043843155,
      "files": 15,
      "seconds": 79237
    },
    "events": 17,
    "exposure": {
      "bytes": 1961803776,
      "checkedChannelSeconds": 19480,
      "clockDiscrepancies": 0,
      "files": 30,
      "markerDifferences": 0,
      "maximumChannels": 8,
      "maximumClockShiftSeconds": 0,
      "maximumMarkerShiftSamples": 0,
      "minimumChannels": 8,
      "qualityFraction": 0.992952965896234,
      "qualitySeconds": 153585,
      "readyFraction": 0.9800549539356715,
      "readySeconds": 151590,
      "samples": 316774400,
      "seconds": 154675,
      "summarySeconds": 154675,
      "unreadyAfterWarmup": 1285,
      "warmupSeconds": 1800
    },
    "falseAlarms": 29,
    "falseAlarmsPerHour": 0.6749636334249233,
    "latencySeconds": {
      "early": 0,
      "max": 15,
      "median": 11.0,
      "min": 8
    },
    "matched": 4,
    "meanParticipantSensitivity": 0.26666666666666666,
    "missed": 13,
    "people": 15,
    "precision": 0.12121212121212122,
    "sensitivity": 0.23529411764705882,
    "uncertainty": {
      "draws": 10000,
      "falseAlarmsPerHour": [
        0.23314628040610494,
        1.4763395290724233
      ],
      "meanParticipantSensitivity": [
        0.06666666666666667,
        0.5333333333333333
      ],
      "method": "PCG64 percentile 95% linear",
      "seed": 189256,
      "sensitivity": [
        0.05555555555555555,
        0.4666666666666667
      ],
      "unit": "participant"
    }
  },
  "license": "Open Data Commons Attribution License 1.0",
  "manifestSha256": "f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b",
  "methodSha256": "95bec1c6fc7fc979931d39e0f9184dfc3045d38ee8c4bcd62f0ffe6a26ad40e6",
  "protocolCommit": "81acf226309d85a66d91bac45409483ab5f23a4d",
  "protocolSha256": "8459c5e55095e4fce6ffa62581972b60053999a34ec7239b5be199f5bad6c194",
  "receiptSetSha256": "1d6198f859e0feb2e5b5605046b3459a663f44ebf87d7603677c433de7bb4501",
  "release": "chbmit/1.0.0",
  "reportSha256": "5ac7c1de4bc90c88d5ece8d50866998a4c44e50b63487534be67c41a6a9aafcf",
  "schema": "cerbro-chb-signal-v1",
  "scope": "Retrospective enriched research sample. No clinical use, forecasting or prospective inference.",
  "software": {
    "node": "v24.24.0",
    "numpy": "2.3.5",
    "python": "3.12.16"
  },
  "threshold": 4.916757947135587
}
`;
const requireEvidence = ok => { if (!ok) throw Error('CHB-MIT aggregate verification failed.'); };
const count = n => Number.isSafeInteger(n) && n >= 0;
const same = (a,b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) < 1e-12;

function exposure(x, people, seconds) {
  requireEvidence(x.files===2*people && x.seconds===seconds && x.summarySeconds===seconds &&
    x.minimumChannels===8 && x.maximumChannels===8 && x.samples===seconds*256*8 &&
    x.warmupSeconds===60*x.files && x.readySeconds+x.unreadyAfterWarmup+x.warmupSeconds===seconds &&
    x.readySeconds<=x.qualitySeconds && x.qualitySeconds<=seconds && x.bytes>=2*x.samples &&
    x.checkedChannelSeconds>0 && x.checkedChannelSeconds<=seconds*8 &&
    same(x.readyFraction,x.readySeconds/seconds) && same(x.qualityFraction,x.qualitySeconds/seconds));
  for (const k of ['clockDiscrepancies','markerDifferences','maximumClockShiftSeconds','maximumMarkerShiftSamples']) {
    requireEvidence(x[k]===0);
  }
}

function events(m, expected, seconds) {
  const t = m.latencySeconds;
  requireEvidence([m.matched,m.missed,m.alarms,m.falseAlarms,t.early].every(count) &&
    m.events===expected && m.matched+m.missed===expected && m.matched+m.falseAlarms===m.alarms &&
    same(m.sensitivity,m.matched/expected) && same(m.precision,m.matched/m.alarms) &&
    same(m.falseAlarmsPerHour,3600*m.falseAlarms/seconds) && t.early<=m.matched);
  if (m.matched) {
    requireEvidence([t.min,t.median,t.max].every(Number.isFinite) && t.min<=t.median && t.median<=t.max &&
      (t.min<0)===(t.early>0));
  } else requireEvidence([t.min,t.median,t.max].every(n=>n===null));
}

// Arithmetic checks are distinct from provenance. They cannot authenticate an untrusted report.
export function reconcileCHBSignal(r) {
  const {coverage:c,development:d,evaluation:e,checks:k} = r;
  const {background:bg,uncertainty:u} = e;
  requireEvidence(r.schema==='cerbro-chb-signal-v1' && r.release==='chbmit/1.0.0' &&
    r.protocolCommit==='81acf226309d85a66d91bac45409483ab5f23a4d' &&
    r.manifestSha256==='f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b' &&
    Number.isFinite(r.threshold) && r.threshold>=1.5 && d.people===7 && d.calibrationFiles===7 && e.people===15);
  exposure(c,22,239887);
  exposure(d.exposure,d.people,85212);
  exposure(e.exposure,e.people,154675);
  for (const key of ['bytes','samples','files','seconds','summarySeconds','checkedChannelSeconds',
    'warmupSeconds','unreadyAfterWarmup','readySeconds','qualitySeconds']) {
    requireEvidence([c,d.exposure,e.exposure].every(x=>count(x[key])) && c[key]===d.exposure[key]+e.exposure[key]);
  }
  // The frozen positive development subset has 45,821 decoded seconds. Only those files were scored.
  events(d.positiveOnly,7,45821);
  events(e,17,e.exposure.seconds);
  requireEvidence(k.verifiedRecordings===c.files && k.verifiedBinaryAnnotations===d.people+e.people &&
    k.verifiedEventBoundaries===2*(d.positiveOnly.events+e.events) && k.evaluationChecks===e.exposure.files &&
    k.independentEventChecks===e.exposure.files+d.people && bg.files===e.people && bg.seconds===79237 &&
    count(bg.falseAlarms) && bg.falseAlarms<=e.falseAlarms && same(bg.falseAlarmsPerHour,3600*bg.falseAlarms/bg.seconds) &&
    u.unit==='participant' && u.draws===10000 && u.seed===189256);
  for (const key of ['sensitivity','meanParticipantSensitivity','falseAlarmsPerHour']) {
    const pair = u[key];
    requireEvidence(Array.isArray(pair) && pair.length===2 && pair.every(Number.isFinite) &&
      Number.isFinite(e[key]) && 0<=pair[0] && pair[0]<=e[key] && e[key]<=pair[1] &&
      (key==='falseAlarmsPerHour' || pair[1]<=1));
  }
}

function freeze(obj) {
  if (obj && typeof obj==='object') {
    for (const child of Object.values(obj)) freeze(child);
    Object.freeze(obj);
  }
  return obj;
}

function target(point,[low,high],test) {
  return Object.freeze({meets:test(point),interval:test(low)===test(high)
    ? test(low) ? 'meets' : 'misses' : 'crosses'});
}

// Only the two comparison limits vary. No signals, individual alarms or interval arrays are available here.
function compare(e,minimumPercent,maximumRate) {
  if (!Number.isFinite(minimumPercent) || minimumPercent<0 || minimumPercent>100 ||
      !Number.isFinite(maximumRate) || maximumRate<0) {
    throw Error('Enter a sensitivity from 0 to 100 and a nonnegative false alarm rate.');
  }
  return Object.freeze({
    sensitivity:target(e.sensitivity,e.uncertainty.sensitivity,value=>value*100>=minimumPercent),
    falseAlarmsPerHour:target(e.falseAlarmsPerHour,e.uncertainty.falseAlarmsPerHour,value=>value<=maximumRate),
  });
}

// Synchronous arithmetic check for the server's aggregate inventory. The review
// panel also verifies the original serialized bytes before allowing an export.
export function chbSignalSummary() {
  const report=JSON.parse(text);
  reconcileCHBSignal(report);
  const {coverage:c,evaluation:e}=report;
  return Object.freeze({files:c.files,samples:c.samples,people:e.people,events:e.events,
    matched:e.matched,missed:e.missed,alarms:e.alarms,falseAlarms:e.falseAlarms});
}

export async function readCHBSignalEvidence(raw=text) {
  if (!globalThis.crypto?.subtle) throw Error('Open the app on localhost or HTTPS to verify the public aggregate.');
  requireEvidence(typeof raw==='string' && raw.length===text.length);
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  const sha256 = Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  requireEvidence(sha256===CHB_SIGNAL_SHA256);
  const report = freeze(JSON.parse(raw));
  reconcileCHBSignal(report);
  return Object.freeze({text:raw,sha256,report,compare:(minimumPercent,maximumRate)=>
    compare(report.evaluation,minimumPercent,maximumRate)});
}

// The earlier benchmark and extension share only the evaluation partition.
// The positive-only calibration subset is nested inside the development exposure.
export function chbInputPartitions() {
  const report=JSON.parse(text);
  reconcileCHBSignal(report);
  return ['development','evaluation'].map(part=>{
    const {people,exposure:{files,samples,bytes,seconds}}=report[part];
    return Object.freeze({part,people,files,samples,bytes,seconds});
  });
}
