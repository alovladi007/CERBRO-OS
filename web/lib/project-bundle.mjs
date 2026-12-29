// An opt-in projection of selected public material. No workspace or network dependencies.
// The same reconstruction is applied to local provenance and to incoming portable evidence.
import { sha256, tTestSampleSize, tTestPower, proportionsSampleSize, correlationSampleSize,
  survivalSampleSize, minimumDetectableEffect } from './science.mjs';
import { LABS, runResearchPilot, LAB_METHOD_VERSION } from './research-labs.mjs';
import { COMPARISON_VERSION, COMPARISONS, publicComparison } from './public-comparison.mjs';
import { makeReview, REVIEW_VERSION } from './sleep-review.mjs';

export const BUNDLE_VERSION='cerebro-project-bundle-v1';
export const MAX_BUNDLE_BYTES=128*1024;
export const MAX_RUNS=8, MAX_CITATIONS=32;
export const STATEMENTS=['limitations','failures','edits','exclusions','instructions'];
const POWER_VERSION='sample-size-power-v1';
const HASH=/^[0-9a-f]{64}$/;
const utf8=new TextEncoder();
const check=(ok,message='Invalid bundle structure.')=>{ if (!ok) throw Error(message); };
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const ordered=x=>Array.isArray(x) ? x.map(ordered) : object(x) ?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,ordered(x[k])])) : x;
const digest=x=>sha256(JSON.stringify(ordered(x)));
export const serializeBundle=x=>JSON.stringify(ordered(x),null,2)+'\n';
const same=(x,y)=>x===y || (y!==null && typeof y==='object' && x!==null && typeof x==='object' &&
  Array.isArray(x)===Array.isArray(y) && Object.keys(x).length===Object.keys(y).length &&
  Object.keys(y).every(k=>Object.hasOwn(x,k) && same(x[k],y[k])));
const STUDY_FIELDS=['title','question','hypothesis','population','design','outcomes','analysis',
  'sample','governance','reproducibility'];
const EXTRAS={generic:[],rct:['randomization','interventions','harms'],
  observational:['exposures','bias'],review:['sources','selection','rob','synthesis']};
const INSTRUCTIONS=[
  'In a second profile with the same app release available offline, open Library and choose Reproducibility bundle.',
  'Compare the SHA-256 with a value received separately. Open this file locally and inspect each replay and source.',
  'Review the frozen question, protocol, citations, declared changes, failures and exclusions independently.',
  'Resolve differences before relying on the results. Keep original data within their authorized environment.'
];
const LIMITS=[
  'Hashes detect changes against a known value. Anyone can regenerate them. They cannot authenticate authors or dates.',
  'This is a selected snapshot. Completeness, prior registration, citation quality, eligibility and author declarations are unverified.',
  'Replay uses the installed methods. It cannot check private data, omitted runs, independent review or clinical validity.'
];

