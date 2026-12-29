// Local project workflow. Digests detect content drift and accidental edits, not authorship.
import { inventory, checkInventory } from './study-inventory.mjs';
import { protocolOf } from './review-project.mjs';
import { reviewDigest } from './signed-review.mjs';
import { verifyComparisonRun } from './public-comparison.mjs';
import { verifySleepRun } from './sleep-plan-checks.mjs';
import { MRI_SOURCE, MRI_TOOL, requireMriSource, verifyMriRun } from './mri-quality.mjs';
import { sha256 } from './science.mjs';

const SCHEMA='cerebro-study-plan-v1';
const contexts=new WeakMap(), edits=new WeakMap();
const check=(ok,message='Study plan integrity check failed.')=>{ if (!ok) throw Error(message); };
const plain=x=>x && typeof x==='object' && !Array.isArray(x);
const exact=(x,fields)=>check(plain(x) && Object.keys(x).length===fields.length && fields.every(k=>Object.hasOwn(x,k)));
const digest=x=>typeof x==='string' && /^[a-f0-9]{64}$/.test(x);
const validId=x=>typeof x==='string' && /^[a-zA-Z0-9_.-]{1,128}$/.test(x);
const time=x=>typeof x==='string' && x.length===24 && Number.isFinite(Date.parse(x)) && new Date(x).toISOString()===x;
const validText=(s,size=500,optional=false)=>typeof s==='string' && s.length<=size &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s) && (optional || !!s.trim());
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rows=(items,id)=>items.filter(item=>item?.id===id);
const now=()=>new Date().toISOString();
function freeze(value) {
  if (value && typeof value==='object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function versionOf(row) {
  if (validText(row.version,100)) return row.version;
  if (validText(row.release,100)) return row.release;
  const doi=row.doi||'';
  const version=/^10\.48324\/dandi\.\d+\/(\d+\.\d+\.\d+)$/.exec(doi) ||
    /^10\.18112\/openneuro\.ds\d+\.v(\d+\.\d+\.\d+)$/.exec(doi);
  return version?.[1] || row.credit.match(/\b(?:Borealis|Zenodo) [vV]\d+(?:\.\d+)*/)?.[0] || null;
}

function sourceShape(s) {
  if(s?.inventorySchema===MRI_SOURCE) return requireMriSource(s);
  exact(s,['inventorySchema','id','title','cohort','kind','route','license','credit','doi','url',
    'version','terms','archiveUrl','counts','metadata','note']);
  check(s.inventorySchema==='cerbro-study-inventory-v1' && validId(s.id) && validId(s.route) &&
    ['title','cohort','kind','license','credit'].every(k=>validText(s[k])) && validText(s.note,5000,true) &&
    (s.version===null || validText(s.version,100)) && typeof s.metadata==='boolean' &&
    (s.doi===null || (validText(s.doi) && /^10\.\d+\//.test(s.doi))));
  for (const url of [s.url,s.terms,s.archiveUrl]) {
    check(url===null || (validText(url,1000) && new URL(url).protocol==='https:'));
  }
  check(s.url && plain(s.counts) && Object.keys(s.counts).length>0 &&
    Object.entries(s.counts).every(([k,v])=>validText(k,128) && Number.isSafeInteger(v) && v>=0));
}

export function studySources() {
  check(checkInventory(),'Public study inventory checks failed.');
  const {schema,studies}=inventory();
  check(new Set(studies.map(s=>s.id)).size===studies.length,'Ambiguous study identifiers.');
  return freeze(studies.map(s=>{
    const item={inventorySchema:schema,id:s.id,title:s.title,cohort:s.cohort,kind:s.kind,route:s.route,
      license:s.license,credit:s.credit,doi:s.doi??null,url:s.url,version:versionOf(s),
      terms:s.terms??null,archiveUrl:s.archiveUrl??null,counts:{...s.counts},metadata:s.metadata??false,note:s.note||''};
    sourceShape(item);
    return item;
  }));
}

function protocolShape(p) {
  exact(p,['title','version','template','sections']);
  check(validText(p.title) && Number.isSafeInteger(p.version) && p.version>=1 && validText(p.template,60) &&
    Array.isArray(p.sections) && p.sections.length>0 && p.sections.length<=50);
  const seen=new Set();
  for (const section of p.sections) {
    exact(section,['id','label','value']);
    check(validId(section.id) && !seen.has(section.id) && validText(section.label,150) && validText(section.value,20000,true));
    seen.add(section.id);
  }
  check(p.sections.some(s=>s.id==='question' && s.value.trim()),'Save a research question in this protocol first.');
}
function protocolSnapshot(draft,fieldsFor) {
  check(validId(draft.id));
  const fields=fieldsFor(draft);
  check(fields.every(([key])=>draft[key]==null || typeof draft[key]==='string'));
  const snapshot=protocolOf(draft,fields);
  protocolShape(snapshot);
  return snapshot;
}

function runLabel(run) {
  check(validId(run.id) && time(run.at) && validText(run.tool) && validText(run.methodVersion) &&
    run.provenanceSchema==='cerebro-provenance-v2' && run.fingerprintEncoding==='JSON.stringify UTF-8 SHA-256' &&
    digest(run.resultSha256) && digest(run.inputSha256) && (run.fullResultSha256===undefined || digest(run.fullResultSha256)) &&
    Object.hasOwn(run,'input') && Object.hasOwn(run,'result'),'Use a saved run with complete fingerprints.');
  return {id:run.id,tool:run.tool,at:run.at,methodVersion:run.methodVersion,
    inputSha256:run.inputSha256,resultSha256:run.resultSha256,fullResultSha256:run.fullResultSha256??null};
}

function serialized(value) {
  return JSON.stringify(value,(_k,v)=>{
    check(v===null || typeof v==='object' || typeof v==='string' || typeof v==='boolean' ||
      Number.isFinite(v),'The saved run contains unsupported values.');
    return v;
  });
}

async function runSnapshot(run) {
  const label=runLabel(run);
  const omitted=plain(run.input) && ['Raw data retained in memory only.','Input larger than 200 kB; fingerprint retained.']
    .includes(run.input.omitted);
  const [result,input,recordSha256]=await Promise.all([sha256(serialized(run.result)),
    omitted ? null : sha256(serialized(run.input)),sha256(serialized(run))]);
  check(result===label.resultSha256,'The saved result differs from its fingerprint. No link was made.');
  check(omitted || input===label.inputSha256,'The saved input differs from its fingerprint. No link was made.');
  return {...label,inputRetained:!omitted,recordSha256};
}

function linkShape(x) {
  exact(x,['id','tool','at','methodVersion','inputSha256','resultSha256','fullResultSha256','inputRetained','recordSha256']);
  check(validId(x.id) && time(x.at) && validText(x.tool) && validText(x.methodVersion) &&
    [x.inputSha256,x.resultSha256,x.recordSha256].every(digest) && typeof x.inputRetained==='boolean' &&
    (x.fullResultSha256===null || digest(x.fullResultSha256)));
}

function nextPhase(previous,body) {
  exact(body,['action','at','previous','note','run','attested']);
  check(time(body.at) && digest(body.previous) && validText(body.note,1000,true) && previous!=='withdrawn');
  if (body.action==='link') {
    check(previous==='analysis' && body.attested===true && !body.note,'Confirm the run belongs to this exact study and protocol.');
    linkShape(body.run);
    return 'review';
  }
  check(body.run===null && body.attested===false);
  if (body.action==='withdraw' || body.action==='follow-up') {
    check(body.note.trim(),'Record a reason or next step before continuing.');
    if (body.action==='withdraw') return 'withdrawn';
    check(['review','checked'].includes(previous),'Link a run before requesting follow-up.');
    return 'follow-up';
  }
  check(body.action==='check' && ['review','follow-up'].includes(previous),'This action is unavailable in the current state.');
  return 'checked';
}

async function verifyHistory(entry,projectId) {
  exact(entry,['snapshot','snapshotSha256','history','head']);
  const s=entry.snapshot;
  exact(s,['schema','id','projectId','at','source','sourceSha256','protocolId','protocol','protocolSha256','analysis']);
  check(s.schema===SCHEMA && s.projectId===projectId && validId(s.id) && validId(s.protocolId) &&
    time(s.at) && validText(s.analysis,500,true) && Array.isArray(entry.history));
  sourceShape(s.source);
  protocolShape(s.protocol);
  const [source,protocol,root]=await Promise.all([reviewDigest(s.source),reviewDigest(s.protocol),reviewDigest(s)]);
  check(s.sourceSha256===source && s.protocolSha256===protocol && entry.snapshotSha256===root);
  let head=root, at=s.at, phase='analysis', link=null;
  for (const event of entry.history) {
    exact(event,['body','sha256']);
    phase=nextPhase(phase,event.body);
    check(event.body.previous===head && event.body.at>=at && event.sha256===await reviewDigest(event.body));
    if (event.body.action==='link') link=event.body.run;
    at=event.body.at;
    head=event.sha256;
  }
  check(head===entry.head);
  return {phase,link,at};
}

async function dependencies(project,s,link,fieldsFor,sources) {
  const issues=[];
  const privateMri=s.source.inventorySchema===MRI_SOURCE;
  const source=privateMri ? requireMriSource(s.source) : sources.find(x=>x.id===s.source.id);
  if (!source) issues.push('Source missing or inventory unavailable.');
  else if (await reviewDigest(source)!==s.sourceSha256) issues.push('The public inventory entry has changed.');
  const drafts=rows(project.protocols,s.protocolId);
  if (drafts.length!==1) issues.push('Saved protocol missing or duplicated.');
  else {
    try {
      if (await reviewDigest(protocolSnapshot(drafts[0],fieldsFor))!==s.protocolSha256)
        issues.push('Protocol version or content changed.');
    } catch { issues.push('The saved protocol no longer has verifiable content.'); }
  }
  if (link) {
    const runs=rows(project.runs,link.id);
    if (runs.length!==1) issues.push('Linked run missing or duplicated.');
    else {
      try {
        if (privateMri || runs[0].tool===MRI_TOOL) await verifyMriRun(runs[0],s.source);
        if (runs[0].tool==='public-comparison') await verifyComparisonRun(runs[0],s.source.id);
        if (runs[0].tool==='sleep-review') await verifySleepRun(runs[0],s.source.id);
        if (!equal(await runSnapshot(runs[0]),link)) issues.push('The linked run changed after assignment.');
      } catch { issues.push(runs[0].tool==='sleep-review'
        ? 'The linked sleep review failed its fingerprint, release or cohort checks.'
        : 'The linked run failed its fingerprint checks.'); }
    }
  }
  return issues;
}

function choices(items,projector) {
  const seen=new Map(), options=[];
  for (const item of items) seen.set(item?.id,(seen.get(item?.id)||0)+1);
  for (const item of items) {
    if (seen.get(item?.id)!==1) continue;
    try { options.push(projector(item)); } catch { /* Legacy or incomplete records are ineligible. */ }
  }
  return options;
}

const stamp=p=>JSON.stringify([p.id,p.updatedAt,p.studyPlans]);
const changed='The project or selection changed. Refresh this view before continuing.';
export async function inspectStudyPlans(project,fieldsFor) {
  check(validId(project.id) && Array.isArray(project.protocols) && Array.isArray(project.runs) &&
    (project.studyPlans===undefined || Array.isArray(project.studyPlans)),'This project’s study queue cannot be read. Keep a backup before recovery.');
  const version=stamp(project);
  const entries=structuredClone(project.studyPlans||[]);
  const ids=entries.map(entry=>entry?.snapshot?.id);
  const protocols=choices(project.protocols,p=>({id:p.id,snapshot:protocolSnapshot(p,fieldsFor)}));
  const runs=choices(project.runs,runLabel);
  let sources=[];
  try { sources=studySources(); } catch { /* Preserve historical items even when the catalogue fails. */ }
  const plans=[];
  for (const entry of entries) {
    try {
      const {phase,link,at}=await verifyHistory(entry,project.id);
      check(ids.indexOf(entry.snapshot.id)===ids.lastIndexOf(entry.snapshot.id));
      const issues=await dependencies(project,entry.snapshot,link,fieldsFor,sources);
      plans.push({entry,phase,link,at,issues,status:issues.length && phase!=='withdrawn' ? 'blocked' : phase});
    } catch { plans.push({status:'invalid',issues:['Plan history failed verification. The original record has been preserved.']}); }
  }
  check(version===stamp(project),changed);
  const board=freeze({projectId:project.id,plans,sources,protocols,runs});
  contexts.set(board,{project,fieldsFor,version});
  return board;
}

// The home page uses the same verified board as the queue. Keep notes, private
// commitments, file paths, project and run IDs out of the compact summary.
export function overviewGroups(board) {
  const context=contexts.get(board);
  check(context && context.version===stamp(context.project),changed);
  const order=['invalid','blocked','follow-up','review','analysis','checked','withdrawn'];
  const groups=[];
  for (const status of order) {
    const matches=board.plans.filter(item=>item.status===status);
    if (!matches.length) continue;
    const sample=matches[0].entry?.snapshot;
    const summary={status,count:matches.length};
    if (sample && !['checked','withdrawn'].includes(status)) {
      const privateSource=sample.source.inventorySchema===MRI_SOURCE;
      summary.first={
        title:privateSource ? 'Private MRI study' : sample.protocol.title,
        version:sample.protocol.version,
        source:privateSource ? 'Private acquisition' : sample.source.title,
        release:privateSource ? null : sample.source.version,
        privateSource,metadata:!privateSource && sample.source.metadata===true
      };
    }
    groups.push(summary);
  }
  check(groups.reduce((n,x)=>n+x.count,0)===board.plans.length);
  return freeze(groups);
}

function dependencyState(project,sourceId,protocolId,runId) {
  let source;
  try { source=studySources().find(x=>x.id===sourceId); } catch { source=null; }
  return JSON.stringify([source,rows(project.protocols,protocolId),runId ? rows(project.runs,runId) : []]);
}

// Stage asynchronously and apply synchronously in store.update. Tickets are single-use and never persisted.
export async function prepareStudyEdit(board,request) {
  const context=contexts.get(board);
  check(context && plain(request),changed);
  const {project,version,fieldsFor}=context;
  check(stamp(project)===version,changed);
  const {action,planId,analysis='',note='',attested=false}=request;
  const item=action==='freeze' ? null : board.plans.find(x=>x.entry?.snapshot.id===planId);
  check(action==='freeze' || item?.entry,'Select an intact study plan.');
  const sourceId=item ? item.entry.snapshot.source.id : request.sourceId;
  const protocolId=item ? item.entry.snapshot.protocolId : request.protocolId;
  const runId=action==='link' ? request.runId : item?.link?.id;
  const initial=dependencyState(project,sourceId,protocolId,runId);
  const guard=p=>check(p===project && stamp(p)===version && dependencyState(p,sourceId,protocolId,runId)===initial,changed);
  const at=now();
  let entry;
  if (!item) {
    const source=request.privateSource===undefined ? board.sources.find(x=>x.id===sourceId)
      : requireMriSource(request.privateSource);
    check(source?.id===sourceId,'Choose the matching study source.');
    const protocol=board.protocols.find(x=>x.id===protocolId)?.snapshot;
    check(source && protocol,'Select a study source and a saved, numbered protocol with a research question.');
    check(validText(analysis,500,true),'Describe the planned analysis in 500 characters or fewer.');
    const [sourceSha256,protocolSha256]=await Promise.all([reviewDigest(source),reviewDigest(protocol)]);
    const snapshot={schema:SCHEMA,id:crypto.randomUUID(),projectId:project.id,at,
      source,sourceSha256,protocolId,protocol,protocolSha256,analysis:analysis.trim()};
    check(!(await dependencies(project,snapshot,null,fieldsFor,studySources())).length,changed);
    const head=await reviewDigest(snapshot);
    entry={snapshot,snapshotSha256:head,head,history:[]};
  } else {
    check(item.phase!=='withdrawn','A withdrawn plan cannot be reopened.');
    check(action==='withdraw' || !item.issues.length,'Resolve the changed records or withdraw this plan.');
    entry=structuredClone(item.entry);
    check(at>=item.at,'The local clock precedes this plan’s last action. Check the system clock.');
    let run=null;
    if (action!=='withdraw') {
      check(!(await dependencies(project,entry.snapshot,item.link,fieldsFor,studySources())).length,changed);
    }
    if (action==='link') {
      check(attested===true,'Confirm the run belongs to this exact study and protocol.');
      const matches=rows(project.runs,runId);
      check(matches.length===1 && equal(runLabel(matches[0]),board.runs.find(r=>r.id===runId)),changed);
      if (entry.snapshot.source.inventorySchema===MRI_SOURCE || matches[0].tool===MRI_TOOL)
        await verifyMriRun(matches[0],entry.snapshot.source);
      if (matches[0].tool==='public-comparison') await verifyComparisonRun(matches[0],entry.snapshot.source.id);
      if (matches[0].tool==='sleep-review') await verifySleepRun(matches[0],entry.snapshot.source.id);
      run=await runSnapshot(matches[0]);
    }
    check(validText(note,1000,true),'Use a local note of up to 1,000 characters.');
    const body={action,previous:entry.head,at,note:note.trim(),run,attested};
    nextPhase(item.phase,body);
    entry.head=await reviewDigest(body);
    entry.history.push({body,sha256:entry.head});
  }
  await verifyHistory(entry,project.id);
  guard(project);
  const ticket=Object.freeze({id:entry.snapshot.id});
  edits.set(ticket,{guard,entry,create:!item});
  return ticket;
}

export function applyStudyEdit(project,ticket) {
  const edit=edits.get(ticket);
  check(edit,'Missing or already applied study update.');
  edits.delete(ticket);
  edit.guard(project);
  const next=[...(project.studyPlans||[])], entry=structuredClone(edit.entry);
  const index=next.findIndex(x=>x?.snapshot?.id===entry.snapshot.id);
  check(edit.create ? index<0 : index>=0,changed);
  if (edit.create) next.unshift(entry);
  else next[index]=entry;
  project.studyPlans=next;
}
