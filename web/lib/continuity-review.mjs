// Local research metrics over prespecified, nonoverlapping recording windows.
// Never interpret an unavailable measurement as low amplitude or as a negative label.
export const CONTINUITY_INPUT = 'cerbro-continuity-input-v1';
export const CONTINUITY_REVIEW = 'cerbro-continuity-review-v1';
export const MAX_CONTINUITY_BYTES = 8 * 1024 * 1024;
const MAX_WINDOWS = 250000, RELEASE_MIN = 5;
const LOW=0, ABOVE=1, MISSING=2, UNRATED=3;
const labels=['low','above','missing',null];
const ratio=(x,n)=>n ? x/n : null;
const check=(condition,message)=>{if (!condition) throw Error(message);};

function fields(item,keys) {
  check(item && typeof item==='object' && !Array.isArray(item) &&
    Object.keys(item).length===keys.length && keys.every(k=>Object.hasOwn(item,k)),
    'Unexpected fields. Omit names, dates, notes, identifiers and waveform samples.');
}
function code(name) {
  check(typeof name==='string' && /^[A-Za-z0-9_-]{1,64}$/.test(name) &&
    !/^(unknown|none|null|missing|unavailable|na)$/i.test(name),
    'Use stable pseudonyms for people, sites and recordings.');
  return name.toLowerCase();
}
function parse([value,reference],threshold) {
  const measured = value!==null && value!=='artifact';
  check(!measured || (Number.isFinite(value) && value>=0),
    'Use nonnegative peak-to-peak microvolts, null for a gap or "artifact" for rejected signal.');
  const label=labels.indexOf(reference);
  check(label!==-1,'Reference labels must be low, above, missing or null for an unrated window.');
  const signal=measured ? (value<threshold ? LOW : ABOVE) : MISSING;
  return {signal,label,artifact:value==='artifact',paired:signal<MISSING && label<MISSING};
}

function newSite() {
  return {recordings:0, people:new Map(), windows:0, observed:0, low:0, rejected:0,
    observedRuns:0, gapRuns:0, lowRuns:0,
    matrix:Array.from({length:4},()=>[0,0,0]), observedEdges:0, pairedEdges:0,
    measuredLowStarts:0, referenceLowStarts:0, measuredContinued:0, referenceContinued:0};
}

function update(site,row,threshold) {
  const key=code(row.person);
  if (!site.people.has(key)) site.people.set(key,{observed:0,reviewed:0,paired:0,low:0,referenceLow:0,edges:0});
  const p=site.people.get(key);
  site.recordings++;
  // Reset state even for consecutive files from one person. There is no assumed
  // continuity across file boundaries, missing windows or rejected signal.
  let prev=null;
  for (const pair of row.windows) {
    check(Array.isArray(pair) && pair.length===2,'Each window requires a measurement and an independent label.');
    const now=parse(pair,threshold);
    const {signal,label,artifact,paired}=now;
    site.matrix[label][signal]++;
    site.windows++;
    if (label!==UNRATED) p.reviewed++;
    if (signal===MISSING) {
      if (artifact) site.rejected++;
      if (!prev || prev.signal!==MISSING) site.gapRuns++;
    } else {
      site.observed++;
      p.observed++;
      if (prev && prev.signal!==MISSING) site.observedEdges++;
      else site.observedRuns++;
      if (signal===LOW) {
        site.low++;
        if (!prev || prev.signal!==LOW) site.lowRuns++;
      }
    }
    if (paired) {
      p.paired++;
      if (label===LOW) p.referenceLow++;
      if (signal===LOW) p.low++;
      if (prev?.paired) {
        site.pairedEdges++;
        p.edges++;
        if (prev.signal===LOW) {
          site.measuredLowStarts++;
          if (signal===LOW) site.measuredContinued++;
        }
        if (prev.label===LOW) {
          site.referenceLowStarts++;
          if (label===LOW) site.referenceContinued++;
        }
      }
    }
    prev=now;
  }
}

