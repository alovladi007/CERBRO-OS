// A review uses the exact team projection, including updatedAt. The local
// "dirty" indicator intentionally ignores updatedAt and is not a release ID.
import {projectForSync,projectFingerprint} from './sync-project.mjs';

const hash=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
const uuid=x=>typeof x==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const projectId=x=>typeof x==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(x);
const valid=(ok,message='Unexpected review record. Refresh the project list.')=>{if (!ok) throw Error(message);};
const choice=x=>['accepted','changes-requested'].includes(x);
const revision=x=>Number.isSafeInteger(x) && x>=1;
const time=x=>typeof x==='string' && Number.isFinite(Date.parse(x)) && new Date(x).toISOString()===x;
const canonical=x=>Array.isArray(x) ? '['+x.map(canonical).join(',')+']' :
  x && typeof x==='object' ? '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}' :
  JSON.stringify(x);
export async function publicationHash(project) {
  const text=canonical(project);
  valid(text===canonical(projectForSync(project)), 'The review includes fields outside the project sharing format.');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}

export function publicationStatus(release) {
  if (release.retired) return 'Review authority ended';
  if (!release.current) return 'Superseded';
  if (!release.decision) return 'Awaiting review';
  return release.decision.verdict==='accepted' ? 'Accepted' : 'Changes requested';
}

function summary(record,team,id,releaseId) {
  valid(record && uuid(record.id) && record.teamId===team && record.projectId===id &&
    (!releaseId || record.id===releaseId) && hash(record.projectHash) && revision(record.revision) &&
    time(record.publishedAt) && typeof record.publisher==='string' && typeof record.reviewer==='string' &&
    ['mine','assignedToMe','current','retired','canDecide','canRemove'].every(k=>typeof record[k]==='boolean'));
  valid(record.decision===null || (record.decision && choice(record.decision.verdict) && time(record.decision.at)));
  valid(!(record.mine && record.assignedToMe));
  valid(!record.canDecide || (record.current && record.assignedToMe && !record.retired && !record.decision && !record.mine));
  return Object.freeze({...record,decision:record.decision && Object.freeze({...record.decision})});
}

