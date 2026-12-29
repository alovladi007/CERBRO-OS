// Offline recording coverage. No clinical endpoints or person-level output.
export const PEDIATRIC_INPUT = 'cerbro-pediatric-input-v1';
export const PEDIATRIC_REVIEW = 'cerbro-pediatric-review-v1';
export const PEDIATRIC_BYTES = 4 * 1024 * 1024;
export const BANDS = Object.freeze(['0–5','6–11','12–17','Age unavailable']);
const MIN_FAMILIES = 5;
const check = (ok,message) => { if (!ok) throw Error(message); };
const rate = x => Math.round(x*1000)/1000;

function fields(item, keys) {
  check(item && typeof item==='object' && !Array.isArray(item) &&
    Object.keys(item).length===keys.length && keys.every(k => Object.hasOwn(item,k)),
    'Check the input fields. Omit names, dates, notes, addresses and signal data.');
}
function key(value) {
  check(typeof value==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) &&
    !/^(?:unknown|missing|none|null|na|n_a|unavailable|chb[0-9]{2})$/i.test(value),
    'Supply stable pseudonyms for people, families and recordings. Missing family links prevent assessment.');
  return value.toLowerCase();
}
function band(months) {
  if (months===null) return BANDS[3];
  check(Number.isInteger(months) && months>=0 && months<216,
    'Use completed months at enrollment from 0 to 215, or null for an unknown age in an eligible cohort.');
  return BANDS[months<72 ? 0 : months<144 ? 1 : 2];
}
function add(map,k,v) {
  if (!map.has(k)) map.set(k,[]);
  map.get(k).push(v);
}
function mean(values) {
  // Stable order makes the summary independent of row ordering.
  values.sort((a,b)=>a-b);
  return values.reduce((s,v)=>s+v,0)/values.length;
}
function summarize(name,families) {
  const n=families.size;
  // Empty groups are indistinguishable from small groups. Do not expose totals
  // that let a reader recover the hidden count by subtraction.
  if (n<MIN_FAMILIES) return {band:name,withheld:true};
  const groups=Array.from(families.values());
  const familyMean = numerator => mean(groups.map(members =>
    mean(members.map(p => p[numerator]/p.planned))));
  const observed=familyMean('recorded'), usable=familyMean('usable');
  // Hoeffding plus Bonferroni across the four prespecified strata. Each
  // independent unit contributes one number in [0,1] per stratum.
  const radius=Math.sqrt(Math.log(2*BANDS.length/0.05)/(2*n));
  return {band:name,withheld:false,families:n,people:groups.reduce((s,g)=>s+g.length,0),
    recordedFraction:rate(observed),usableFraction:rate(usable),
    missingFraction:rate(1-observed),rejectedFraction:rate(observed-usable),
    usableBounds95:[Math.floor(Math.max(0,usable-radius)*1000)/1000,
      Math.ceil(Math.min(1,usable+radius)*1000)/1000]};
}

