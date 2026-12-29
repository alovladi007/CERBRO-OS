// The notebook is a local append-only project field. Digests detect changes, not authorship.
import { sha256 } from './science.mjs';

export const NOTEBOOK_SCHEMA = 'cerebro-research-notebook-v1';
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_NOTEBOOK_RUNS = 8;
export const NOTE_FIELDS = Object.freeze({
  title: 'Experiment title', date: 'Experiment date', question: 'Question', procedure: 'Procedure',
  observations: 'Observations', nextSteps: 'Next steps',
});
const LIMITS = {title: 160, question: 1500, procedure: 4000, observations: 6000, nextSteps: 1500};
const NOTEBOOK_BYTES = 4 * 1024 * 1024;
const MAX_RECORDS = 500;
const verified = new WeakMap();
const bytes = text => new TextEncoder().encode(text).byteLength;
const json = JSON.stringify;
const object = value => value && typeof value === 'object' && !Array.isArray(value)
  && Object.getPrototypeOf(value) === Object.prototype;
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,160}$/.test(value);
const stamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const exact = (row, keys) => object(row) && Object.keys(row).length === keys.length
  && keys.every(key => Object.hasOwn(row,key));
const clean = (value, limit, required=false) => typeof value === 'string' && value.length <= limit
  && (!required || value.length > 0) && value === value.trim()
  && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);
const inline = (value, limit) => clean(value,limit,true) && !/[\n\t]/.test(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value)
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k,canonical(value[k])])) : value;
const ordered = value => json(canonical(value));