function summarize(site,windowSeconds,ordinal) {
  const m=site.matrix, people=Array.from(site.people.values());
  const gap=site.windows-site.observed, edges=site.windows-site.recordings;
  const paired=people.filter(p=>p.paired>0);
  const released=field=>people.filter(p=>p[field]>0).length>=RELEASE_MIN;
  const output={
    site:ordinal,people:people.length,recordings:site.recordings,windows:site.windows,
    plannedSeconds:site.windows*windowSeconds,observedSeconds:site.observed*windowSeconds,
    observedWindows:site.observed,acquisitionGaps:gap-site.rejected,rejectedWindows:site.rejected,
    coverage:site.observed/site.windows,observedRuns:site.observedRuns,unavailableRuns:site.gapRuns,
    possibleEdges:edges,observedEdges:site.observedEdges,
    meanObservedRunSeconds:ratio(site.observed*windowSeconds,site.observedRuns),
    meanUnavailableRunSeconds:ratio(gap*windowSeconds,site.gapRuns),
  };
  output.burden=released('observed') ? {
    lowWindows:site.low,lowFraction:ratio(site.low,site.observed),lowRuns:site.lowRuns,
    meanLowRunSeconds:ratio(site.low*windowSeconds,site.lowRuns),
    allWindowBounds:[site.low/site.windows,(site.low+gap)/site.windows],
  } : null;
  const extraMissing=m[LOW][MISSING]+m[ABOVE][MISSING];
  const missedMissing=m[MISSING][LOW]+m[MISSING][ABOVE];
  const reviewed=site.windows-m[UNRATED].reduce((a,b)=>a+b,0);
  output.availability=released('reviewed') ? {
    reviewed,unrated:site.windows-reviewed,reviewedFraction:reviewed/site.windows,
    referenceMissing:missedMissing+m[MISSING][MISSING],
    agreedMissing:m[MISSING][MISSING],markedMissingDespiteReference:extraMissing,
    measuredDespiteReferenceMissing:missedMissing,
    errorFraction:ratio(extraMissing+missedMissing,reviewed),
  } : null;
  output.agreement=null;
  if (paired.length>=RELEASE_MIN) {
    const bothLow=m[LOW][LOW], missedLow=m[LOW][ABOVE],
      falseLow=m[ABOVE][LOW], bothAbove=m[ABOVE][ABOVE];
    const total=bothLow+missedLow+falseLow+bothAbove;
    const errors=paired.map(p=>Math.abs(p.low-p.referenceLow)/p.paired).sort((a,b)=>a-b);
    output.agreement={
      people:paired.length,windows:total,pairedFraction:total/site.windows,
      bothLow,missedLow,falseLow,bothAbove,lowWithNoMeasurement:m[LOW][MISSING],
      measuredFraction:(bothLow+falseLow)/total,referenceFraction:(bothLow+missedLow)/total,
      signedDifference:(falseLow-missedLow)/total,
      meanPersonAbsoluteDifference:errors.reduce((a,b)=>a+b,0)/errors.length,
      disagreement:(falseLow+missedLow)/total,
      missedLowFraction:ratio(missedLow,missedLow+bothLow),
      falseLowFraction:ratio(falseLow,falseLow+bothAbove),
      continuity:released('edges') ? {
        pairedEdges:site.pairedEdges,
        measuredLowStarts:site.measuredLowStarts,referenceLowStarts:site.referenceLowStarts,
        measuredLowContinuations:site.measuredContinued,referenceLowContinuations:site.referenceContinued,
        measuredFraction:ratio(site.measuredContinued,site.measuredLowStarts),
        referenceFraction:ratio(site.referenceContinued,site.referenceLowStarts),
      } : null,
    };
  }
  return output;
}

