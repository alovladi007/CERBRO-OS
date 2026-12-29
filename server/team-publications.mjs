// A release is an explicitly frozen, already-synchronized team document.
// Only a decision or loss of authority can change its separate sealed record.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { fingerprint } from './replay-methods.mjs';
import { projectForSync } from '../web/app/js/sync-project.mjs';

export const PUBLICATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS cerebro_publications (
  id uuid PRIMARY KEY, team_id text NOT NULL REFERENCES cerebro_teams ON DELETE CASCADE,
  project_id text NOT NULL, revision integer NOT NULL CHECK (revision > 0),
  publisher text REFERENCES cerebro_users ON DELETE SET NULL,
  reviewer text REFERENCES cerebro_users ON DELETE SET NULL,
  retired boolean NOT NULL DEFAULT false, decided boolean NOT NULL DEFAULT false,
  meta bytea NOT NULL CHECK (octet_length(meta) BETWEEN 29 AND 8192),
  snapshot bytea NOT NULL CHECK (octet_length(snapshot) BETWEEN 29 AND 2101248),
  UNIQUE(team_id, project_id, revision),
  CHECK (publisher IS NULL OR reviewer IS NULL OR publisher <> reviewer),
  CHECK (retired OR (publisher IS NOT NULL AND reviewer IS NOT NULL)),
  FOREIGN KEY (team_id, project_id) REFERENCES cerebro_projects(owner,id)
    ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS cerebro_publications_publisher ON cerebro_publications(publisher);
CREATE INDEX IF NOT EXISTS cerebro_publications_reviewer ON cerebro_publications(reviewer);
`;

const metaSchema = 'cerebro-team-publication-v1';
const snapshotSchema = 'cerebro-team-snapshot-v1';
const verdicts = ['accepted','changes-requested'];
const fields = 'id,team_id,project_id,revision,publisher,reviewer,retired,decided,meta';
const exact = (v,keys) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const stamp = s => typeof s === 'string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
const actor = id => id === null || (typeof id === 'string' && id.length > 0 && id.length <= 128);
const editor = (team,id) => team.members.some(m => m.userId === id && ['owner','editor'].includes(m.role));
const verified = ok => { if (!ok) throw Error('Cannot verify team publication.'); };
const fail = (status,message) => { throw Object.assign(Error(message), {status}); };
const conflict = () => fail(409,'This publication has changed or can no longer be reviewed. Refresh the team copy.');

const scope = item => ({ id:item.id, teamId:item.teamId, projectId:item.projectId, revision:item.revision });
function openMeta(store,row) {
  const m = store.open({owner:row.team_id,id:row.id,body:row.meta});
  verified(exact(m,['schema','id','teamId','projectId','revision','publisher','reviewer','retired','publishedAt','projectHash','decision']) &&
    m.schema === metaSchema && uuid(m.id) && m.id === row.id && m.teamId === row.team_id && m.projectId === row.project_id &&
    Number.isSafeInteger(m.revision) && m.revision > 0 && m.revision === row.revision && stamp(m.publishedAt) &&
    typeof m.projectHash === 'string' && /^[a-f0-9]{64}$/.test(m.projectHash) &&
    actor(m.publisher) && actor(m.reviewer) && row.publisher === m.publisher && row.reviewer === m.reviewer &&
    typeof m.retired === 'boolean' && m.retired === row.retired && (m.retired || (m.publisher && m.reviewer)) &&
    (!m.publisher || m.publisher !== m.reviewer) && row.decided === (m.decision !== null) &&
    (m.decision === null || (exact(m.decision,['at','verdict']) && verdicts.includes(m.decision.verdict) &&
      stamp(m.decision.at) && m.decision.at >= m.publishedAt)));
  return m;
}

export function openPublication(store,row) {
  const release = openMeta(store,row);
  const copy = store.open({owner:row.team_id,id:row.id,body:row.snapshot});
  verified(exact(copy,['schema','id','teamId','projectId','revision','project']) &&
    copy.schema === snapshotSchema && isDeepStrictEqual(scope(copy),scope(release)) &&
    fingerprint(copy.project) === release.projectHash && isDeepStrictEqual(projectForSync(copy.project),copy.project));
  return { release, project:copy.project };
}

export function sealPublication(store,record,publisher,reviewer) {
  const release = {
    schema:metaSchema,id:randomUUID(),teamId:record.teamId,projectId:record.id,revision:record.revision,
    publisher,reviewer,retired:false,publishedAt:record.updatedAt,projectHash:fingerprint(record.project),decision:null,
  };
  const snapshot = store.seal({schema:snapshotSchema,...scope(release),project:record.project});
  return { release, snapshot, meta:store.seal(release) };
}

// A first publication and its live document are committed together. The project
// foreign key is deferred because PostgresStore.save writes projects after this callback.
export async function publish(client,{store,team,record,user,reviewerId}) {
  if (!editor(team,user.id) || reviewerId === user.id || !reviewerId || !actor(reviewerId) || !editor(team,reviewerId))
    fail(403,'Choose a different current team owner or editor to review this publication.');
  const {release,snapshot,meta} = sealPublication(store,record,user.id,reviewerId);
  const {rows:[usage]} = await client.query(`SELECT count(*) AS n,
    coalesce(sum(octet_length(snapshot) + 8192),0) AS bytes FROM cerebro_publications WHERE team_id=$1`,[team.id]);
  // Reserve the entire metadata allowance so a later decision cannot exceed the team budget.
  if (Number(usage.n) >= 100 || Number(usage.bytes) + snapshot.length + 8192 > 16*1024*1024)
    fail(409,'This team has reached its publication limit. An owner must remove a release to free space.');
  await client.query(`INSERT INTO cerebro_publications
    (id,team_id,project_id,revision,publisher,reviewer,meta,snapshot) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
  [release.id,team.id,record.id,record.revision,user.id,reviewerId,meta,snapshot]);
  record.releaseId = release.id;
  return release;
}

