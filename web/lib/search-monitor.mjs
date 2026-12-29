// Source-specific search comparisons. No automatic network, project mutation or browser notification.
import { sha256 } from './science.mjs';

export const SEARCH_MONITOR_SCHEMA = 'cerebro-search-monitor-v1';
export const SEARCH_PAGE_SIZE = 20;
export const SEARCH_PAGE_LIMIT = 3;
export const MAX_MONITORS = 6;
export const MAX_NOTICES = 180;
const LIMIT = SEARCH_PAGE_SIZE * SEARCH_PAGE_LIMIT;
const MAX_BYTES = 2 * 1024 * 1024;
const SOURCES = ['europepmc','pubmed','ctgov'];
const STATES = ['complete','window','empty','unavailable','missing-page','unstable-total','incomplete','duplicates','invalid'];
const KINDS = ['new','entered','changed','withdrawn','absent'];
const SHA = /^[0-9a-f]{64}$/;
const safeId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(value);
const string = (v,n) => typeof v === 'string' && v.length <= n;
const count = n => Number.isSafeInteger(n) && n >= 0;
const time = value => string(value,24) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const exact = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === names.length && names.every(name => Object.hasOwn(obj,name));
const keys = (items,field) => new Set(items.map(item => item[field])).size === items.length;

export class MonitorError extends Error {}
function check(ok, message = 'The local monitoring data could not be verified. Clear it before continuing.') {
  if (!ok) throw new MonitorError(message);
}

export function searchSpec(search) {
  const message = 'Review this saved search in Evidence before monitoring it.';
  check(safeId(search?.id) && string(search.query,500) && search.query.trim() &&
    !/[\x00-\x1f\x7f]/.test(search.query) && exact(search.opts,['since','openOnly','sort']),message);
  const {since, openOnly, sort} = search.opts;
  check(typeof since === 'string' && /^(?:\d{4})?$/.test(since) && typeof openOnly === 'boolean'
    && ['date','relevance'].includes(sort),message);
  const sources = search.sources;
  check(Array.isArray(sources) && sources.length > 0 && sources.length <= SOURCES.length &&
    new Set(sources).size === sources.length && sources.every(key => SOURCES.includes(key)),message);
  return {id:search.id, query:search.query, opts:{since,openOnly,sort}, sources:SOURCES.filter(k => sources.includes(k))};
}

function selection(project,id) {
  const matches = project.searches.filter(s => s?.id === id);
  check(matches.length === 1, 'Choose an unambiguous saved search in this project.');
  return searchSpec(matches[0]);
}

export const searchSignature = search => sha256(JSON.stringify(searchSpec(search)));

// Derive source links from normalized identifiers. Neither imported URLs nor pagination tokens are retained.
export function sourceRecordURL(source, key) {
  if (!string(key,128)) return null;
  if (source === 'ctgov' && /^NCT:NCT\d{8}$/.test(key)) return 'https://clinicaltrials.gov/study/' + key.slice(4);
  if (source === 'pubmed' && /^MED:\d{1,12}$/.test(key)) return 'https://pubmed.ncbi.nlm.nih.gov/' + key.slice(4) + '/';
  if (source === 'europepmc' && /^[A-Z0-9_-]{1,15}:[A-Za-z0-9][A-Za-z0-9._-]{0,109}$/.test(key) &&
      !/^(?:undefined|null):|:(?:undefined|null)$/i.test(key)) return 'https://europepmc.org/article/' + key.replace(':','/');
  return null;
}

const statusValid = (source,status) => string(status,64) && /^(?:[A-Z][A-Z0-9_]*)?$/.test(status) &&
  (source === 'ctgov' || !status);
const rowValid = (source,r) => sourceRecordURL(source,r.key) && string(r.title,240) && string(r.year,12) &&
  statusValid(source,r.status);
const withdrawn = (status,previous) => status === 'WITHDRAWN' && !!previous && previous !== 'WITHDRAWN';
function referenceValid(source,ref) {
  return ref === null || (exact(ref,['at','records']) && time(ref.at) && Array.isArray(ref.records)
    && ref.records.length <= LIMIT && ref.records.every(r => exact(r,['key','title','year','status','hash']) &&
      rowValid(source,r) && string(r.hash,64) && SHA.test(r.hash)) && keys(ref.records,'key'));
}

