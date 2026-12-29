// A narrow, non-merging CSL-JSON adapter. Existing native workspace and search records stay intact.
import {decode as decodeStrictJSON} from './team-metrics.mjs';

export const MAX_CSL_BYTES=2*1024*1024;
export const MAX_CSL_RECORDS=1000;
export const CSL_TYPES=Object.freeze(['article-journal','article','book','chapter','paper-conference',
  'report','thesis','dataset','webpage']);
const source='CSL-JSON';
const fields=['container-title','container-title-short','title-short','publisher','publisher-place',
  'volume','issue','page','edition','ISBN','ISSN','genre','language'];
const accepted=['type','title','author','editor','issued','DOI','PMID','PMCID','URL',...fields];
const names=['given','family','suffix','non-dropping-particle','dropping-particle','literal'];
const ids=['doi','pmid','pmcid'];
const pending=new WeakMap();
const encoder=new TextEncoder();
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const check=(ok,reason)=>{if(!ok) throw Error(reason);};
const optional=x=>x==null || x==='';
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  x=>x.toString(16).padStart(2,'0')).join('');
const digestText=text=>hash(encoder.encode(text));

function text(value,max=400) {
  if (Number.isSafeInteger(value) && value>=0) value=String(value);
  check(typeof value==='string' && value.length<=max && value.trim() &&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value) &&
    !/<[a-z!?/]|\\|^\s*[=+@-]/i.test(value),'Unsafe, empty or oversized text');
  return value.trim().normalize('NFC');
}

function omit(row,allow,stats) {
  const keys=Object.keys(row);
  check(!keys.some(k=>['__proto__','prototype','constructor'].includes(k)),'Unsafe field name');
  stats.omitted+=keys.filter(k=>!allow.includes(k)).length;
}

function creators(value,stats) {
  check(Array.isArray(value) && value.length<=100,'Unsupported creator list');
  return value.map(item=>{
    check(object(item),'Creator must have structured names or a literal');
    omit(item,names,stats);
    const person={};
    for (const key of names) if (!optional(item[key])) person[key]=text(item[key],key==='literal'?4000:400);
    check(person.literal ? Object.keys(person).length===1 : person.family,
      'Use a family name or a single literal creator');
    return person;
  });
}

function issued(value,stats) {
  check(object(value),'Unsupported date format');
  omit(value,['date-parts','literal','circa'],stats);
  if (value.literal!=null) {
    check(!value['date-parts'] && value.circa==null,'Conflicting date fields');
    return {literal:text(value.literal,100)};
  }
  const parts=value['date-parts'];
  check(Array.isArray(parts) && [1,2].includes(parts.length),'Use one date or one date range');
  const dates=parts.map(date=>{
    check(Array.isArray(date) && date.length>=1 && date.length<=3 &&
      date.every(v=>Number.isInteger(v) || (typeof v==='string' && /^\d{1,4}$/.test(v))),
      'Invalid date parts');
    const [y,m=1,d=1]=date.map(Number), utc=new Date(Date.UTC(y,m-1,d));
    check(y>=1000 && y<=9999 && utc.getUTCFullYear()===y && utc.getUTCMonth()===m-1 &&
      utc.getUTCDate()===d,'Invalid calendar date');
    return date.map(Number);
  });
  if (dates.length===2) {
    const key=d=>d[0]*10000+(d[1]||0)*100+(d[2]||0);
    check(key(dates[0])<=key(dates[1]),'Reversed date range');
  }
  check(value.circa==null || typeof value.circa==='boolean','Unsupported circa value');
  return {'date-parts':dates,...(value.circa!=null?{circa:value.circa}:{})};
}

function doi(value) {
  const s=text(value,240).replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i,'').toLowerCase();
  check(/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/.test(s) && s.length<=180 &&
    !s.split('/').some(part=>part==='.' || part==='..'),'Unsupported DOI');
  return s;
}

function pmid(value) {
  const s=text(value,10);
  check(/^[1-9]\d{0,9}$/.test(s),'Invalid PMID');
  return s;
}

function pmcid(value) {
  const s=text(value,14).toUpperCase();
  check(/^PMC[1-9]\d{0,9}$/.test(s),'Invalid PMCID');
  return s;
}

