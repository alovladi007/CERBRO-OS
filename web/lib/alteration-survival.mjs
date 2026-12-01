import { parseCSV } from './csv.mjs';
import { kaplanMeier, logRank } from './stats.mjs';

function records(text, fields) {
  const lines = text.split(/\r?\n/).filter(line => !line.startsWith('#')).join('\n');
  const {headers, rows} = parseCSV(lines);
  const indexes = fields.map(field => headers.indexOf(field));
  if (indexes.includes(-1)) throw Error('Required columns: ' + fields.join(', '));
  const mapped = new Map();
  for (const row of rows) {
    const [id, ...values] = indexes.map(i => row[i].trim());
    if (!id || mapped.has(id)) throw Error('Empty or duplicate patient identifier: ' + id);
    mapped.set(id, values);
  }
  return mapped;
}

export function compareSurvival(clinical, alterations, landmarkMonths = null) {
  if (landmarkMonths !== null && (!Number.isFinite(landmarkMonths) || landmarkMonths < 0))
    throw Error('Landmark must be a finite nonnegative number of months.');
  const patients = records(clinical,['PATIENT_ID','OS_MONTHS','OS_STATUS']);
  const calls = records(alterations,['PATIENT_ID','ALTERATION_STATUS']);
  const excluded = {unknownAlteration:0, missingOutcome:0, unmatchedCalls:0};
  if (landmarkMonths !== null) excluded.atOrBeforeLandmark = 0;
  const time = [], event = [], group = [];
  for (const [id,[call]] of calls) {
    if (!['altered','unaltered','unknown',''].includes(call.toLowerCase())) throw Error('Invalid alteration status for ' + id);
    if (!patients.has(id)) excluded.unmatchedCalls++;
  }
  for (const [id,[duration,status]] of patients) {
    const call = calls.get(id)?.[0].toLowerCase();
    if (!call || call === 'unknown') { excluded.unknownAlteration++; continue; }
    if ([duration,status].some(v => /^(?:|na|n\/a|nan|unknown|\[not available\])$/i.test(v))) {
      excluded.missingOutcome++; continue;
    }
    const observed = /^(?:1|1:deceased|deceased)$/i.test(status);
    if (!observed && !/^(?:0|0:living|living)$/i.test(status)) throw Error('Invalid OS_STATUS for ' + id);
    if (!Number.isFinite(Number(duration)) || Number(duration)<0) throw Error('Invalid OS_MONTHS for ' + id);
    if (landmarkMonths !== null && Number(duration) <= landmarkMonths) {
      excluded.atOrBeforeLandmark++; continue;
    }
    time.push(Number(duration) - (landmarkMonths ?? 0)); event.push(Number(observed)); group.push(call);
  }
  const strata = ['altered','unaltered'].map(name => {
    const indices = group.flatMap((g,i) => g===name ? [i] : []);
    if (indices.length < 2) throw Error('At least two eligible patients are required in each group.');
    const times = indices.map(i => time[i]);
    return {name, lastMonth:times.reduce((a,b)=>Math.max(a,b),0), ...kaplanMeier(times,indices.map(i=>event[i]))};
  });
  let comparison = null;
  try {
    const test = logRank(time,event,group);
    if (Number.isFinite(test.p)) comparison = {chi2:test.chi2, df:test.df, p:test.p};
  } catch (error) {
    if (!/singular|collinear/i.test(error.message)) throw error;
  }
  return {...(landmarkMonths === null ? {} : {landmarkMonths}), clinicalPatients:patients.size, included:time.length, excluded,strata,comparison};
}