function summary(m,team,users,user,record) {
  const names = new Map(users.filter(u => team.members.some(t=>t.userId===u.id)).map(u => [u.id,u.username]));
  const label = id => !id ? 'Deleted account' : names.get(id) ?? 'Former member';
  const current = record.revision === m.revision;
  verified(m.teamId === team.id && m.projectId === record.id && record.teamId === team.id &&
    m.revision <= record.revision && (current === (record.releaseId === m.id)) &&
    (!current || (record.updatedAt === m.publishedAt && fingerprint(record.project) === m.projectHash)) &&
    (m.retired || (editor(team,m.publisher) && editor(team,m.reviewer))));
  return { ...scope(m),projectHash:m.projectHash,publishedAt:m.publishedAt,
    publisher:label(m.publisher),reviewer:label(m.reviewer),mine:m.publisher === user.id,
    assignedToMe:m.reviewer === user.id,current,retired:m.retired,
    canDecide:current && !m.retired && !m.decision && m.reviewer === user.id,
    canRemove:team.members.some(u => u.userId === user.id && u.role === 'owner'),decision:m.decision };
}

export async function managePublication(client,{store,team,record,user,users,releaseId,action,data,now,audit}) {
  if (!record || record.teamId !== team.id || !team.members.some(m => m.userId === user.id))
    fail(404,'Team project not found.');
  const key = [team.id,record.id];
  const view = m => summary(m,team,users,user,record);
  if (!releaseId) {
    const {rows} = await client.query(`SELECT * FROM cerebro_publications
      WHERE team_id=$1 AND project_id=$2 ORDER BY revision DESC LIMIT 101`,key);
    verified(rows.length <= 100);
    const releases = rows.map(row => view(openPublication(store,row).release));
    verified(record.releaseId === undefined || releases.some(r => r.id === record.releaseId && r.current));
    return {project:{id:record.id,teamId:team.id,name:record.project.name,revision:record.revision,
      hash:fingerprint(record.project)},canPublish:editor(team,user.id),releases};
  }
  if (!uuid(releaseId)) fail(404,'Publication not found.');
  if (action) {
    if (!editor(team,user.id)) fail(403,'Your team role is view only.');
    if (!exact(data,action === 'decide' ? ['revision','projectHash','verdict'] : ['revision','projectHash']) ||
        !Number.isSafeInteger(data.revision) || data.revision < 1 || typeof data.projectHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(data.projectHash) || (action === 'decide' && !verdicts.includes(data.verdict)))
      fail(400,'Invalid publication request.');
    await client.query('SELECT id FROM cerebro_projects WHERE owner=$1 AND id=$2 FOR UPDATE',key);
  }
  const {rows:[row]} = await client.query(`SELECT * FROM cerebro_publications
    WHERE team_id=$1 AND project_id=$2 AND id=$3${action ? ' FOR UPDATE' : ''}`,[...key,releaseId]);
  if (!row) fail(404,'Publication not found.');
  const {release,project} = openPublication(store,row);
  const info = view(release);
  if (!action) return { release:info, project };
  if (data.revision !== release.revision || data.projectHash !== release.projectHash) conflict();
  if (action === 'remove') {
    if (!info.canRemove) fail(403,'Only an owner can remove a publication.');
    await client.query('DELETE FROM cerebro_publications WHERE id=$1',[release.id]);
    if (info.current) delete record.releaseId;
    audit('publication.removed',release);
    return {removed:true};
  }
  if (!info.assignedToMe || info.mine) fail(403,'Only the designated reviewer can decide.');
  if (!info.canDecide) conflict();
  const at = new Date(now()).toISOString();
  if (at < release.publishedAt) conflict();
  release.decision = {verdict:data.verdict, at};
  const changed = await client.query(`UPDATE cerebro_publications SET meta=$2,decided=true
    WHERE id=$1 AND NOT retired AND NOT decided`,[release.id,store.seal(release)]);
  if (changed.rowCount !== 1) conflict();
  audit('publication.decided',release);
  return {release:view(release)};
}

// Rejoining or regaining a role never renews a lost assignment. On account
// deletion scrub even older teams' sealed metadata before the user FK is cleared.
export async function retirePublications(client,store,userId,teamId) {
  const erase = teamId === undefined;
  const {rows} = await client.query(`SELECT ${fields} FROM cerebro_publications
    WHERE (publisher=$1 OR reviewer=$1) ${erase ? '' : 'AND team_id=$2 AND NOT retired'} ORDER BY id FOR UPDATE`,
    erase ? [userId] : [userId,teamId]);
  for (const row of rows) {
    const item = openMeta(store,row);
    item.retired = true;
    if (erase) {
      if (item.publisher === userId) item.publisher = null;
      if (item.reviewer === userId) item.reviewer = null;
    }
    await client.query('UPDATE cerebro_publications SET retired=true,publisher=$2,reviewer=$3,meta=$4 WHERE id=$1',
      [row.id,item.publisher,item.reviewer,store.seal(item)]);
  }
}

export async function myPublications(client,store,user) {
  const {rows} = await client.query(`SELECT ${fields} FROM cerebro_publications
    WHERE publisher=$1 OR reviewer=$1 ORDER BY id`,[user.id]);
  return rows.map(row => {
    const m = openMeta(store,row);
    const assigned = m.reviewer === user.id;
    return { ...scope(m),projectHash:m.projectHash,publishedAt:m.publishedAt,retired:m.retired,
      role:assigned ? 'reviewer' : 'publisher',...(assigned ? {decision:m.decision} : {}) };
  });
}