export function analyzeContinuity(input) {
  fields(input,['schema','sourceSha256','protocolSha256','annotationSha256',
    'blindedIndependentReview','thresholdUv','windowSeconds','development','recordings']);
  check(input.schema===CONTINUITY_INPUT,'Unexpected continuity file version.');
  const hashes=[input.sourceSha256,input.protocolSha256,input.annotationSha256];
  check(hashes.every(h=>typeof h==='string' && /^[0-9a-f]{64}$/.test(h)) && new Set(hashes).size===3,
    'Supply distinct SHA-256 digests of the source manifest, protocol and independent annotations.');
  check(input.blindedIndependentReview===true,'Review requires a declaration of independent, blinded annotations.');
  check(Number.isFinite(input.thresholdUv) && input.thresholdUv>0,'Supply a positive prespecified amplitude criterion in microvolts.');
  const seconds=input.windowSeconds;
  check(Number.isFinite(seconds) && seconds>0 && seconds<=3600 && Math.round(seconds*1000)/1000===seconds,
    'Specify equal windows from 1 millisecond through 1 hour with millisecond precision.');
  check([input.development,input.recordings].every(a=>Array.isArray(a) && a.length>0 && a.length<=25000),
    'Supply nonempty development and evaluation lists of up to 25,000 entries.');
  const devPeople=new Set(), devSites=new Set(), ids=new Set(), siteByPerson=new Map(), sites=new Map();
  for (const row of input.development) {
    fields(row,['person','site']);
    const person=code(row.person);
    check(!devPeople.has(person),'Duplicate participant in the development list.');
    devPeople.add(person);
    devSites.add(code(row.site));
  }
  let total=0;
  for (const row of input.recordings) {
    fields(row,['key','person','site','expectedWindows','windows']);
    const id=code(row.key), person=code(row.person), site=code(row.site);
    check(!ids.has(id),'Duplicate recording key.');
    ids.add(id);
    check(!devPeople.has(person) && !devSites.has(site),'Development and evaluation people or sites overlap.');
    check(!siteByPerson.has(person) || siteByPerson.get(person)===site,
      'One evaluation participant appears at more than one site.');
    siteByPerson.set(person,site);
    check(Number.isInteger(row.expectedWindows) && row.expectedWindows>0 &&
      Array.isArray(row.windows) && row.windows.length===row.expectedWindows,
      'Keep every planned window in order. Represent gaps explicitly instead of dropping them.');
    total+=row.expectedWindows;
    check(total<=MAX_WINDOWS,'Use at most 250,000 planned windows per review.');
    if (!sites.has(site)) sites.set(site,newSite());
    update(sites.get(site),row,input.thresholdUv);
  }
  const released=Array.from(sites.keys()).sort().filter(k=>sites.get(k).people.size>=RELEASE_MIN);
  return {
    schema:CONTINUITY_REVIEW,scope:'offline-window-review',thresholdUv:input.thresholdUv,
    windowSeconds:seconds,sourceSha256:input.sourceSha256,protocolSha256:input.protocolSha256,
    annotationSha256:input.annotationSha256,blindedIndependentReview:true,
    provenance:'Blinding, source and protocol digests, site membership and independent annotation are operator declarations.',
    method:'Peak-to-peak amplitude strictly below the declared criterion. Missing and rejected windows break runs. Pairwise estimates use jointly measurable windows only.',
    limitations:'Descriptive recording quality only. No diagnosis, alerting, clinical monitoring or independent validation.',
    suppression:'At least five participants per site and per contributing analysis. No cross-site totals or identifiers.',
    sitesWithheld:released.length<sites.size,
    sites:released.map((k,i)=>summarize(sites.get(k),seconds,i+1)),
  };
}

export function reviewContinuity(bytes) {
  check(bytes instanceof Uint8Array && bytes.length && bytes.length<=MAX_CONTINUITY_BYTES,
    'Choose a nonempty JSON file up to 8 MiB.');
  let input;
  try { input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
  catch { throw Error('Use UTF-8 JSON for the annotated windows.'); }
  return analyzeContinuity(input);
}
