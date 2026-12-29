import { citationOf, reviewDigest, verifyReview } from './signed-review.mjs';

// This adapter is shared by the preview and final application. Never infer
// eligibility from unrelated local notes, reviewer labels or similar titles.
export function protocolOf(draft, fields) {
  return {title:draft.title,version:draft.version,template:draft.template || 'generic',
    sections:fields.filter(([id])=>id!=='title').map(([id,label])=>({id,label,value:String(draft[id]??'')}))};
}

const batchOf = (project,stage) => stage==='abstract' ? project.papers :
  project.papers.filter(p=>project.screening[p.key]?.decision==='include');

export async function prepareCitations(project, stage, abstracts) {
  const eligible=batchOf(project,stage);
  if (!eligible.length) throw Error(stage==='abstract' ? 'Save citations in this project first.' : 'Include records at title and abstract screening before full-text review.');
  if (eligible.length>500) throw Error('Choose a project with at most 500 eligible records per review.');
  return Promise.all(eligible.map(p=>citationOf(p,abstracts)));
}

export async function planApplication(final,project,fieldsFor) {
  const start=project.updatedAt;
  const verified=await verifyReview(final);
  const {batch,items,decisions,digest,protocolHash}=verified;
  const versions=await Promise.all(project.protocols.map(draft=>reviewDigest(protocolOf(draft,fieldsFor(draft)))));
  if (!versions.includes(protocolHash)) throw Error('The signed protocol no longer matches a saved version in this project.');
  if ((project.signedReviews||[]).some(r=>r.id===batch.id)) throw Error('This batch was already applied.');
  const abstracts=batch.citations.some(c=>c.abstract);
  const eligible=batchOf(project,batch.stage);
  const local=await prepareCitations(project,batch.stage,abstracts);
  const refs=new Map(local.map((c,i)=>[c.ref,i]));
  if (refs.size!==local.length || local.length!==batch.citations.length)
    throw Error('The eligible records have changed. Compare the review with the original project.');
  const history=project.pairedReview || [];
  const rows=[];
  for (const [i,c] of batch.citations.entries()) {
    const index=refs.get(c.ref);
    if (index===undefined || await reviewDigest(local[index])!==await reviewDigest(c))
      throw Error('Publication details have changed since assignment.');
    const key=eligible[index].key;
    const old=project.screening[key];
    const pair=history.find(entry=>entry.key===key);
    if (batch.stage==='abstract' && (old || pair?.first || pair?.second))
      throw Error('This batch would overwrite earlier screening. Use the signed export to compare instead.');
    if (batch.stage==='full-text' && (old?.stage==='full-text' || pair?.stage==='full-text'))
      throw Error('This batch would replace a previous full-text review.');
    const item=items[i],decision=decisions[i];
    const prior=old ? {decision:old.decision,reason:old.reason||null,at:old.at||null} : null;
    const screened={decision:decision.decision,reason:decision.reason,at:verified.closed,
      stage:batch.stage,...(prior?{prior}:{})};
    const entry={...(pair || {}),key,stage:batch.stage,first:item.first,second:item.second,
      resolution:item.first!==item.second ? decision.decision : '',reason:decision.rationale || decision.reason || '',
      firstReason:item.firstReason,secondReason:item.secondReason};
    rows.push({key,screened,entry,...(pair?{priorPair:structuredClone(pair)}:{})});
  }
  if (project.updatedAt!==start) throw Error('The project changed during verification. Check the batch again.');
  return {projectId:project.id,sourceVersion:start,rows,record:{id:batch.id,stage:batch.stage,
    protocolHash,digest,closed:verified.closed,agreement:verified.agreement,reviewers:verified.reviewers,
    conflicts:verified.conflicts,priorPairs:rows.filter(r=>r.priorPair).map(r=>r.priorPair)}};
}

export function applyPlan(project,plan) {
  if (project.id!==plan.projectId || project.updatedAt!==plan.sourceVersion ||
      (project.signedReviews||[]).some(s=>s.id===plan.record.id))
    throw Error('The project changed during review. Check the batch again.');
  const pairs=new Map((project.pairedReview||[]).map(entry=>[entry.key,entry]));
  const screening={...project.screening};
  for (const row of plan.rows) {
    pairs.set(row.key,row.entry);
    screening[row.key]=row.screened;
  }
  project.screening=screening;
  project.pairedReview=Array.from(pairs.values());
  (project.signedReviews??=[]).push(plan.record);
}