function link(value) {
  const s=text(value,1600);
  check(/^https:\/\/[^/]/i.test(s) && !/[\s\\{}]|%(?:00|0a|0d)/i.test(s),'Only public HTTPS links are supported');
  let u;
  try {u=new URL(s);} catch {throw Error('Invalid HTTPS link');}
  check(!u.username && !u.password && !u.port && !u.hostname.endsWith('.local') &&
    !u.hostname.endsWith('.internal') && /\.[a-z][\w-]+$/i.test(u.hostname),
  'Use a public HTTPS host without credentials');
  return u;
}

function links(item,out,stats) {
  if (!optional(item.DOI)) out.DOI=doi(item.DOI);
  if (!optional(item.PMID)) out.PMID=pmid(item.PMID);
  if (!optional(item.PMCID)) out.PMCID=pmcid(item.PMCID);
  if (!optional(item.URL)) {
    const url=link(item.URL);
    const path=url.pathname.slice(1);
    if (['doi.org','dx.doi.org'].includes(url.hostname)) {
      const resolved=doi(path);
      check(!out.DOI || resolved===out.DOI,'DOI disagrees with URL');
      out.DOI=resolved;
    }
    if (url.hostname==='pubmed.ncbi.nlm.nih.gov' && /^\d+\/?$/.test(path)) {
      const resolved=pmid(path.replace(/\/$/,''));
      check(!out.PMID || out.PMID===resolved,'PMID disagrees with URL');
      out.PMID=resolved;
    }
    if (url.hostname==='pmc.ncbi.nlm.nih.gov' && /^articles\/PMC\d+\/?$/i.test(path)) {
      const resolved=pmcid(path.split('/')[1]);
      check(!out.PMCID || out.PMCID===resolved,'PMCID disagrees with URL');
      out.PMCID=resolved;
    }
    // Never store query parameters or URL fragments, including access signatures.
    if (url.search || url.hash) stats.omitted++;
    else out.URL=url.href;
  }
  out.URL ||= out.DOI ? 'https://doi.org/'+out.DOI :
    out.PMID ? 'https://pubmed.ncbi.nlm.nih.gov/'+out.PMID+'/' :
    out.PMCID ? 'https://pmc.ncbi.nlm.nih.gov/articles/'+out.PMCID+'/' : '';
  check(out.URL,'Needs a DOI, PMID, PMCID or public HTTPS URL without a query or fragment');
}

function sanitize(item) {
  check(object(item) && CSL_TYPES.includes(item.type) && typeof item.title==='string','Unsupported citation');
  const stats={omitted:0}, c={type:item.type,title:text(item.title,800)};
  omit(item,[...accepted,'id'],stats);
  for (const key of fields) if (!optional(item[key])) c[key]=text(item[key],500);
  for (const key of ['author','editor']) if (item[key]!=null) c[key]=creators(item[key],stats);
  if (item.issued!=null) c.issued=issued(item.issued,stats);
  check(authorText(c.author).length<=16000,'Oversized author list');
  links(item,c,stats);
  return {c,omitted:stats.omitted};
}

const authorText=people=>(people||[]).map(p=>p.literal ||
  [p.given,p['dropping-particle'],p['non-dropping-particle'],p.family,p.suffix].filter(Boolean).join(' ')).join(', ');

function paper(c) {
  const type=c.type==='article-journal'?'article':c.type==='article' && c.genre==='Preprint'?'preprint':c.type;
  const {title,DOI,PMID,PMCID,URL,'container-title':journal,...profile}=c;
  return {title,type,authors:authorText(c.author),year:String(c.issued?.['date-parts']?.[0]?.[0]||''),
    journal:journal||'',doi:DOI||null,pmid:PMID||null,pmcid:PMCID||null,url:URL,
    source,sources:[source],open:false,citedBy:null,extra:{csl:profile}};
}

function fromPaper(p) {
  check(object(p),'Invalid saved publication');
  if (p.source===source) {
    check(object(p.extra?.csl),'Missing structured citation');
    const {c,omitted}=sanitize({...p.extra.csl,title:p.title,'container-title':p.journal,
      DOI:p.doi,PMID:p.pmid,PMCID:p.pmcid,URL:p.url});
    const normalized=paper(c);
    check(['type','year','authors'].every(k=>normalized[k]===p[k]),'Structured citation has changed');
    return {c,omitted};
  }
  const row={type:p.type==='preprint'?'article':'article-journal',
    title:p.title,'container-title':p.journal,DOI:p.doi,PMID:p.pmid,PMCID:p.pmcid,URL:p.url};
  if (p.type==='preprint') row.genre='Preprint';
  if (p.authors) row.author=[{literal:p.authors}];
  if (p.year) row.issued={'date-parts':[[p.year]]};
  return sanitize(row);
}

