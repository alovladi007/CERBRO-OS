// The caller supplies an already opened, authenticated publication as the
// reference. Local checks never confer permissions or return a decision.
import {reviewDigest} from './signed-review.mjs';
import {protocolOf} from './review-project.mjs';
import {fieldsFor,TEMPLATES} from './protocol-fields.mjs';
import {verifyProjectBundle,MAX_BUNDLE_BYTES} from './project-bundle.mjs';

export {MAX_BUNDLE_BYTES};
export const MAX_PUBLICATION_BYTES=8*1024*1024;
const scope=['teamId','projectId','id','revision'];
const flags=['mine','assignedToMe','current','retired','canDecide','canRemove'];
const keys=[...scope,...flags,'projectHash','publishedAt','publisher','reviewer','decision'];
const hex=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const uuid=s=>typeof s==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const stamp=s=>typeof s==='string' && s.length===24 && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString()===s;
const numbered=n=>Number.isSafeInteger(n) && n>0;
const object=x=>x && typeof x==='object' && !Array.isArray(x);
const exact=(x,list)=>object(x) && Object.keys(x).length===list.length && list.every(k=>Object.hasOwn(x,k));
const check=ok=>{if (!ok) throw Error('Cannot verify this publication record.');};

function validate(view) {
  check(exact(view,['release','project']));
  const {release:r,project:p}=view;
  check(exact(r,keys) && uuid(r.id) && uuid(r.teamId) && typeof r.projectId==='string' &&
    /^[a-zA-Z0-9_-]{1,80}$/.test(r.projectId) && numbered(r.revision) &&
    hex(r.projectHash) && stamp(r.publishedAt) && [r.publisher,r.reviewer].every(s=>
      typeof s==='string' && s.trim() && s.length<=256));
  // Capabilities are projections for the profile that exported the file.
  // They cannot be compared as identity or copied into the live session.
  check(flags.every(k=>typeof r[k]==='boolean') && !(r.mine && r.assignedToMe) &&
    r.canDecide===(r.current && r.assignedToMe && !r.retired && r.decision===null));
  check(r.decision===null || (exact(r.decision,['verdict','at']) &&
    ['accepted','changes-requested'].includes(r.decision.verdict) &&
    stamp(r.decision.at) && r.decision.at>=r.publishedAt));
  check(object(p) && p.schema==='cerebro-project-sync-v1' && Array.isArray(p.protocols));
}

function readRecord(bytes) {
  check(bytes instanceof Uint8Array && bytes.length>0 && bytes.length<=MAX_PUBLICATION_BYTES);
  try {
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    // Reject extreme nesting and huge collections before materializing JSON.
    let quoted=false,depth=0,items=0;
    for (let i=0;i<text.length;i++) {
      const c=text[i];
      if (quoted && c==='\\') {i++;continue;}
      if (c==='"') quoted=!quoted;
      if (quoted) continue;
      if (c==='{' || c==='[') check(++depth<=20);
      if (c==='}' || c===']') depth--;
      if (c===',' || c===':' || c==='[' || c==='{') check(++items<=300000);
    }
    const view=JSON.parse(text);
    validate(view);
    // The existing download is JSON.stringify(view,null,2), then a final LF.
    // Round-tripping rejects duplicate keys, BOMs and hidden trailing data.
    check(JSON.stringify(view,null,2)+'\n'===text);
    return view;
  } catch { throw Error('Choose the original UTF-8 team review export.'); }
}

async function reference(opened) {
  validate(opened);
  const view=structuredClone(opened);
  // The canonical, recursively sorted digest covers updatedAt as well.
  check(await reviewDigest(view.project)===view.release.projectHash);
  return view;
}

export async function comparePublicationRecord(opened,bytes) {
  const file=readRecord(bytes);
  const live=await reference(opened);
  const a=file.release,b=live.release;
  check(await reviewDigest(file.project)===a.projectHash);
  if (scope.some(k=>a[k]!==b[k])) return 'different-release';
  if (a.publishedAt!==b.publishedAt || a.projectHash!==b.projectHash) return 'different-snapshot';
  const pending=a.decision===null && b.decision!==null;
  if (!pending && (a.decision?.verdict!==b.decision?.verdict || a.decision?.at!==b.decision?.at))
    return 'different-decision';
  if (a.publisher!==b.publisher || a.reviewer!==b.reviewer) return 'different-labels';
  // Decisions, loss of authority and supersession are one-way transitions.
  // In reverse the server view may be stale. Never promote a file over it.
  if ((!a.current && b.current) || (a.retired && !b.retired)) return 'different-state';
  if (pending) return 'outdated-pending';
  if (a.current!==b.current || a.retired!==b.retired) return 'outdated-state';
  return !b.current || b.retired ? 'matched-history' : 'matched';
}

// The bundle deliberately omits local IDs. Compare one explicitly selected
// numbered text only, never titles, version numbers alone or run references.
export async function comparePublicationBundle(opened,index,bytes,expected) {
  check(Number.isSafeInteger(index) && index>=0 && index<opened.project.protocols.length);
  check(hex(expected) && bytes instanceof Uint8Array && bytes.length>0 && bytes.length<=MAX_BUNDLE_BYTES);
  const [live,bundle]=await Promise.all([reference(opened),verifyProjectBundle(bytes,expected)]);
  const draft=live.project.protocols[index],portable=bundle.payload.protocol;
  check(object(draft) && Object.hasOwn(TEMPLATES,draft.template??'generic'));
  const fields=fieldsFor(portable);
  const allowed=new Set(['template','version',...fields.map(([id])=>id)]);
  check(Object.keys(portable).every(k=>allowed.has(k)));
  const result={bundleVersion:portable.version,teamVersion:draft.version??null,
    bundleSha256:bundle.sha256,calculations:bundle.payload.runs.length};
  if (draft.version===undefined) return {...result,status:'unnumbered'};
  check(numbered(draft.version));
  if (draft.version!==portable.version) return {...result,status:'different-version'};
  const left=protocolOf(draft,fieldsFor(draft)),right=protocolOf(portable,fields);
  // Preserve original text verbatim. Even a normalization change is material.
  if (JSON.stringify(left)!==JSON.stringify(right)) return {...result,status:'different-text'};
  return {...result,status:'matched',textSha256:await reviewDigest(left)};
}