// Conservative tripwires for accidentally pasted material. Human disclosure review is still required.
const privatePattern=/<[a-z!/]|[{}\ud800-\udfff\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]|https?:|www\.|[\w.+-]+@[\w.-]+|(?:^|\s)(?:[a-z]:\\|\/(?:home|Users|mnt|var|tmp)\/)|\b(?:bearer|authorization|password|passwd|(?:client[_ -]?)?secret|(?:(?:access|refresh|id|api|auth)[_ -]?)?token|access[_ -]?key|api[_ -]?key|session[_ -]?id|cookies?|credentials?|jwt|private key|MRN|medical record number)\b|\b(?:patient|participant|subject)[ _-]?(?:id|number|#)\b|\b(?:sub|patient|participant|subject)[-_ ]\d+\b|\b(?:sk-|ghp_|github_pat_|AKIA)[A-Za-z0-9_-]{8,}|[A-Za-z0-9_-]{48,}/iu;
function publicText(value,key,limit=4000) {
  check(typeof value==='string' && value.length<=limit && value.trim(),
    'Supply public text for '+key+' (up to '+limit+' characters).');
  const text=value.trim().replace(/\r\n?/g,'\n').normalize('NFC');
  check(!privatePattern.test(text) && !/^[ \d,.+-]*\d[ \d,.+-]*$/m.test(text) && !/\d+(?:[., ]+\d+){6,}/.test(text),
    'Remove possible identifiers, secrets, data rows, links or markup from '+key+'.');
  return text;
}

function freezeProtocol(raw) {
  check(object(raw),'Choose one saved protocol with a title and research question.');
  const template=raw.template ?? 'generic', version=raw.version ?? 1;
  check(typeof template==='string' && Object.hasOwn(EXTRAS,template) &&
    Number.isSafeInteger(version) && version>=1 && version<=1000000,'Unsupported protocol version or template.');
  const p={template,version};
  for (const field of [...STUDY_FIELDS,...EXTRAS[template]]) {
    const value=raw[field];
    if (!['title','question'].includes(field) && (value==null || (typeof value==='string' && !value.trim()))) continue;
    p[field]=publicText(value,'protocol '+field,field==='title' ? 240 : 8000);
  }
  return p;
}

function publicDoi(value) {
  const doi=publicText(value,'DOI',180);
  check(/^10\.[0-9]{4,9}\/[-._;()/:a-z0-9]+$/i.test(doi),'Enter a DOI beginning with 10. and omit the URL.');
  return doi.toLowerCase();
}

function citation(paper) {
  check(object(paper),'Choose an existing citation.');
  const ref={};
  if (paper.title!==undefined) ref.title=publicText(paper.title,'citation title',800);
  if (paper.doi) ref.doi=publicDoi(paper.doi);
  if (paper.pmid) {
    check(['string','number'].includes(typeof paper.pmid) && /^[1-9]\d{0,9}$/.test(String(paper.pmid)),
      'Check the publication identifier.');
    ref.pmid=String(paper.pmid);
  }
  if (paper.year && /^[12][0-9]{3}$/.test(String(paper.year))) ref.year=Number(paper.year);
  check(ref.title || ref.doi,'A citation needs a public title or DOI.');
  return ref;
}

function uniqueReferences(papers) {
  check(Array.isArray(papers) && papers.length>0 && papers.length<=MAX_CITATIONS,
    'Choose 1 to '+MAX_CITATIONS+' citations or enter a public DOI.');
  const seen=new Set();
  return papers.map(paper=>{
    const ref=citation(paper);
    for (const key of ['title','doi','pmid']) if (ref[key]) {
      const identity=key+' '+ref[key].toLowerCase();
      check(!seen.has(identity),'Remove duplicate references.');
      seen.add(identity);
    }
    return ref;
  });
}

function declarations(raw) {
  check(object(raw),'Complete the study record.');
  return Object.fromEntries(STATEMENTS.map(key=>[key,publicText(raw[key],key)]));
}

const pilots=Object.fromEntries(LABS.map(l=>['research-pilot-'+l.id,l.id]));
const rawDigest=value=>sha256(JSON.stringify(value)); // createRun fingerprints exact insertion order.
const inRange=(x,a,b)=>Number.isFinite(x) && x>=a && x<=b;
const checkPower=ok=>check(ok,'Unsupported or out-of-range power calculation.');
function powerRun(raw) {
  const {design,power,alpha,attrition,d,ratio,p1,p2,r,hr,allocation,eventProb,n}=raw;
  checkPower([.8,.85,.9,.95].includes(power) && [.05,.01,.025,.1].includes(alpha) && inRange(attrition,0,.79));
  const input={design,power,alpha,attrition};
  let result;
  if (['two-sample','one-sample','paired'].includes(design)) {
    checkPower(inRange(d,.01,5) && inRange(ratio,.2,5) && (design==='two-sample' || ratio===1));
    Object.assign(input,{d,ratio});
    result=tTestSampleSize(d,power,alpha,{design,ratio,attrition});
  } else if (design==='proportions') {
    checkPower(inRange(p1,.01,.99) && inRange(p2,.01,.99) && Math.abs(p1-p2)>=.0001 && inRange(ratio,.2,5));
    Object.assign(input,{p1,p2,ratio});
    result=proportionsSampleSize(p1,p2,power,alpha,{ratio,attrition});
  } else if (design==='correlation') {
    checkPower(Number.isFinite(r) && inRange(Math.abs(r),.01,.99));
    Object.assign(input,{r});
    result=correlationSampleSize(r,power,alpha,{attrition});
  } else if (design==='survival') {
    checkPower(inRange(hr,.05,19.99) && Math.abs(hr-1)>=.0001 && inRange(allocation,.1,.9) && inRange(eventProb,.01,1));
    Object.assign(input,{hr,allocation,eventProb});
    result=survivalSampleSize(hr,power,alpha,{allocation,eventProb,attrition});
  } else {
    checkPower(design==='mde' && Number.isSafeInteger(n) && inRange(n,3,100000));
    Object.assign(input,{n});
    const mde=minimumDetectableEffect(n,power,alpha);
    result={mde,power:tTestPower(mde,n,alpha)};
  }
  return {input,result,methodVersion:POWER_VERSION,source:{kind:'planning',version:POWER_VERSION},
    limits:'Sample-size planning only. No observed dataset. Assumptions need independent justification.'};
}

export function supportedRunLabel(run) {
  if (!run || run.provenanceSchema!=='cerebro-provenance-v2' ||
      run.fingerprintEncoding!=='JSON.stringify UTF-8 SHA-256' || typeof run.tool!=='string') return null;
  if (run.tool==='sleep-review' && run.methodVersion===REVIEW_VERSION && run.result?.state==='pending')
    return 'Sleep review · published stage counts';
  if (run.tool==='public-comparison' && run.methodVersion===COMPARISON_VERSION) {
    const {study,variant}=run.input||{};
    if (typeof study==='string' && typeof variant==='string' && Object.hasOwn(COMPARISONS,study)
        && Object.hasOwn(COMPARISONS[study].variants,variant))
      return COMPARISONS[study].title+' · '+COMPARISONS[study].variants[variant];
  }
  if (run.tool==='power-sample-size' && run.methodVersion===POWER_VERSION) return 'Power and sample size';
  if (Object.hasOwn(pilots,run.tool) && run.methodVersion===LAB_METHOD_VERSION) return 'Synthetic experiment · '+pilots[run.tool];
  return null;
}

async function reproduce(tool,recipe) {
  check(typeof tool==='string' && object(recipe),'Choose a supported, replayable run.');
  let data;
  if (tool==='sleep-review') {
    const review=await makeReview(recipe);
    const {source,result,sha256,limits,matrix}=review;
    data={input:{recipe:review.recipe,sha256},methodVersion:REVIEW_VERSION,
      result:{state:'pending',dataset:source.dataset,study:source.study,windows:result.epochs,
        accuracy:result.accuracy,macroF1:result.macroF1},full:review,source:{kind:'published',...source},limits,matrix};
  } else if (tool==='public-comparison') {
    const comparison=await publicComparison(recipe);
    data={...comparison,full:comparison};
  } else if (tool==='power-sample-size') {
    data=powerRun(recipe);
  } else {
    check(Object.hasOwn(pilots,tool) && [0,1,2].includes(recipe.challenge),'Unknown synthetic exercise.');
    const lab=pilots[tool], challenge=recipe.challenge, full=runResearchPilot(lab,challenge);
    data={input:{lab,challenge,classification:'synthetic'},methodVersion:LAB_METHOD_VERSION,
      result:full.metrics,full,source:{kind:'synthetic',version:LAB_METHOD_VERSION},
      limits:'Generated demonstration values only. No observations or scientific performance claim.'};
  }
  const {input,result,methodVersion,source,full,limits,matrix}=data;
  const evidence={tool,methodVersion,source,limits,recipe:tool==='sleep-review' ? input.recipe : input,
    result,...(matrix ? {matrix} : {}),inputSha256:await rawDigest(input),resultSha256:await rawDigest(result),
    ...(full ? {fullResultSha256:await rawDigest(full)} : {})};
  return {input,evidence};
}

async function fromProject(run) {
  check(supportedRunLabel(run),'This run type or method version cannot be replayed.');
  const {input,evidence}=await reproduce(run.tool,run.tool==='sleep-review' ? run.input?.recipe : run.input);
  // Do not export the saved input or result. Only a reconstructed, known recipe can cross this boundary.
  check(same(run.input,input) && same(run.result,evidence.result) && run.inputSha256===evidence.inputSha256 &&
    run.resultSha256===evidence.resultSha256 && run.fullResultSha256===evidence.fullResultSha256 &&
    run.inputSha256===await rawDigest(run.input) && run.resultSha256===await rawDigest(run.result),
    'The saved run differs from this release or its recorded fingerprints. Rerun it before exporting.');
  return evidence;
}

function picks(values,indices,max,what) {
  check(Array.isArray(values) && Array.isArray(indices) && indices.length<=max &&
    new Set(indices).size===indices.length &&
    indices.every(i=>Number.isSafeInteger(i) && i>=0 && i<values.length),
    'Check selected '+what+' and remove duplicates.');
  return [...indices].sort((a,b)=>a-b).map(i=>values[i]);
}

async function envelope(rawProtocol,papers,rawRecord,runs) {
  const protocol=freezeProtocol(rawProtocol), citations=uniqueReferences(papers), record=declarations(rawRecord);
  check(runs.length>0 && runs.length<=MAX_RUNS,'Choose 1 to '+MAX_RUNS+' replayable runs.');
  check(new Set(runs.map(r=>r.tool+' '+r.inputSha256)).size===runs.length,
    'Select only one copy of each calculation.');
  const payload={protocol,protocolSha256:await digest(protocol),citations,record,runs,
    verification:[...INSTRUCTIONS],limitations:[...LIMITS]};
  const body={schema:BUNDLE_VERSION,payload};
  const bundle={...body,sha256:await digest(body)};
  check(utf8.encode(serializeBundle(bundle)).byteLength<=MAX_BUNDLE_BYTES,'Bundle exceeds 128 KiB. Shorten the protocol or select fewer records.');
  return bundle;
}

export async function makeProjectBundle(project,{protocol,papers=[],doi='',runs=[],record}={}) {
  check(object(project),'Choose an active project.');
  const [snapshot]=picks(project.protocols,[protocol],1,'protocol');
  const citations=picks(project.papers,papers,MAX_CITATIONS,'citations');
  if (doi.trim()) citations.push({doi:publicDoi(doi.trim())});
  const chosen=picks(project.runs,runs,MAX_RUNS,'runs');
  const evidence=[];
  for (const run of chosen) evidence.push(await fromProject(run));
  return envelope(snapshot,citations,record,evidence);
}

function decode(input) {
  check(typeof input==='string' || input instanceof Uint8Array,'Choose a UTF-8 JSON file.');
  check(input.length>0 && input.length<=MAX_BUNDLE_BYTES &&
    (typeof input!=='string' || utf8.encode(input).length<=MAX_BUNDLE_BYTES),'Choose a nonempty file up to 128 KiB.');
  try {
    const text=typeof input==='string' ? input : new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input);
    const file=JSON.parse(text);
    const pending=[[file,0]];
    let nodes=0;
    while (pending.length) {
      const [value,depth]=pending.pop();
      if (++nodes>8000 || depth>16) throw Error();
      if (value!==null && typeof value==='object') {
        for (const v of Object.values(value)) pending.push([v,depth+1]);
      }
    }
    // Byte-exact printer rejects hidden duplicate keys, unknown spellings and trailing material.
    if (serializeBundle(file)!==text) throw Error();
    return file;
  } catch { throw Error('Choose an unmodified UTF-8 project bundle as exported by this release.'); }
}

