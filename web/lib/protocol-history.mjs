// Versioned text is local workspace data. Only the current draft is part of project sync.
import { fieldsFor, TEMPLATES } from './protocol-fields.mjs';
import { protocolOf } from './review-project.mjs';
import { reviewDigest } from './signed-review.mjs';

const valid = (ok, message='Protocol history could not be verified. Keep a backup and inspect the original workspace.') => {
  if (!ok) throw Error(message);
};
const stale='The project or draft changed. Reopen the saved version before editing.';
const exact=(obj,keys)=>valid(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));
const text=(v,max)=>typeof v==='string' && v.length<=max && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v);
const idOk=x=>text(x,512) && x.trim().length>0;
const time=x=>typeof x==='string' && x.length===24 && Number.isFinite(Date.parse(x)) && new Date(x).toISOString()===x;
const schema='cerebro-protocol-history-v1';
const context=new WeakMap();

function projection(draft) {
  valid(draft && text(draft.title,500) && draft.title.trim(),'Enter a study title.');
  const {version=1,template='generic'}=draft;
  valid(Number.isSafeInteger(version) && version>=1 && typeof template==='string' && Object.hasOwn(TEMPLATES,template));
  const fields=fieldsFor({template});
  for (const [key] of fields) valid(text(draft[key]??'',20000),'A protocol field is invalid or too long.');
  return protocolOf({...draft,version,template},fields);
}

function unpack(p) {
  exact(p,['title','version','template','sections']);
  valid(typeof p.template==='string' && Object.hasOwn(TEMPLATES,p.template));
  const fields=fieldsFor(p).slice(1);
  valid(Array.isArray(p.sections) && p.sections.length===fields.length);
  const draft={title:p.title,template:p.template,version:p.version};
  p.sections.forEach((item,i)=>{
    exact(item,['id','label','value']);
    valid(item.id===fields[i][0] && item.label===fields[i][1] && text(item.value,20000));
    draft[item.id]=item.value;
  });
  projection(draft);
  return draft;
}

function locate(project,id) {
  valid(idOk(project?.id) && idOk(id) && Array.isArray(project.protocols));
  const available=project.protocolHistory===undefined ? [] : project.protocolHistory;
  valid(Array.isArray(available) && available.every(r=>idOk(r?.id)));
  const drafts=project.protocols.filter(d=>d.id===id), saved=available.filter(r=>r.id===id);
  valid(drafts.length<=1 && saved.length<=1 && (drafts.length===1 || !saved.length));
  if (saved.length) {
    exact(saved[0],['id','entries']);
    valid(Array.isArray(saved[0].entries) && saved[0].entries.length);
  }
  return {current:drafts[0], rows:saved[0]?.entries??[]};
}

// Capture text and evidence links at edit time. A save begun before a second
// edit or project switch cannot be applied to the resulting state.
export function protocolStamp(project,id) {
  const {current,rows}=locate(project,id);
  return JSON.stringify([project.id,project.updatedAt,id,current,rows]);
}

async function record(projectId,id,protocol,at,action,reason,restoredFrom,previous) {
  const protocolSha256=await reviewDigest(protocol);
  const body={schema,projectId,id,at,action,reason,restoredFrom,previous,protocolSha256,protocol};
  return {body,sha256:await reviewDigest(body)};
}

