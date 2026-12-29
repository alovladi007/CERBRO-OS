// A backup may span many projects. Check the entire candidate in isolation before offering a replacement.
import {normalize, SCHEMA, WorkspaceRecordError} from './store.mjs';

export const MAX_BACKUP_BYTES=100_000_000;
const requireValid=(ok,message)=>{if (!ok) throw Error(message);};
const invalid='Choose a valid UTF-8 Cerebro OS or AXON workspace backup.';
const stale='This workspace changed while the backup was open. Choose the file again.';
const legacyError='This AXON backup would lose records during migration. Check the original file.';
const failed=(section,number)=>Error('Could not verify '+section+' in backup project '+number+'. The current workspace is unchanged.');

async function candidate(file) {
  requireValid(file instanceof Blob && file.size>0,invalid);
  requireValid(file.size<=MAX_BACKUP_BYTES,'Choose a backup up to 100 MB.');
  let data,workspace;
  try {
    data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
    const legacy=data.schema===undefined || data.schema==='axon-workspace-v1';
    if (legacy) {
      if (Object.hasOwn(data,'projects') || !['papers','protocols','runs'].every(key=>Array.isArray(data[key])))
        throw Error();
    } else if (data.schema!==SCHEMA || ['papers','protocols','runs'].some(key=>Object.hasOwn(data,key))) {
      // Do not let a mixed envelope take the single-project migration path.
      throw Error();
    }
    workspace=normalize(data);
  } catch (error) {
    if (error instanceof WorkspaceRecordError) throw failed(error.section,error.number);
    throw Error(invalid);
  }
  if (data.schema!==SCHEMA) {
    requireValid(['papers','protocols','runs'].every(k=>data[k].length===workspace.projects[0][k].length),legacyError);
  }
  return workspace;
}

function importableRun(r) {
  if (!Number.isFinite(Date.parse(r.at))) return false;
  if (r.provenanceSchema!=='cerebro-provenance-v2') return true; // AXON and pre-v2 records can lack IDs and digests.
  const digest=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
  return !!r.id?.trim() && !!r.methodVersion?.trim() && new Date(r.at).toISOString()===r.at &&
    r.fingerprintEncoding==='JSON.stringify UTF-8 SHA-256' && digest(r.inputSha256) && digest(r.resultSha256) &&
    (r.fullResultSha256===undefined || digest(r.fullResultSha256)) && Object.hasOwn(r,'input') && Object.hasOwn(r,'result');
}

function validReceipt(row) {
  return row?.schema==='cerebro-reference-import-v1' && row.source==='CSL-JSON' &&
    typeof row.fileSha256==='string' && /^[a-f0-9]{64}$/.test(row.fileSha256) &&
    typeof row.at==='string' && Number.isFinite(Date.parse(row.at)) && new Date(row.at).toISOString()===row.at &&
    [row.total,row.ready,row.duplicate,row.conflict,row.unsupported,row.invalid,row.omittedFields,row.imported]
      .every(n=>Number.isSafeInteger(n) && n>=0) &&
    row.ready+row.duplicate+row.conflict+row.unsupported+row.invalid===row.total &&
    row.imported>0 && row.imported<=row.ready;
}

async function checkProject(p,index) {
  let section='analysis records';
  try {
    if (!p.runs.every(importableRun)) throw Error();
    if (Object.hasOwn(p,'protocolHistory')) {
      section='protocol history';
      const {inspectHistory}=await import('../../lib/protocol-history.mjs');
      if (!Array.isArray(p.protocolHistory)) throw Error();
      for (const chain of p.protocolHistory) await inspectHistory(p,chain.id);
    }
    if (Object.hasOwn(p,'researchNotebook')) {
      section='research notebook';
      const {verifyNotebook}=await import('../../lib/research-notebook.mjs');
      await verifyNotebook(p);
    }
    if (Object.hasOwn(p,'searchMonitoring')) {
      section='saved search monitoring';
      const {readMonitoring}=await import('../../lib/search-monitor.mjs');
      readMonitoring(p);
    }
    if (Object.hasOwn(p,'referenceImports')) {
      section='citation import receipts';
      if (!Array.isArray(p.referenceImports) || !p.referenceImports.every(validReceipt)) throw Error();
    }
    if (Object.hasOwn(p,'studyPlans')) {
      section='study plan history';
      if (!Array.isArray(p.studyPlans)) throw Error();
      if (p.studyPlans.length) {
        const {inspectStudyPlans}=await import('../../lib/study-plan.mjs');
        const {fieldsFor}=await import('../../lib/protocol-fields.mjs');
        const {plans}=await inspectStudyPlans(p,fieldsFor);
        // A missing source, changed protocol or deleted run may legitimately block a preserved plan.
        if (plans.some(plan=>plan.status==='invalid')) throw Error();
      }
    }
  } catch { throw failed(section,index+1); }
}

async function checkProjects(backup) {
  for (const [index,project] of backup.projects.entries()) await checkProject(project,index);
}

// Inspect the frozen file, never the mutable live project. A lower ceiling is
// useful for small boundary tests, but cannot override the actual restore cap.
export async function classifyWorkspaceExport(file,limit=MAX_BACKUP_BYTES) {
  requireValid(file instanceof Blob && Number.isSafeInteger(limit) && limit>0 && limit<=MAX_BACKUP_BYTES,invalid);
  if (file.size>limit) return 'oversize';
  try {
    await checkProjects(await candidate(file));
    return 'backup';
  } catch { return 'unverified'; }
}

/** Return counts and a single-use operation. No candidate records or private notes enter the confirmation. */
export async function preflightWorkspaceBackup(file,store) {
  const {state,expected,recovery}=store;
  const active=state.activeProjectId;
  const projects=state.projects.map(p=>[p,p.updatedAt]);
  const current=()=>store.state===state && store.expected===expected && store.recovery===recovery &&
    !store.dirty && state.activeProjectId===active && state.projects.length===projects.length &&
    projects.every(([p,stamp],i)=>p===state.projects[i] && p.updatedAt===stamp);
  requireValid(!store.dirty,'Wait for local changes to finish saving before restoring a backup.');
  requireValid(!recovery || recovery.recoverable,'Local storage is unavailable. Export this tab before closing.');
  const backup=await candidate(file);
  requireValid(current(),stale);
  await checkProjects(backup);
  requireValid(current(),stale);
  let used=false;
  return Object.freeze({
    projects:backup.projects.length,
    records:backup.projects.reduce((n,p)=>n+p.papers.length,0),
    async apply() {
      requireValid(!used && current(),stale);
      used=true;
      return store.restore(backup);
    }
  });
}
