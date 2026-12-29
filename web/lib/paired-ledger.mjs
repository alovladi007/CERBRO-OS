// Keep extraction notes editable without treating a previous reader's decision
// as an editable form field. This does not authenticate imported workspace data.
import {pairedScreen} from './research-tools.mjs';

const fields=['first','second','resolution','reason'];
export const annotations=Object.freeze(['extraction','bias','certainty']);
const vote=x=>['include','exclude'].includes(x);
const ensure=(condition,message)=>{if (!condition) throw Error(message);};
const keyOK=k=>typeof k==='string' && k.trim().length>0;
const stale='The selected project, publication or decisions changed. Reopen paired review.';

function rows(project) {
  const ledger=project?.pairedReview??[];
  ensure(Array.isArray(ledger) && ledger.every(r=>r && keyOK(r.key)) &&
    new Set(ledger.map(r=>r.key)).size===ledger.length,'The ledger contains invalid or duplicate records. Review the original backup.');
  return ledger;
}

export function fixedDecision(project,key,row) {
  // Older workspaces may have only the applied screening stage left after an
  // extraction edit. Do not infer any missing evidence from the project history.
  const applied=Object.hasOwn(project.screening??{},key)?project.screening[key]:undefined;
  return !!(row && ['stage','firstReason','secondReason'].some(k=>Object.hasOwn(row,k)) ||
    applied && (Object.hasOwn(applied,'stage') || Object.hasOwn(applied,'prior')));
}

export function reviewStage(project,row) {
  if (!fixedDecision(project,row.key,row)) return 'unversioned';
  const applied=Object.hasOwn(project.screening??{},row.key)?project.screening[row.key]:undefined;
  if (applied && Object.hasOwn(applied,'stage') && applied.stage!==row.stage) return 'unresolved';
  return ['abstract','full-text'].includes(row.stage)?row.stage:'unresolved';
}

export function stageAgreement(project) {
  const ledger=rows(project);
  return ['abstract','full-text','unversioned','unresolved'].flatMap(stage=>{
    const subset=ledger.filter(r=>reviewStage(project,r)===stage);
    if (!subset.length) return [];
    if (stage==='unresolved') return [{stage,records:subset.length,paired:null,conflicts:null,agreements:null,kappa:null}];
    return [{stage,records:subset.length,...pairedScreen(subset)}];
  });
}

function snapshot(project) {
  return JSON.stringify([project.id,project.papers.map(p=>[p.key,p.title,p.doi,p.pmid,p.year,p.abstract,p.url]),
    rows(project),project.screening,project.signedReviews]);
}

const open=new WeakMap();
export function selectLedger(project,key) {
  ensure(keyOK(key) && project.papers.filter(p=>p.key===key).length===1,
    'Choose exactly one saved publication with this key.');
  const entry=rows(project).find(r=>r.key===key);
  const result=Object.freeze({key,entry:structuredClone(entry??{}),fixed:fixedDecision(project,key,entry)});
  open.set(result,{project,stamp:snapshot(project)});
  return result;
}

export function stillCurrent(project,selection) {
  const saved=open.get(selection);
  return !!saved && saved.project===project && saved.stamp===snapshot(project);
}

export function saveLedger(project,selection,values) {
  ensure(stillCurrent(project,selection),stale);
  const {key,fixed}=selection,records=rows(project), index=records.findIndex(r=>r.key===key);
  const entry=index<0 ? {key}:structuredClone(records[index]);
  if (fixed) {
    ensure(index>=0,'This record has a screening decision but no paired history. Compare the signed export.');
    ensure(!fields.some(k=>Object.hasOwn(values,k) && values[k]!==entry[k]),
      'A staged decision cannot be changed through an extraction edit.');
  } else {
    for (const k of fields) {
      const value=values[k]??'';
      ensure(typeof value==='string' && (k==='reason' || !value || vote(value)), 'Invalid screening choice.');
      entry[k]=value;
    }
    ensure(!entry.resolution || (entry.first && entry.second && entry.first!==entry.second &&
      entry.reason.trim()),'Adjudication requires two conflicting decisions and a rationale.');
  }
  for (const k of annotations) if (Object.hasOwn(values,k)) {
    ensure(typeof values[k]==='string','Invalid extraction text.');
    entry[k]=values[k];
  }
  const next=records.slice();
  if (index<0) next.push(entry); else next[index]=entry;
  project.pairedReview=next;
  open.delete(selection);
}

export function applyBallot(project,selection,target,ballot) {
  ensure(stillCurrent(project,selection),stale);
  ensure(['first','second'].includes(target) && ballot?.schema==='screening-ballot-v1' &&
    Array.isArray(ballot.votes) && ballot.votes.length,'Expected an independent screening ballot.');
  const records=rows(project);
  const names=new Set(project.papers.map(p=>p.key));
  ensure(names.size===project.papers.length,'Duplicate publication keys must be resolved before importing votes.');
  const next=new Map(records.map(r=>[r.key,r])), seen=new Set();
  for (const item of ballot.votes) {
    const {key,decision}=item??{};
    ensure(keyOK(key) && names.has(key) && !seen.has(key) && vote(decision),
      'Unknown, duplicate, or invalid vote. Check that both reviewers used the same publications.');
    seen.add(key);
    const old=next.get(key);
    ensure(!fixedDecision(project,key,old),'A ballot cannot replace a staged decision. No votes were imported.');
    ensure(!old?.[target] || old[target]===decision,'Imported votes conflict with existing entries in this slot.');
    next.set(key,{...old,key,[target]:decision});
  }
  project.pairedReview=Array.from(next.values());
  open.delete(selection);
}

export function ledgerSummary(project) {
  const byStage=stageAgreement(project);
  const mixed=byStage.length>1 || byStage[0]?.stage==='unresolved';
  return {agreement:mixed?null:pairedScreen(rows(project)),byStage};
}
