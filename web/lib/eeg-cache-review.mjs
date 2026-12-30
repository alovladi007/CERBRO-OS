// Read only the small sorted JSON emitted by scripts/eeg_cache_recovery.py.
import { snapshot } from './input-checks.mjs';

const {phys, bnci, cho} = snapshot.studies;
const releases = {
  source: ['PhysioNet', phys.recordings, phys.indexSha256],
  graz: ['Graz', bnci.recordings, bnci.manifestSha256],
  cho: ['Cho', cho.reducedFiles, cho.manifestSha256],
};
const names = Object.keys(releases);
const scope = 'Recording inputs only. No training, scoring, eligibility or transfer approval.';
const pilotDigest = '084df384caf4acb7847cadbd24f52a9b472440c65b81e1b4df221a01476ca8ba';

function require(ok) {
  if (!ok) throw Error('Invalid EEG inventory.');
}
function object(value, keys) {
  require(value && typeof value === 'object' && !Array.isArray(value));
  const actual = Object.keys(value);
  require(actual.length === keys.length && [...keys].sort().every((k,i) => actual[i] === k));
}
function count(n) { return Number.isSafeInteger(n) && n >= 0; }

export async function readCacheReport(file) {
  require(file instanceof Blob && file.size > 0 && file.size <= 4096);
  const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
  const doc = JSON.parse(text);
  // Match the exact output format. Duplicate keys, alternate number encodings
  // and unrecognized data must not be silently discarded by JSON.parse.
  require(text === JSON.stringify(doc,null,2)+'\n');
  object(doc,['schema','scope','groups','omitted','completeInputs','pilot']);
  require(doc.schema === 'cerebro-eeg-cache-recovery-v1' && doc.scope === scope);
  const {groups,pilot} = doc;
  const present = names.filter(k => Object.hasOwn(groups,k));
  object(groups,present);
  require(present.includes('source'));
  const missing = names.filter(k => !present.includes(k));
  require(JSON.stringify(doc.omitted) === JSON.stringify(missing));
  for (const key of present) {
    const row = groups[key];
    object(row,['expected','verified','missing','rejected','packed','manifestSha256']);
    const {expected,verified,missing,rejected,packed,manifestSha256} = row;
    require(expected === releases[key][1] && manifestSha256 === releases[key][2]);
    require([verified,missing,rejected,packed].every(count) && verified+missing+rejected === expected &&
      packed <= verified && (key === 'source' || packed === 0));
  }
  const source = groups.source;
  const complete = present.filter(k => source.verified === source.expected && groups[k].verified === groups[k].expected);
  require(JSON.stringify(complete) === JSON.stringify(doc.completeInputs));
  if (pilot !== null) {
    object(pilot,['archiveSha256','matchingReleaseFiles','creditedToCache','absentFromCache']);
    const absent = pilot.absentFromCache;
    require(pilot.archiveSha256 === pilotDigest && pilot.matchingReleaseFiles === 24 &&
      pilot.creditedToCache === 0 && count(absent) && absent <= Math.min(source.missing,24) &&
      24-absent <= source.verified+source.rejected);
  }
  return {groups, complete, pilotAbsent: pilot?.absentFromCache ?? null};
}

export async function reviewCaches(current, prior) {
  const [now, before] = await Promise.all([readCacheReport(current), prior ? readCacheReport(prior) : null]);
  const rows = names.map(key => {
    const [name,expected] = releases[key], group = now.groups[key], earlier = before?.groups[key];
    if (!group) return {name, expected, included:false};
    const state = now.complete.includes(key) ? 'Inputs present' :
      group.verified === expected ? 'Needs PhysioNet' : 'Incomplete';
    const change = earlier ? group.verified - earlier.verified : null;
    return {name, expected, included:true, verified:group.verified, rejected:group.rejected,
      missing:group.missing, packed:group.packed, state, change};
  });
  return {rows, pilotAbsent:now.pilotAbsent, comparing:!!before};
}