export function readMonitoring(project) {
  const state = project.searchMonitoring;
  if (state === undefined) return {schema:SEARCH_MONITOR_SCHEMA,watches:[]};
  check(exact(state,['schema','watches']) && state.schema === SEARCH_MONITOR_SCHEMA &&
    Array.isArray(state.watches) && state.watches.length <= MAX_MONITORS);
  for (const w of state.watches) {
    check(exact(w,['id','signature','at','sources','notices','olderUnread']) && safeId(w.id) &&
      time(w.at) && count(w.olderUnread) && string(w.signature,64) && SHA.test(w.signature) &&
      Array.isArray(w.sources) && w.sources.length >= 1 && w.sources.length <= 3);
    for (const s of w.sources) {
      check(exact(s,['source','status','total','pages','seen','complete','window']) && SOURCES.includes(s.source) &&
        STATES.includes(s.status) && (s.total === null || count(s.total)) && count(s.seen) && s.seen <= LIMIT &&
        count(s.pages) && s.pages <= SEARCH_PAGE_LIMIT &&
        referenceValid(s.source,s.complete) && referenceValid(s.source,s.window));
    }
    check(keys(w.sources,'source') && Array.isArray(w.notices) && w.notices.length <= MAX_NOTICES);
    for (const n of w.notices) {
      check(exact(n,['source','kind','at','key','title','year','status','previousStatus','unread']) &&
        w.sources.some(s => s.source === n.source) && KINDS.includes(n.kind) && time(n.at) && rowValid(n.source,n) &&
        statusValid(n.source,n.previousStatus) && typeof n.unread === 'boolean' &&
        (n.kind !== 'withdrawn' || withdrawn(n.status,n.previousStatus)));
    }
  }
  check(keys(state.watches,'id'));
  check(new TextEncoder().encode(JSON.stringify(state)).length <= MAX_BYTES,
    'The local monitor is full. Clear another comparison or shorten the saved search.');
  return state;
}

export const unreadNotices = watch => watch ? watch.olderUnread + watch.notices.filter(n => n.unread).length : 0;

export function acknowledgeMonitoring(project,id) {
  const state = readMonitoring(project);
  return {...state, watches:state.watches.map(w => w.id === id ?
    {...w, olderUnread:0, notices:w.notices.map(n => ({...n, unread:false}))} : w)};
}

export function clearMonitoring(project,id) {
  const state = readMonitoring(project);
  return {...state, watches:state.watches.filter(w => w.id !== id)};
}

function text(value) {
  if (value == null) return '';
  check(string(value,65536) || Number.isFinite(value));
  return String(value).normalize('NFC').replace(/\s+/g,' ').trim();
}
function list(value) {
  if (!Array.isArray(value)) return text(value);
  check(value.length <= 512);
  let length = 0;
  return value.map(v => {
    const clean = text(v);
    length += clean.length;
    check(length <= 65536);
    return clean;
  }).sort();
}

async function summarize(source, record) {
  const key = record?.key;
  check(sourceRecordURL(source,key));
  const title = text(record.title), year = text(record.year), extra = record.extra ?? {};
  const status = source === 'ctgov' ? text(extra.status).toUpperCase() : '';
  const result = {key,title:title.slice(0,240),year,status};
  check(rowValid(source,result));
  const fields = [title,year,text(record.authors),text(record.journal),text(record.doi).toLowerCase(),
    text(record.pmid),text(record.pmcid),text(record.type),record.open === true];
  if (source === 'ctgov') fields.push(status,text(extra.enrollment),list(extra.conditions));
  else fields.push(list(extra.pubTypes ?? extra.pubType));
  const normalized = JSON.stringify(fields);
  check(normalized.length <= 131072);
  return {...result,hash:await sha256(normalized)};
}

function nextValid(source, next, consumed) {
  if (source === 'pubmed') return next === consumed;
  return string(next,2048) && !!next.trim() && !/[\x00-\x1f]/.test(next);
}

