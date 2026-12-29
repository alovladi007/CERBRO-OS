// Enforce aggregate coverage and arithmetic before displaying a verified replay.
// This cross-check uses the earlier motor inventory, without loading its fitted results.
const RELEASE = {
  baseline: [218, 278050848, 136120320],
  unilateralExecution: [327, 835261248, 411652096],
  unilateralImagery: [327, 833940288, 410996736],
  bilateralExecution: [327, 832247808, 410157056],
  bilateralImagery: [327, 834208608, 411129856],
};
const PIN = '7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208';
const COUNTS = [
  'files', 'bytes', 'samples', 'seconds', 'channelSeconds', 'hz128Files', 'hz160Files',
  'hz128Seconds', 'hz160Seconds', 'clockFailures', 'flatChannelSeconds', 'allFlatSeconds',
  'railChannelSeconds', 'railSamples', 'outOfRangeSamples', 'largeChannelSeconds', 'flaggedSeconds',
];
const TRIALS = [
  'recordings', 'controls', 'skipped', 'swapsDetected', 'swapMisses', 'delaysDetected',
  'delayMisses', 'falseAlarms', 'abstentions', 'faultAbstentions', 'exactRecoveries', 'correctedRecordings',
];

function check(condition, message) {
  if (!condition) throw new Error('EEG reliability evidence: ' + message);
}
function keys(row, expected) {
  check(row && typeof row === 'object' && !Array.isArray(row)
    && Object.keys(row).length === expected.length && expected.every(k => Object.hasOwn(row, k)),
  'unexpected record structure');
}
function counts(row, names) {
  check(names.every(k => Number.isSafeInteger(row[k]) && row[k] >= 0), 'invalid count');
}
function group(row, expected) {
  keys(row, [...COUNTS, 'participants']);
  counts(row, COUNTS);
  check(row.participants === 109 && row.files === expected[0] && row.bytes === expected[1]
    && row.samples === expected[2], 'recording inventory changed');
  check(row.hz128Files + row.hz160Files === row.files
    && row.hz128Seconds + row.hz160Seconds === row.seconds
    && row.seconds * 64 === row.channelSeconds
    && 64 * (128 * row.hz128Seconds + 160 * row.hz160Seconds) === row.samples
    && row.hz128Seconds >= row.hz128Files && row.hz160Seconds >= row.hz160Files
    && Boolean(row.hz128Files) === Boolean(row.hz128Seconds)
    && Boolean(row.hz160Files) === Boolean(row.hz160Seconds), 'clock or sample mismatch');
  check(row.flaggedSeconds <= row.seconds && row.allFlatSeconds * 64 <= row.flatChannelSeconds
    && row.clockFailures <= row.files && row.railSamples + row.outOfRangeSamples <= row.samples
    && row.railChannelSeconds <= row.railSamples + row.outOfRangeSamples
    && row.railSamples + row.outOfRangeSamples <= row.railChannelSeconds * 160
    && row.flatChannelSeconds + row.largeChannelSeconds <= row.flaggedSeconds * 64
    && row.railChannelSeconds <= row.flaggedSeconds * 64
    && row.flatChannelSeconds + row.largeChannelSeconds + row.railChannelSeconds >= row.flaggedSeconds,
  'invalid signal-quality denominators');
}
function trial(row) {
  keys(row, [...TRIALS, 'rawRmseUv', 'correctedRmseUv']);
  counts(row, TRIALS);
  check(row.recordings + row.skipped === 109 && row.controls === row.recordings
    && row.swapsDetected + row.swapMisses === row.recordings
    && row.delaysDetected + row.delayMisses === row.recordings
    && row.falseAlarms <= row.controls && row.abstentions <= row.controls
    && row.faultAbstentions + row.correctedRecordings === row.recordings
    && row.exactRecoveries <= Math.min(row.swapsDetected, row.delaysDetected, row.correctedRecordings),
  'unaccounted fault or control outcomes');
  for (const error of [row.rawRmseUv, row.correctedRmseUv]) {
    check(row.correctedRecordings ? Number.isFinite(error) && error >= 0 : error === null,
      'invalid paired error');
  }
}

export function validateReliability(report) {
  keys(report, ['schema', 'scope', 'source', 'protocol', 'scriptSha256', 'numpyVersion',
    'totals', 'groups', 'crossCheck', 'replay', 'limitations']);
  keys(report.source, ['title', 'doi', 'license', 'indexSha256']);
  check(report.schema === 'eeg-reliability-v1' && ['all', 'imagery'].includes(report.scope)
    && report.protocol === 'cdc3da6a38cccd5ef232b1c7391f41603b5a4868'
    && /^[a-f0-9]{64}$/.test(report.scriptSha256) && report.source.indexSha256 === PIN
    && report.source.doi === 'https://doi.org/10.13026/C28G6P' && report.source.license === 'ODC-By 1.0'
    && typeof report.source.title === 'string' && typeof report.numpyVersion === 'string'
    && Array.isArray(report.limitations) && report.limitations.length >= 4
    && report.limitations.every(s => typeof s === 'string' && s.length > 0), 'unrecognized study');
  const selected = report.scope === 'all' ? Object.keys(RELEASE) : ['unilateralImagery'];
  keys(report.groups, selected);
  for (const key of selected) group(report.groups[key], RELEASE[key]);
  group(report.totals, report.scope === 'all' ? [1526, 3613708800, 1780056064] : RELEASE.unilateralImagery);
  for (const field of COUNTS) {
    check(selected.reduce((n,k) => n + report.groups[k][field], 0) === report.totals[field],
      'group sum changed');
  }
  keys(report.crossCheck, ['method', 'files', 'samples']);
  check(/^MNE \d+\.\d+\.\d+$/.test(report.crossCheck.method)
    && report.crossCheck.files === report.totals.files && report.crossCheck.samples === report.totals.samples,
  'incomplete comparison with the second reader');
  keys(report.replay, ['r04', 'r12']);
  trial(report.replay.r04);
  trial(report.replay.r12);
  return report;
}
