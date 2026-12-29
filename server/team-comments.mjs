// A discussion belongs to one published team copy. It is never part of
// project JSON, runner inputs, notifications or a colleague's account export.
import { randomUUID } from 'node:crypto';
import { fingerprint } from './replay-methods.mjs';

export const COMMENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS cerebro_comments (
  id uuid PRIMARY KEY, team_id text NOT NULL REFERENCES cerebro_teams ON DELETE CASCADE,
  project_id text NOT NULL, revision integer NOT NULL CHECK (revision > 0),
  author text NOT NULL REFERENCES cerebro_users ON DELETE CASCADE,
  created_at timestamptz NOT NULL, resolved_at timestamptz,
  body bytea NOT NULL CHECK (octet_length(body) BETWEEN 29 AND 32768),
  FOREIGN KEY (team_id, project_id) REFERENCES cerebro_projects(owner, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS cerebro_comments_project ON cerebro_comments(team_id, project_id, created_at, id);
CREATE INDEX IF NOT EXISTS cerebro_comments_author ON cerebro_comments(author, created_at, id);
`;
const schema='cerebro-comment-v1';
const maxPosts=200;
const fail=(status,message)=>{ throw Object.assign(Error(message),{status}); };
const exact=(value,keys)=>!!value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
const uuid=id=>typeof id==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const bodyText=s=>typeof s==='string' && s.trim().length>0 && s.length<=2000 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s);
const protocolOk=p=>p===null || (exact(p,['title','version']) && typeof p.title==='string' && p.title.length<=500 &&
  Number.isSafeInteger(p.version) && p.version>0);
const mismatch=()=>fail(409,'The project or thread changed. Open comments again.');
const when=date=>date===null?null:new Date(date).toISOString();

// Route metadata is useful for queries and cascading deletes. Authenticate
// each column against the sealed copy before deriving access or attribution.
export function openComment(store,row) {
  const item=store.open({owner:row.team_id,id:row.id,body:row.body});
  if (!exact(item,['schema','id','teamId','projectId','revision','author','createdAt','projectHash','text','parentId','protocol','resolvedAt']) ||
      item.schema!==schema || !uuid(item.id) || item.id!==row.id || item.teamId!==row.team_id ||
      item.projectId!==row.project_id || item.revision!==row.revision || item.author!==row.author ||
      item.createdAt!==when(row.created_at) || item.resolvedAt!==when(row.resolved_at) ||
      !bodyText(item.text) || !protocolOk(item.protocol) || !Number.isSafeInteger(item.revision) || item.revision<=0 ||
      typeof item.projectHash!=='string' || !/^[a-f0-9]{64}$/.test(item.projectHash) ||
      (item.parentId!==null && (!uuid(item.parentId) || item.parentId===item.id || item.resolvedAt!==null)))
    throw Error('Invalid stored team comment.');
  return item;
}

// No protocol titles or other authors' posts are returned here. An author
// retains access to their own words after leaving a team.
export async function authoredComments(client,store,user) {
  const {rows}=await client.query('SELECT * FROM cerebro_comments WHERE author=$1 ORDER BY created_at,id',[user.id]);
  return rows.map(row=>{
    const {id,teamId,projectId,revision,text,createdAt,resolvedAt,parentId}=openComment(store,row);
    return {id,teamId,projectId,revision,text,createdAt,resolvedAt,parentId};
  });
}

export async function manageComments(client,{store,user,team,users,project,action,data,now,record}) {
  const members=new Map(team.members.map(m=>[m.userId,m.role]));
  const role=members.get(user.id);
  if (!role || !project || project.teamId!==team.id) fail(404,'Project not found.');
  const canWrite=role==='owner' || role==='editor';
  const {revision}=project, hash=fingerprint(project.project);
  if (action!=='list') {
    if (!canWrite) fail(403,'Your role in this team is view only.');
    const fields=action==='post'?['text','parentId','protocolIndex']:['id'];
    if (!exact(data,['revision','hash',...fields])) fail(400,'Invalid comment fields.');
    if (data.revision!==revision || data.hash!==hash) mismatch();
  }
  const {rows}=await client.query(`SELECT * FROM cerebro_comments
    WHERE team_id=$1 AND project_id=$2 ORDER BY created_at,id LIMIT 201`,[team.id,project.id]);
  if (rows.length>maxPosts) throw Error('Unexpected team discussion size.');
  const items=rows.map(row=>openComment(store,row));
  const current=c=>c.revision===revision && c.projectHash===hash;
  const moderate=c=>canWrite && (c.author===user.id || role==='owner');
  const activeRoot=c=>current(c) && c.parentId===null;
  const targets=project.project.protocols.flatMap(({title,version=1},index)=>
    protocolOk({title,version})?[{index,title,version}]:[]);
  if (action==='list') {
    const names=new Map(users.filter(u=>members.has(u.id)).map(u=>[u.id,u.username]));
    return {project:{name:project.project.name,revision,hash},canWrite,targets,
      comments:items.map(c=>({
        id:c.id,parentId:c.parentId,revision:c.revision,current:current(c),
        author:names.get(c.author)??'Former member',mine:c.author===user.id,
        createdAt:c.createdAt,text:c.text,protocol:c.protocol,resolvedAt:c.resolvedAt,
        canResolve:moderate(c) && activeRoot(c),canDelete:moderate(c),
        canReply:canWrite && activeRoot(c) && c.resolvedAt===null && items.length<maxPosts,
      }))};
  }
  const at=new Date(now()).toISOString();
  if (action==='post') {
    if (!bodyText(data.text)) fail(400,'Enter a comment of 1–2,000 characters.');
    if (items.length>=maxPosts) fail(409,'The project has reached its limit of 200 posts.');
    const {parentId,protocolIndex}=data;
    let protocol=null;
    if (parentId!==null) {
      if (!uuid(parentId) || protocolIndex!==null) fail(400,'Invalid reply target.');
      const parent=items.find(c=>c.id===parentId);
      if (!parent || !activeRoot(parent) || parent.resolvedAt!==null) mismatch();
      protocol=parent.protocol;
    } else if (protocolIndex!==null) {
      const target=targets.find(t=>t.index===protocolIndex);
      if (!target) fail(400,'Invalid published protocol.');
      protocol={title:target.title,version:target.version};
    }
    const item={schema,id:randomUUID(),teamId:team.id,projectId:project.id,revision,author:user.id,
      createdAt:at,projectHash:hash,text:data.text.trim(),parentId,protocol,resolvedAt:null};
    await client.query(`INSERT INTO cerebro_comments(id,team_id,project_id,revision,author,created_at,body)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`,[item.id,team.id,project.id,revision,user.id,at,store.seal(item)]);
  } else {
    const item=items.find(c=>c.id===data.id);
    if (!item) mismatch();
    if (!moderate(item)) fail(403,'Only the author or a team owner can do this.');
    if (action==='remove') {
      // A missing parent is intentional. Other authors keep their replies.
      await client.query('DELETE FROM cerebro_comments WHERE id=$1',[item.id]);
    } else {
      if (!['resolve','reopen'].includes(action) || !activeRoot(item) ||
          (action==='resolve')!==(item.resolvedAt===null)) mismatch();
      item.resolvedAt=action==='resolve'?at:null;
      await client.query('UPDATE cerebro_comments SET resolved_at=$2,body=$3 WHERE id=$1',
        [item.id,item.resolvedAt,store.seal(item)]);
    }
  }
  record('comment.'+action,project.id);
  return {ok:true};
}