export function analyzePediatric(input) {
  fields(input,['schema','sourceSha256','protocolSha256','development','heldOut','recordings']);
  check(input.schema===PEDIATRIC_INPUT,'Unexpected pediatric coverage file version.');
  check([input.sourceSha256,input.protocolSha256].every(h=>typeof h==='string' && /^[0-9a-f]{64}$/.test(h)),
    'Supply the source manifest and frozen protocol SHA-256 values.');
  check([input.development,input.heldOut,input.recordings].every(a=>Array.isArray(a) && a.length && a.length<=25000),
    'Provide nonempty development, held-out and recording lists of at most 25,000 rows each.');
  const devPeople=new Set(), devFamilies=new Set(), cohort=new Map();
  for (const row of input.development) {
    fields(row,['person','family']);
    const person=key(row.person), family=key(row.family);
    check(!devPeople.has(person),'A development participant appears more than once.');
    devPeople.add(person);
    devFamilies.add(family);
  }
  for (const row of input.heldOut) {
    fields(row,['person','family','ageMonths']);
    const person=key(row.person), family=key(row.family);
    check(!devPeople.has(person) && !devFamilies.has(family),'Development and held-out people or families overlap.');
    check(!cohort.has(person),'Assign each participant exactly one family and enrollment age.');
    cohort.set(person,{family,band:band(row.ageMonths),planned:0,recorded:0,usable:0});
  }
  const recordings=new Set();
  for (const row of input.recordings) {
    fields(row,['key','person','plannedSeconds','recordedSeconds','usableSeconds']);
    const id=key(row.key), p=cohort.get(key(row.person));
    check(p,'An evaluated recording does not belong to a declared held-out person.');
    check(!recordings.has(id),'Duplicate recording key.');
    recordings.add(id);
    const {plannedSeconds:a,recordedSeconds:b,usableSeconds:c}=row;
    check([a,b,c].every(v=>Number.isSafeInteger(v) && v>=0) && a>0 && a<=604800 && a>=b && b>=c,
      'Use whole seconds. Planned time must be positive and at least recorded time, which must cover usable time.');
    p.planned+=a;
    p.recorded+=b;
    p.usable+=c;
  }
  const strata=new Map(BANDS.map(name=>[name,new Map()]));
  for (const p of cohort.values()) {
    check(p.planned>0,'Include every held-out person, including planned recordings with no observed time.');
    add(strata.get(p.band),p.family,p);
  }
  return {
    schema:PEDIATRIC_REVIEW,scope:'local-recording-coverage',protocolSha256:input.protocolSha256,
    sourceSha256:input.sourceSha256,
    provenance:'Protocol and source manifest digests supplied by the operator. Family links and authorization are unverified.',
    method:'Age at enrollment. Sum seconds within person, then average fractions equally across people in each family and across families. Fractions use planned seconds as denominator.',
    uncertainty:'Simultaneous 95% Hoeffding bounds for usable fractions over four fixed strata, assuming independent families.',
    suppression:'Empty groups and groups with fewer than five families are withheld. No cross-band totals.',
    limitations:'No clinical endpoints. Family composition can differ across bands. Selection, omitted visits and repeated disclosures can bias or expose results.',
    bands:BANDS.map(name=>summarize(name,strata.get(name))),
  };
}

export function reviewPediatric(bytes) {
  check(bytes instanceof Uint8Array && bytes.length && bytes.length<=PEDIATRIC_BYTES,
    'Choose a nonempty pediatric review JSON file of at most 4 MiB.');
  let input;
  try {input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
  catch {throw Error('Use a UTF-8 JSON file.');}
  return analyzePediatric(input);
}

// Generated by scripts/pediatric_coverage.py from Guttag J., PhysioNet CHB-MIT v1.0.0 (ODC-By 1.0).
export const PEDIATRIC_INDEX = Object.freeze({
  "schema": "cerbro-pediatric-index-v1",
  "scope": "published-metadata-only",
  "release": "chbmit/1.0.0",
  "attribution": "Guttag J. CHB-MIT Scalp EEG Database v1.0.0. PhysioNet, 2010.",
  "doi": "10.13026/C2K01R",
  "license": "Open Data Commons Attribution License v1.0",
  "manifestSha256": "f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b",
  "rosterSha256": "351eaea5e090265d422fac595fa5fb8e8edfb0232091e623c852c505697fd66b",
  "sourceBytes": 193620,
  "bands": [
    {
      "band": "0–5",
      "people": 5,
      "listed": 120,
      "withClocks": 120
    },
    {
      "band": "6–11",
      "people": 9,
      "listed": 283,
      "withClocks": 283
    },
    {
      "band": "12–17",
      "people": 5,
      "listed": 153,
      "withClocks": 153
    }
  ],
  "limitations": "Age at first observation. Excludes adults at entry and unknown ages. Clocks describe metadata availability only. No family links, signal quality or outcomes evaluated."
});