async function collect(spec, source, request, context) {
  let pages = 0, total = null, next;
  const records = [], seen = new Set(), cursors = new Set(['*']);
  const stop = status => ({source,status,total,pages,seen:records.length,records});
  for (let i = 0; i < SEARCH_PAGE_LIMIT; i++) {
    context.validate();
    if (i && source === 'pubmed') await context.pause(800);
    context.validate();
    const options = {...spec.opts,pageSize:SEARCH_PAGE_SIZE};
    if (i) options[{pubmed:'start',europepmc:'cursor',ctgov:'token'}[source]] = next;
    context.progress(source, i+1);
    let page;
    try { page = await request(spec.query,options); }
    catch {
      context.validate();
      return stop(i ? 'missing-page' : 'unavailable');
    }
    context.validate();
    if (!page || !count(page.total) || !Array.isArray(page.records) ||
        page.records.length > SEARCH_PAGE_SIZE || !Object.hasOwn(page,'next')) return stop('invalid');
    pages++;
    if (total !== null && total !== page.total) return stop('unstable-total');
    total = page.total;
    if (page.records.length > total-records.length) return stop('invalid');
    let rows;
    try { rows = await Promise.all(Array.from(page.records,record => summarize(source,record))); }
    catch { return stop('invalid'); }
    for (const row of rows) {
      if (seen.has(row.key)) return stop('duplicates');
      seen.add(row.key);
      records.push(row);
    }
    if (total === 0) return stop(page.next === null ? 'empty' : 'invalid');
    if (page.next === null) return stop(records.length === total ? 'complete' : 'incomplete');
    if (!nextValid(source,page.next,records.length) || cursors.has(page.next)) return stop('incomplete');
    if (!rows.length || (records.length < total && rows.length !== SEARCH_PAGE_SIZE)) return stop('incomplete');
    // Some clients send one final cursor. Never infer exhaustion from a count alone.
    next = page.next;
    cursors.add(next);
  }
  return stop(records.length === LIMIT ? 'window' : 'incomplete');
}

function compare(previous, page, at, notices) {
  const {records, ...coverage} = page;
  const {source,status} = coverage;
  const complete = previous?.complete ?? null, window = previous?.window ?? null;
  const result = {...coverage,complete,window};
  // Empty normalized responses can also represent an absent result list. Retain a nonempty reference.
  if (status === 'empty' && !complete && !window) result.window = {at,records:[]};
  if (status !== 'complete' && status !== 'window') return result;
  const current = new Map(records.map(r => [r.key,r]));
  const known = new Map([...(complete?.records ?? []),...(window?.records ?? [])].map(r => [r.key,r]));
  const emit = (kind,r,prior) => notices.push({source,kind,at,key:r.key,title:r.title,year:r.year,status:r.status,
    previousStatus:prior?.status ?? '', unread:true});
  if (complete || window) {
    for (const row of records) {
      const prior = known.get(row.key);
      if (!prior) emit(status === 'complete' && complete && !window ? 'new' : 'entered',row);
      else if (prior.hash !== row.hash) emit(withdrawn(row.status,prior.status) ?
        'withdrawn' : 'changed',row,prior);
    }
    // Only compare absence between two complete passes, including across intervening outages or caps.
    if (complete && status === 'complete') {
      for (const row of complete.records) if (!current.has(row.key)) emit('absent',known.get(row.key));
    }
  }
  if (status === 'complete') {
    result.complete = {at,records};
    result.window = null;
  } else {
    result.window = {at,records};
    // For IDs in the last complete cohort, retain the latest metadata observed in a partial window.
    if (complete) result.complete = {...complete,records:complete.records.map(r => current.get(r.key) ?? r)};
  }
  return result;
}

// The caller controls all requests, cancellation, and the one local write after comparison.
export async function refreshMonitoring(project, id, clients, {
  active = () => true, progress = () => {}, pause = ms => new Promise(resolve => setTimeout(resolve,ms)),
  now = () => new Date().toISOString(),
} = {}) {
  const spec = selection(project,id), initial = project.searchMonitoring;
  const state = readMonitoring(project), previous = state.watches.find(w => w.id === id);
  check(previous || state.watches.length < MAX_MONITORS, 'Clear a comparison before monitoring another search.');
  const signature = await searchSignature(spec);
  check(!previous || (previous.signature === signature &&
    previous.sources.map(s => s.source).join() === spec.sources.join()),
    'The saved sources, filters or query changed. Clear the old comparison first.');
  check(spec.sources.every(source => typeof clients[source] === 'function'), 'A selected source is unavailable.');
  function validate() {
    check(active() && project.searchMonitoring === initial &&
      JSON.stringify(selection(project,id)) === JSON.stringify(spec), 'Search changed or refresh cancelled. Results discarded.');
  }
  const pages = [];
  for (const source of spec.sources) {
    pages.push(await collect(spec,source,clients[source],{validate,progress,pause}));
  }
  validate();
  const at = now(), events = [];
  check(time(at), 'The local clock is unavailable.');
  const sources = pages.map(page => compare(previous?.sources.find(s => s.source === page.source),page,at,events));
  const all = [...events,...(previous?.notices ?? [])];
  const olderUnread = (previous?.olderUnread ?? 0) + all.slice(MAX_NOTICES).filter(n => n.unread).length;
  const watch = {id,signature,at,sources,notices:all.slice(0,MAX_NOTICES),olderUnread};
  const next = {...state,watches:[watch,...state.watches.filter(w => w.id !== id)]};
  readMonitoring({searchMonitoring:next});
  return {state:next,watch,added:events.length};
}