// A non-merging match is important for imported files. Existing search deduplication coalesces
// records and can assign metadata to the wrong saved decision when two strong IDs conflict.
function identity(p) {
  const values={};
  for (const [k,fn] of [['doi',doi],['pmid',pmid],['pmcid',pmcid]]) {
    try {if (!optional(p[k])) values[k]=fn(p[k]);} catch { /* Legacy metadata can be incomplete. */ }
  }
  try {
    const u=link(p.url);
    if (!u.search && !u.hash) values.url=u.href;
    if (u.hostname==='doi.org' || u.hostname==='dx.doi.org') values.doi ||= doi(u.pathname.slice(1));
    if (u.hostname==='pmc.ncbi.nlm.nih.gov' && /^\/articles\/PMC\d+\/?$/i.test(u.pathname))
      values.pmcid ||= pmcid(u.pathname.split('/')[2]);
    if (u.hostname==='pubmed.ncbi.nlm.nih.gov') values.pmid ||= pmid(u.pathname.slice(1).replace(/\/$/,''));
  } catch { /* Never replace malformed saved values. */ }
  const title=String(p.title||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  if (title.length>20 && p.type!=='trial') values.title=title;
  return values;
}

function classify(candidates,existing) {
  // Connected components catch a record that bridges a DOI in one entry and a PMID in another.
  const parent=[], index=new Map();
  function root(i) {
    while (parent[i]!==i) {parent[i]=parent[parent[i]]; i=parent[i];}
    return i;
  }
  const all=[...existing.map(p=>({paper:p})),...candidates];
  for (const [i,row] of all.entries()) {
    parent.push(i);
    row.identity=identity(row.paper);
    const tags={...row.identity,key:row.paper.key};
    for (const [kind,value] of Object.entries(tags)) {
      if (!value) continue;
      const token=kind+':'+value;
      if (index.has(token)) parent[root(i)]=root(index.get(token));
      else index.set(token,i);
    }
  }
  const groups=new Map();
  all.forEach((row,i)=>{
    const k=root(i);
    if (!groups.has(k)) groups.set(k,[]);
    groups.get(k).push(row);
  });
  for (const group of groups.values()) {
    const saved=group.filter(x=>!x.preview);
    const incoming=group.filter(x=>x.preview);
    const conflict=saved.length>1 || ids.some(k=>new Set(group.map(x=>x.identity[k]).filter(Boolean)).size>1);
    for (const [i,row] of incoming.entries()) {
      if (conflict) Object.assign(row.preview,{status:'conflict',reason:'Inconsistent identifiers or multiple saved matches'});
      else if (saved.length || i) Object.assign(row.preview,{status:'duplicate',reason:saved.length?'Already saved':'Repeated in file'});
    }
  }
}

function baseline(project) {
  check(project && typeof project.id==='string' && Array.isArray(project.papers) && project.papers.length<=10000,
    'Choose a project with at most 10,000 papers.');
  return JSON.stringify([project.id,project.papers.map(p=>[p.key,p.doi,p.pmid,p.pmcid,p.url,p.title,p.type])]);
}

function parse(bytes) {
  let items;
  try {items=decodeStrictJSON(bytes);}
  catch {throw Error('Invalid or overly complex UTF-8 JSON. Use unique keys and at most 32 fields per object.');}
  check(Array.isArray(items) && items.length && items.length<=MAX_CSL_RECORDS,
    'Choose a CSL-JSON array containing 1 to 1,000 citations.');
  return items;
}

export async function previewReferences(input,project) {
  check(input instanceof Uint8Array && input.byteLength && input.byteLength<=MAX_CSL_BYTES,
    'Choose a nonempty CSL-JSON file up to 2 MiB.');
  const bytes=new Uint8Array(input), items=parse(bytes), before=baseline(project);
  const candidates=[], rows=[];
  for (const [i,item] of items.entries()) {
    const preview={index:i+1,status:'ready',title:'',reason:'New citation',omitted:0};
    rows.push(preview);
    if (!object(item) || typeof item.type!=='string') {
      Object.assign(preview,{status:'invalid',reason:'Missing citation type'});
    } else if (!CSL_TYPES.includes(item.type)) {
      Object.assign(preview,{status:'unsupported',reason:'Unsupported publication type'});
    } else {
      try {
        const {c,omitted}=sanitize(item), p=paper(c);
        Object.assign(preview,{title:p.title,authors:p.authors,year:p.year,link:p.url,omitted});
        candidates.push({paper:p,preview});
      } catch (error) {
        Object.assign(preview,{status:'invalid',reason:error.message});
      }
    }
  }
  const fileSha256=await hash(bytes);
  await Promise.all(candidates.map(async ({paper:p})=>{
    p.key='CSL:'+await digestText(p.doi?'doi:'+p.doi:p.pmid?'pmid:'+p.pmid:p.pmcid?'pmcid:'+p.pmcid:'url:'+p.url);
  }));
  check(before===baseline(project),'The project changed during preview. Read the file again.');
  classify(candidates,project.papers);
  const counts={total:rows.length,ready:0,duplicate:0,conflict:0,unsupported:0,invalid:0,omittedFields:0};
  for (const row of rows) {
    counts[row.status]++;
    counts.omittedFields+=row.omitted;
    Object.freeze(row);
  }
  const preview=Object.freeze({fileSha256,counts:Object.freeze(counts),rows:Object.freeze(rows)});
  pending.set(preview,{project,before,candidates});
  return preview;
}

/** Call inside store.update. Validation precedes any write. Each preview is usable once. */
export function importReferences(project,preview,chosen) {
  const plan=pending.get(preview);
  check(plan && plan.project===project && plan.before===baseline(project),
    'The project or library changed. Preview the file again.');
  check(Array.isArray(chosen) && chosen.length && chosen.length<=preview.counts.ready &&
    new Set(chosen).size===chosen.length,'Choose distinct new citations.');
  const selected=new Set(chosen);
  const additions=plan.candidates.filter(x=>x.preview.status==='ready' && selected.has(x.preview.index));
  check(additions.length===chosen.length && project.papers.length+additions.length<=10000,
    'Choose only available rows and keep the library within 10,000 papers.');
  const history=project.referenceImports??[];
  check(Array.isArray(history),'Check existing local import receipts.');
  const at=new Date().toISOString();
  const receipt={schema:'cerebro-reference-import-v1',at,source,fileSha256:preview.fileSha256,
    ...preview.counts,imported:additions.length};
  const papers=additions.map(({paper:p})=>{
    check(!Object.hasOwn(project.screening||{},p.key) && !(project.pairedReview||[]).some(r=>r.key===p.key),
      'An older decision uses this citation key. Review the project history first.');
    return {...p,savedAt:at};
  });
  pending.delete(preview);
  project.papers=project.papers.concat(papers);
  project.referenceImports=[receipt,...history];
  return receipt;
}

/** Standard CSL arrays with fresh, file-local IDs. Never copy arbitrary workspace metadata. */
export function exportReferences(papers) {
  check(Array.isArray(papers) && papers.length<=10000,'Use a library with at most 10,000 papers.');
  const files=[], counts={total:papers.length,exported:0,unsupported:0,invalid:0,literalBylines:0,omittedFields:0};
  let lines=[], size=2, tokens=1;
  function finish() {
    if (lines.length) files.push({json:'['+lines.join(',')+']',records:lines.length});
    lines=[]; size=2; tokens=1;
  }
  for (const p of papers) {
    if (p?.source!==source && !['article','preprint'].includes(p?.type)) {counts.unsupported++;continue;}
    try {
      const {c,omitted}=fromPaper(p);
      const record=JSON.stringify({id:'ref-'+(counts.exported+1),...c});
      const n=encoder.encode(record).byteLength;
      check(n+2<=MAX_CSL_BYTES,'Oversized citation');
      // Bound structural items under the same strict decoder used for import.
      const cost=1+(record.match(/[,[{]/g)||[]).length;
      check(cost<99998,'Overly complex citation');
      if (lines.length>=MAX_CSL_RECORDS || size+n+1>MAX_CSL_BYTES || tokens+cost>=100000) finish();
      size+=n+1; tokens+=cost;
      lines.push(record);
      counts.exported++;
      counts.omittedFields+=omitted;
      if (p.source!==source && p.authors) counts.literalBylines++;
    } catch {counts.invalid++;}
  }
  finish();
  return {files,counts};
}