export async function verifyProjectBundle(input,expectedSha256='') {
  const file=decode(input);
  check(file?.schema===BUNDLE_VERSION && object(file.payload) &&
    typeof file.sha256==='string' && HASH.test(file.sha256),'Unsupported project bundle.');
  const {schema,payload,sha256}=file;
  check(await digest({schema,payload})===sha256,'Bundle SHA-256 mismatch. The file has changed.');
  check(typeof expectedSha256==='string' && (!expectedSha256 || HASH.test(expectedSha256)),
    'Supply a separate lowercase SHA-256 or leave the comparison field blank.');
  check(!expectedSha256 || expectedSha256===sha256,'The separately supplied SHA-256 differs.');
  const {protocol,protocolSha256,citations,record,runs}=payload;
  check(protocolSha256===await digest(protocol),'The frozen protocol digest differs.');
  check(Array.isArray(runs) && runs.length>0 && runs.length<=MAX_RUNS,'Invalid replay count.');
  const expected=[];
  for (const [index,run] of runs.entries()) {
    try {
      const {evidence}=await reproduce(run.tool,run.recipe);
      check(same(run,evidence));
      expected.push(evidence);
    } catch {
      throw Error('Run '+(index+1)+' does not reproduce. Check method, source, settings, counts and fingerprints against this release.');
    }
  }
  const reconstructed=await envelope(protocol,citations,record,expected);
  check(same(file,reconstructed),'Unexpected fields or differences from the portable schema.');
  return reconstructed;
}