function check(ok, message='Invalid notebook history. Recover a known good backup before continuing.') {
  if (!ok) throw Error(message);
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function text(value='') {
  check(typeof value === 'string','Use plain text for notebook fields.');
  return value.replace(/\r\n?/g,'\n').trim();
}

function checkNote(note) {
  check(exact(note,Object.keys(NOTE_FIELDS)));
  check(inline(note.title,LIMITS.title) && clean(note.observations,LIMITS.observations,true),
    'Enter a title and observations within the length limits.');
  for (const k of ['question','procedure','nextSteps']) {
    check(clean(note[k],LIMITS[k]),'Check the length and characters in the experiment text.');
  }
  check(typeof note.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(note.date)
    && stamp(note.date+'T00:00:00.000Z'),'Use a valid experiment date.');
}

function artifact(item) {
  if (item == null) return null;
  const label = text(item.label), digest = text(item.sha256).toLowerCase();
  if (!label && !digest) return null;
  check(inline(label,120) && hex(digest),'Each data or figure reference needs an alias and a SHA-256 digest.');
  return {label,sha256:digest};
}

export async function hashNotebookFile(file) {
  check(file instanceof Blob && file.size > 0 && file.size <= MAX_FILE_BYTES,
    'Choose a nonempty file up to 8 MiB, or enter its SHA-256 manually.');
  const digest = await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
}

const v2 = row => row?.provenanceSchema === 'cerebro-provenance-v2'
  && row.fingerprintEncoding === 'JSON.stringify UTF-8 SHA-256' && inline(row.tool,160)
  && inline(row.methodVersion,160) && stamp(row.at) && hex(row.inputSha256) && hex(row.resultSha256)
  && (row.fullResultSha256 === undefined || hex(row.fullResultSha256))
  && Object.hasOwn(row,'input') && Object.hasOwn(row,'result');
const protocol = row => row.id !== 'new' && typeof row.title === 'string' && row.title.trim()
  && Number.isSafeInteger(row.version) && row.version > 0;
const eligible = (kind,row) => object(row) && identity(row.id) && (kind === 'protocol' ? protocol(row) : v2(row));
const omitted = input => object(input) && Object.keys(input).every(k=>k === 'omitted' || k === 'summary')
  && ['Raw data retained in memory only.',
  'Input larger than 200 kB; fingerprint retained.'].includes(input.omitted);

export function notebookChoices(project) {
  function choices(kind) {
    const rows = project[kind+'s'];
    const seen = new Set(), repeated = new Set();
    for (const row of rows) {
      if (seen.has(row?.id)) repeated.add(row?.id);
      seen.add(row?.id);
    }
    return rows.filter(row=>eligible(kind,row) && !repeated.has(row.id)).map(row=>({
      id:row.id, label:kind === 'protocol' ? row.title.slice(0,200)+' · v'+row.version
        : row.tool+' · '+row.at.slice(0,19).replace('T',' ')+' UTC · '+row.inputSha256.slice(0,10),
    }));
  }
  return {protocols:choices('protocol'),runs:choices('run')};
}

function source(project, kind, id) {
  const matches = project[kind+'s'].filter(row=>row?.id === id);
  if (!matches.length) return {status:'missing'};
  if (matches.length > 1) return {status:'ambiguous'};
  const row = matches[0];
  if (!eligible(kind,row)) return {status:'invalid'};
  const serialized = json(row);
  if (serialized.length > 1024*1024 || bytes(serialized) > 1024*1024) return {status:'oversize'};
  return {serialized};
}

async function reference(kind,serialized) {
  const row = JSON.parse(serialized);
  const digest = await sha256(serialized);
  if (kind === 'protocol') return {id:row.id,version:row.version,sha256:digest};
  const inputOmitted = omitted(row.input);
  check(await sha256(json(row.result)) === row.resultSha256 &&
    (inputOmitted || await sha256(json(row.input)) === row.inputSha256),
    'A stored run has inconsistent input or result fingerprints. Review it in the Library.');
  return {id:row.id,tool:row.tool,methodVersion:row.methodVersion,at:row.at,sha256:digest,
    inputSha256:row.inputSha256,resultSha256:row.resultSha256,inputOmitted};
}

function checkLinks(links) {
  check(exact(links,['protocol','runs','data','figure']));
  const p = links.protocol;
  check(p === null || (exact(p,['id','version','sha256']) && identity(p.id) && p.id !== 'new'
    && Number.isSafeInteger(p.version) && p.version > 0 && hex(p.sha256)));
  check(Array.isArray(links.runs) && links.runs.length <= MAX_NOTEBOOK_RUNS);
  let last = '';
  for (const r of links.runs) {
    check(exact(r,['id','tool','methodVersion','at','sha256','inputSha256','resultSha256','inputOmitted'])
      && identity(r.id) && r.id > last && stamp(r.at) && inline(r.methodVersion,160) && inline(r.tool,160)
      && typeof r.inputOmitted === 'boolean' && [r.sha256,r.inputSha256,r.resultSha256].every(hex));
    last = r.id;
  }
  for (const item of [links.data,links.figure]) {
    check(item === null || (exact(item,['label','sha256']) && inline(item.label,120) && hex(item.sha256)));
  }
}

function checkBookSize(serialized) {
  check(serialized.length <= NOTEBOOK_BYTES && bytes(serialized) <= NOTEBOOK_BYTES,
    'This notebook exceeds 4 MiB. Preserve it in a whole-workspace backup.');
}

function recordDigest(projectId, body) {
  return sha256(ordered({schema:NOTEBOOK_SCHEMA,projectId,body}));
}

function readBook(project) {
  check(identity(project.id),'A stable local project identifier is required.');
  if (!Object.hasOwn(project,'researchNotebook')) return {
    schema:NOTEBOOK_SCHEMA,projectId:project.id,records:[],head:null,
  };
  const book = project.researchNotebook;
  check(exact(book,['schema','projectId','records','head']) && book.schema === NOTEBOOK_SCHEMA
    && book.projectId === project.id && Array.isArray(book.records)
    && book.records.length > 0 && book.records.length <= MAX_RECORDS && hex(book.head));
  const raw = json(book);
  checkBookSize(raw);
  return JSON.parse(raw);
}

export function notebookChanges(previous, record) {
  if (!previous) return [];
  const fields = Object.keys(NOTE_FIELDS).filter(k=>previous.note[k] !== record.note[k]).map(k=>NOTE_FIELDS[k]);
  for (const [key,label] of Object.entries({protocol:'Protocol',runs:'Analysis runs',data:'Data',figure:'Figure'})) {
    if (ordered(previous.links[key]) !== ordered(record.links[key])) fields.push(label);
  }
  return fields;
}

export async function verifyNotebook(project) {
  const book = readBook(project);
  const latest = new Map();
  let previous = null, time = '', seq = 0;
  for (const record of book.records) {
    check(exact(record,['sequence','entry','revision','savedAt','previous','priorRevision','note',
      'links','reason','sha256']));
    const {sha256:digest,...body} = record;
    const prior = latest.get(record.entry);
    check(record.sequence === ++seq && Number.isSafeInteger(record.entry)
      && (prior || record.entry === seq) && record.revision === (prior?.revision ?? 0)+1
      && record.previous === previous && record.priorRevision === (prior?.sha256 ?? null)
      && stamp(record.savedAt) && record.savedAt >= time && hex(digest));
    checkNote(record.note);
    checkLinks(record.links);
    check(prior ? clean(record.reason,600,true) && notebookChanges(prior,record).length > 0 : record.reason === '');
    check(await recordDigest(project.id,body) === digest);
    latest.set(record.entry,record);
    previous = digest;
    time = record.savedAt;
  }
  check(book.head === previous);
  freeze(book);
  for (const record of book.records) verified.set(record,book.projectId);
  return book;
}

export async function notebookLinks(project,record) {
  check(verified.has(record) && verified.get(record) === project.id,'This revision belongs to another project.');
  const {protocol:p,runs} = record.links;
  const items = [...(p ? [['protocol',p]] : []), ...runs.map(r=>['run',r])];
  return Promise.all(items.map(async ([kind,ref])=>{
    const original = source(project,kind,ref.id);
    let status = original.status || 'invalid';
    if (!original.status) {
      try {
        const current = await reference(kind,original.serialized);
        status = ordered(current) === ordered(ref) ? 'matched' : 'changed';
      } catch { status = 'invalid'; }
    }
    return {kind,ref,status};
  }));
}

// Prepare against a specific project head. Recheck it and the selected source bytes synchronously
// inside store.update, preventing a delayed digest from overwriting a newer edit or another project.
export async function prepareNotebookEntry(project, draft, {head,entry=null}={}) {
  const original = json(project.researchNotebook);
  const projectId = project.id;
  const ids = draft.runIds ?? [];
  check(Array.isArray(ids) && ids.length <= MAX_NOTEBOOK_RUNS && ids.every(identity)
    && new Set(ids).size === ids.length,'Choose up to eight distinct runs.');
  const selected = [];
  if (draft.protocolId) selected.push(['protocol',draft.protocolId]);
  for (const id of [...ids].sort()) selected.push(['run',id]);
  const sources = selected.map(([kind,id])=>{
    check(identity(id),'Invalid source identifier.');
    const {serialized} = source(project,kind,id);
    check(serialized,'A selected source is missing, ambiguous, unsupported or over 1 MiB.');
    return {kind,id,serialized};
  });
  const note = Object.fromEntries(Object.keys(NOTE_FIELDS).map(k=>[k,text(draft[k])]));
  const reason = text(draft.reason);
  const links = {protocol:null,runs:[],data:artifact(draft.data),figure:artifact(draft.figure)};
  checkNote(note);
  const book = await verifyNotebook(project);
  check(head === book.head,'The notebook has changed. Reopen it and review the latest entries.');
  check(book.records.length < MAX_RECORDS,'The 500-revision limit is reached. Preserve a workspace backup.');
  const prior = book.records.findLast(r=>r.entry === entry);
  check(entry === null || prior,'Select an existing entry to amend.');
  check(prior ? clean(reason,600,true) : !reason,'Explain the correction in up to 600 characters.');
  for (const {kind,serialized} of sources) {
    const ref = await reference(kind,serialized);
    if (kind === 'protocol') links.protocol = ref;
    else links.runs.push(ref);
  }
  checkLinks(links);
  const sequence = book.records.length+1, savedAt = new Date().toISOString();
  check(!book.records.length || savedAt >= book.records.at(-1).savedAt,
    'The local clock precedes the last save. Check the clock before adding a revision.');
  const body = {sequence,entry:entry ?? sequence,revision:(prior?.revision ?? 0)+1,savedAt,
    previous:head,priorRevision:prior?.sha256 ?? null,note,links,reason};
  check(!prior || notebookChanges(prior,body).length,'Change the entry or its sources before saving a correction.');
  const record = {...body,sha256:await recordDigest(projectId,body)};
  const next = freeze({...book,records:[...book.records,record],head:record.sha256});
  checkBookSize(json(next));
  verified.set(record,projectId);
  return {
    record,
    apply(current) {
      check(current.id === projectId && original === json(current.researchNotebook)
        && sources.every(({kind,id,serialized})=>source(current,kind,id).serialized === serialized),
      'The project, notebook or selected sources changed. Review the latest version before saving.');
      current.researchNotebook = next;
    },
  };
}

export const EXPORT_FIELDS = Object.freeze({...NOTE_FIELDS,reason:'Reason for correction',
  fingerprints:'Source fingerprints'});

// Quote literal lines and escape Markdown syntax, HTML and URL punctuation. No user-provided
// headings, links, filenames, aliases, project identifiers or source payloads are interpolated.
function literal(value) {
  const visible = value.replace(/[\u200b-\u200f\u2060\ufeff]/gu,'');
  // A warning for common accidental inclusions. Only the operator can review the actual text.
  const risky = /[\w.+-]+@[\w.-]+|(?:^|\s)(?:[A-Za-z]:[\\/]|\/(?:home|Users|var|mnt|private|tmp)\/)|\b(?:MRN|medical record number|bearer|password|passwd|authorization|api[_ -]?key|access[_ -]?token|private key|client[_ -]?secret)\b|\b(?:sub|participant|patient|subject)[_ #:-]*(?:id|number|\d+)\b|\b(?:sk-|ghp_|github_pat_|AKIA)[a-z0-9_-]{8,}|[a-f0-9]{64}|\d+(?:[., \t]+\d+){6,}/iu;
  check(!risky.test(visible.normalize('NFKC')),
    'The selected text may contain an identifier, secret, path or data row. Deselect that field or append a correction.');
  return visible.split(/\n|\u2028|\u2029/u)
    .map(line=>'> '+line.trim().replace(/[&<>\\\x60_*{}[\]()|!#~$@:+%="-]|\.(?=\w)/gu,
      c=>'&#'+c.charCodeAt(0)+';')).join('\n');
}

export function notebookMarkdown(record,fields=[]) {
  check(verified.has(record),'Open a verified entry before exporting.');
  check(Array.isArray(fields) && fields.every(k=>typeof k === 'string' && Object.hasOwn(EXPORT_FIELDS,k)),
    'Unknown export field.');
  const links = record.links;
  const sections = ['# Experiment note','Cerebro OS · revision '+record.revision+
    ' · selected fields from one local entry. This excerpt does not verify data or authorship.'];
  for (const [key,label] of Object.entries(EXPORT_FIELDS)) {
    if (!fields.includes(key)) continue;
    if (key === 'fingerprints') {
      const rows = [];
      if (links.protocol) rows.push('Protocol v'+links.protocol.version+' · '+links.protocol.sha256);
      links.runs.forEach((r,i)=>rows.push('Stored run '+(i+1)+' · '+r.sha256));
      if (links.data) rows.push('Data · '+links.data.sha256);
      if (links.figure) rows.push('Figure · '+links.figure.sha256);
      if (rows.length) sections.push('## Recorded SHA-256 fingerprints',rows.map(v=>'- '+v).join('\n'));
    } else {
      const value = key === 'reason' ? record.reason : record.note[key];
      if (value) sections.push('## '+label,literal(value));
    }
  }
  return sections.join('\n\n')+'\n';
}