export function createPublicationClient({state,request,workspace,link,requireUser}) {
  const drafts=new WeakMap(), opened=new WeakMap();
  function enabled() {
    const user=requireUser();
    valid(state.available && state.publications,'This server does not support team publication review.');
    return user;
  }
  const url=(team,id)=>{
    valid(uuid(team) && projectId(id),'Invalid team or project.');
    return 'publications/'+team+'/'+id;
  };
  const stale='The project, account or team link changed. Preview it again before sharing.';
  // A restored workspace can replace a project with another object
  // under the same local ID while a preview is on screen.
  function present(project) {
    const list=workspace.state?.projects;
    if (!Array.isArray(list) || !project || !project.id) return false;
    const copies=list.filter(p=>p.id===project.id);
    return copies.length===1 && copies[0]===project;
  }
  const linked=(project,team)=>{
    if (!present(project)) return null;
    const c=link(project);
    return c && c.teamId===team && projectId(c.id) && revision(c.revision) ? c : null;
  };
  function current(view) {
    const user=enabled();
    const record=opened.get(view);
    valid(record && user===record.user && view.release===record.release,
      'Open the publication again before recording a decision.');
    return record.release;
  }
  return {
    publicationLink(project,team) {
      if (!state.user || !state.publications) return null;
      const c=linked(project,team);
      return c ? {id:c.id,revision:c.revision} : null;
    },
    async previewPublication(project,team,reviewerId) {
      const user=enabled(),c=linked(project,team);
      valid(c && uuid(reviewerId) && reviewerId!==user.id,'Choose another eligible reviewer and a linked team project.');
      const endpoint=url(team,c.id);
      const payload=projectForSync(project),source=canonical(payload),original=canonical(c);
      const projectHash=await publicationHash(payload), fingerprint=await projectFingerprint(payload);
      const same=()=>state.user===user && state.publications && c===linked(project,team) &&
        canonical(c)===original && canonical(projectForSync(project))===source;
      valid(same(),stale);
      const draft=Object.freeze({project:structuredClone(payload),teamId:team,projectId:c.id,
        baseRevision:c.revision,reviewerId,projectHash});
      drafts.set(draft,{user,project,c,payload,source,endpoint,same,fingerprint});
      return draft;
    },
    async publishReview(draft) {
      const user=enabled(),snap=drafts.get(draft);
      valid(snap && user===snap.user && snap.same() && canonical(draft.project)===snap.source,stale);
      // A lost response must be reconciled by reopening the list, never by
      // silently retrying via ordinary sync or creating a second project.
      drafts.delete(draft);
      const {project,c,payload,fingerprint}=snap;
      const result=await request(snap.endpoint+'/publish','POST',
        {baseRevision:draft.baseRevision,project:payload,reviewerId:draft.reviewerId});
      valid(result?.teamId===draft.teamId && result.id===draft.projectId && uuid(result.releaseId) &&
        result.revision===draft.baseRevision+1 && result.projectHash===draft.projectHash,
        'The publication response differs from the preview. Refresh the team before continuing.');
      if (user===state.user && present(project) && project.sync===c && c.revision===draft.baseRevision &&
          c.id===draft.projectId && c.teamId===draft.teamId) {
        project.sync={...c,revision:result.revision,fingerprint};
        if (!await workspace.save()) throw Error('Published on the server. Local save failed. Download the team copy before continuing.');
      }
      return result;
    },
    async listPublications(team,id) {
      const user=enabled(), list=await request(url(team,id));
      valid(user===state.user && list?.project?.teamId===team && list.project.id===id &&
        revision(list.project.revision) && hash(list.project.hash) && Array.isArray(list.releases) &&
        list.releases.length<=100 && typeof list.canPublish==='boolean');
      const releases=list.releases.map(item=>summary(item,team,id));
      valid(new Set(releases.map(r=>r.id)).size===releases.length &&
        new Set(releases.map(r=>r.revision)).size===releases.length &&
        releases.every(r=>r.revision<=list.project.revision && (!r.current ||
          (r.revision===list.project.revision && r.projectHash===list.project.hash))));
      return {...list,releases:releases.sort((a,b)=>b.revision-a.revision)};
    },
    async openPublication(team,id,releaseId) {
      const user=enabled();
      valid(uuid(releaseId));
      const record=await request(url(team,id)+'/'+releaseId);
      const release=summary(record?.release,team,id,releaseId);
      const project=structuredClone(record.project);
      valid(await publicationHash(project)===release.projectHash && user===state.user,
        'The saved team snapshot differs from its fingerprint or the account changed.');
      const view=Object.freeze({release,project});
      opened.set(view,{release,user,text:canonical(project)});
      return view;
    },
    async decidePublication(view,verdict) {
      const release=current(view);
      valid(release.canDecide && choice(verdict) && canonical(view.project)===opened.get(view).text,
        'This copy is not available for that decision. Reopen the publication.');
      const {teamId,projectId,id,revision,projectHash}=release;
      opened.delete(view);
      const result=await request(url(teamId,projectId)+'/'+id+'/decide','POST',{revision,projectHash,verdict});
      const updated=summary(result?.release,teamId,projectId,id);
      valid(updated.revision===revision && updated.projectHash===projectHash &&
        updated.decision?.verdict===verdict && !updated.canDecide);
      return updated;
    },
    async removePublication(view) {
      const release=current(view);
      valid(release.canRemove,'Only a team owner can remove a review publication.');
      const {teamId,projectId,id,revision,projectHash}=release;
      opened.delete(view);
      const result=await request(url(teamId,projectId)+'/'+id+'/remove','POST',{revision,projectHash});
      valid(result?.removed===true);
    },
  };
}