export async function inspectHistory(project,id) {
  const stamp=protocolStamp(project,id);
  const {current,rows}=structuredClone(locate(project,id));
  const projectId=project.id;
  const versions=new Map();
  let previous=null;
  for (const row of rows) {
    exact(row,['body','sha256']);
    const b=row.body;
    exact(b,['schema','projectId','id','at','action','reason','restoredFrom','previous','protocolSha256','protocol']);
    valid(b.schema===schema && b.projectId===projectId && b.id===id && b.previous===(previous?.sha256??null) &&
      text(b.reason,1000) && (b.action==='baseline' ? b.at===null : time(b.at)));
    const {version}=unpack(b.protocol);
    if (previous) {
      valid(['save','restore'].includes(b.action) && version===previous.body.protocol.version+1);
    } else valid(b.action==='baseline' || (b.action==='create' && version===1));
    if (b.action==='restore') {
      const source=versions.get(b.restoredFrom);
      valid(source && b.restoredFrom<version-1 && await reviewDigest({...source,version})===b.protocolSha256);
    } else valid(b.restoredFrom===null);
    valid(await reviewDigest(b.protocol)===b.protocolSha256 && await reviewDigest(b)===row.sha256);
    versions.set(version,b.protocol);
    previous=row;
  }
  if (current) {
    const protocol=projection(current);
    if (!rows.length) {
      rows.push(await record(projectId,id,protocol,null,'baseline','',null,null));
    } else valid((current.version??1)===previous.body.protocol.version &&
      await reviewDigest(protocol)===previous.body.protocolSha256,
      'The saved text differs from the last local version. Inspect the original backup before continuing.');
  }
  valid(protocolStamp(project,id)===stamp,stale);
  const view={id,rows:structuredClone(rows)};
  context.set(view,{stamp,project,id,current,rows});
  return view;
}

export function protocolDiff(earlier,later) {
  unpack(earlier); unpack(later);
  const fields=p=>new Map([['title',['Study title',p.title]],['template',['Template',TEMPLATES[p.template].label]],
    ...p.sections.map(s=>[s.id,[s.label,s.value]])]);
  const before=fields(earlier), after=fields(later);
  return [...new Set([...before.keys(),...after.keys()])].flatMap(id=>{
    const a=before.get(id), b=after.get(id);
    return a?.[1]===b?.[1] ? [] : [{id,label:(b??a)[0],before:a?.[1]??null,after:b?.[1]??null}];
  });
}

export async function planRevision(view,request,at=new Date().toISOString()) {
  const state=context.get(view);
  valid(state && time(at),stale);
  const {project,id,stamp,current,rows}=state;
  valid(protocolStamp(project,id)===stamp,stale);
  const latest=rows.at(-1);
  const version=(latest?.body.protocol.version??0)+1;
  const reason=request.reason??'';
  valid(text(reason,1000),'Keep the local change note under 1,001 characters.');
  const restoredFrom=request.restoredFrom??null;
  let draft,linkedRuns,evidence;
  if (restoredFrom!==null) {
    const found=rows.find(r=>r.body.protocol.version===restoredFrom);
    valid(found && restoredFrom<version-1 && !request.fields,'Choose an earlier version to restore.');
    draft=unpack(found.body.protocol);
    linkedRuns=structuredClone(current.linkedRuns??[]);
    evidence=structuredClone(current.evidence??[]);
  } else {
    valid(request.fields && typeof request.fields==='object' && !Array.isArray(request.fields));
    draft=request.fields;
    linkedRuns=structuredClone(request.linkedRuns??[]);
    evidence=structuredClone(request.evidence??[]);
  }
  valid(Array.isArray(linkedRuns) && linkedRuns.every(idOk) && Array.isArray(evidence) &&
    evidence.every(e=>e && typeof e.title==='string' && typeof e.url==='string'));
  const protocol=projection({...draft,version});
  const updated={id,...unpack(protocol),linkedRuns,evidence,createdAt:current?.createdAt??at,updatedAt:at};
  const item=await record(project.id,id,protocol,at,restoredFrom!==null?'restore':latest?'save':'create',
    reason.trim(),restoredFrom,latest?.sha256??null);
  valid(protocolStamp(project,id)===stamp,stale);
  const chain={id,entries:[...rows,item]};
  let consumed=false;
  return { version, apply(target) {
    valid(!consumed && target===project && protocolStamp(target,id)===stamp,stale);
    const drafts=[...target.protocols], history=(target.protocolHistory??[]).filter(entry=>entry.id!==id);
    const index=drafts.findIndex(d=>d.id===id);
    if (index===-1) drafts.unshift(updated);
    else drafts[index]=updated;
    history.push(chain);
    target.protocols=drafts; target.protocolHistory=history;
    consumed=true;
  }};
}

export function removeProtocol(project,id,stamp) {
  valid(protocolStamp(project,id)===stamp && project.protocols.some(d=>d.id===id),stale);
  project.protocols=project.protocols.filter(d=>d.id!==id);
  if (project.protocolHistory) project.protocolHistory=project.protocolHistory.filter(d=>d.id!==id);
}
