// Offline two-reader evidence review. No network, persistent storage or text rendering here.
import { pairedScreen } from './research-tools.mjs';
import { fieldsFor, TEMPLATES } from './protocol-fields.mjs';

const format = 'cerebro-signed-review-v1';
export const REVIEW_LIMIT = 12 * 1024 * 1024;
export const EXCLUSIONS = ['Wrong population','Wrong intervention / exposure','Wrong comparator','Wrong outcome',
  'Wrong study design','Not primary research','Duplicate','Full text unavailable','Other'];
const issuer = {name:'ECDSA',namedCurve:'P-256'};
const algorithm = {name:'ECDSA',hash:'SHA-256'};
const check = (v,msg='Malformed review file.') => { if (!v) throw Error(msg); };
const exact = (obj,keys) => check(obj && typeof obj==='object' && !Array.isArray(obj)
  && Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));
const text = (v,n,optional=false) => check(typeof v==='string' && (optional || v.trim()) &&
  v.length<=n && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v),'Check the required text fields and length limits.');
const sequence = (a,n) => check(Array.isArray(a) && a.length>0 && a.length<=n,'Unsupported number of review items.');
const timestamp = v => check(typeof v==='string' && v.length===24 && Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===v);
const hex = data => [...new Uint8Array(data)].map(x=>x.toString(16).padStart(2,'0')).join('');
const isHex = (v,n) => typeof v==='string' && v.length===n && /^[0-9a-f]+$/.test(v);
function bytes(v,n) {
  check(isHex(v,n),'Missing signature, digest or public key.');
  return new Uint8Array(v.match(/../g).map(t=>parseInt(t,16)));
}
function encode(value,depth=0) {
  check(depth<18,'Review file is too deeply nested.');
  if (Array.isArray(value)) return '['+value.map(x=>encode(x,depth+1)).join(',')+']';
  if (value && typeof value==='object') return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+encode(value[k],depth+1)).join(',')+'}';
  check(value===null || ['string','boolean'].includes(typeof value) || (typeof value==='number' && Number.isFinite(value)));
  return JSON.stringify(value);
}
const utf8 = value => new TextEncoder().encode(encode(value));
export const reviewDigest = async value => hex(await crypto.subtle.digest('SHA-256',utf8(value)));
export const createReviewKey = () => crypto.subtle.generateKey(issuer,false,['sign','verify']);
const publicHex = async keys => hex(await crypto.subtle.exportKey('raw',keys.publicKey));
export const reviewKeyId = async keys => reviewDigest(await publicHex(keys));

async function sign(keys,body) {
  const key=await publicHex(keys);
  const data=utf8({format,key,body});
  check(data.length<REVIEW_LIMIT-400,'Choose a smaller review batch.');
  const signature=hex(await crypto.subtle.sign(algorithm,keys.privateKey,data));
  return {format,key,body,signature};
}

async function verify(signed,type) {
  exact(signed,['format','key','body','signature']);
  check(signed.format===format && signed.body?.type===type,'This file belongs to a different step of the review.');
  const {key,body,signature}=signed;
  check(typeof key==='string' && key.startsWith('04'));
  const data=utf8({format,key,body});
  check(data.length<=REVIEW_LIMIT,'Review file exceeds the limit.');
  const pub=await crypto.subtle.importKey('raw',bytes(key,130),issuer,false,['verify']);
  check(await crypto.subtle.verify(algorithm,pub,bytes(signature,128),data),'The review signature does not match this content.');
  return body;
}

function protocolShape(p) {
  exact(p,['title','version','template','sections']);
  text(p.title,500);
  check(Number.isSafeInteger(p.version) && p.version>=1,'Save a numbered study protocol first.');
  text(p.template,60);
  sequence(p.sections,50);
  let hasQuestion=false;
  const seen=new Set();
  for (const section of p.sections) {
    exact(section,['id','label','value']);
    text(section.id,60); text(section.label,150); text(section.value,20000,true);
    check(!seen.has(section.id)); seen.add(section.id);
    if (section.id==='question' && section.value.trim()) hasQuestion=true;
  }
  check(hasQuestion,'Save a research question before signing a protocol.');
}

function batchShape(batch) {
  exact(batch,['id','issued','stage','protocol','citations']);
  check(isHex(batch.id,32) && ['abstract','full-text'].includes(batch.stage));
  timestamp(batch.issued);
  protocolShape(batch.protocol);
  sequence(batch.citations,500);
  const seen=new Set();
  for (const c of batch.citations) {
    exact(c,['ref','title','journal','year','doi','abstract']);
    check(isHex(c.ref,64) && !seen.has(c.ref),'Duplicate or invalid citation reference.');
    seen.add(c.ref);
    text(c.title,2000); text(c.journal,600,true); text(c.year,20,true);
    text(c.doi,300,true); text(c.abstract,20000,true);
  }
  check(utf8(batch).length<=4*1024*1024,'Select fewer citations or omit abstracts. A review batch may contain up to 4 MiB.');
}

// Only explicit bibliographic fields travel. Never copy a paper object, full
// text, existing decisions, notes, identifiers from the store or linked runs.
export async function citationOf(paper, abstracts=false) {
  check(typeof paper.key==='string' && paper.key.length>0 && !['constructor','prototype','__proto__'].includes(paper.key));
  const field = name => String(paper[name] ?? '');
  return {ref:await reviewDigest(paper.key),title:field('title'),journal:field('journal'),year:field('year'),
    doi:field('doi'),abstract:abstracts ? field('abstract') : ''};
}

export async function issueAssignments(keys,protocol,citations,stage='abstract') {
  const batch=structuredClone({protocol,citations,stage,id:hex(crypto.getRandomValues(new Uint8Array(16))),issued:new Date().toISOString()});
  batchShape(batch);
  return Promise.all(['A','B'].map(slot=>sign(keys,{type:'assignment',slot,batch})));
}

export async function readAssignment(input) {
  const signed=structuredClone(input);
  const body=await verify(signed,'assignment');
  exact(body,['type','slot','batch']);
  check(['A','B'].includes(body.slot));
  batchShape(body.batch);
  return {slot:body.slot,batch:body.batch,coordinator:await reviewDigest(signed.key),
    protocolHash:await reviewDigest(body.batch.protocol),fingerprint:await reviewDigest(signed)};
}

function voteShape(v,ref,stage) {
  exact(v,['ref','decision','reason']);
  check(v.ref===ref,'The citation sequence has changed.');
  check(['include','exclude'].includes(v.decision),'Complete every decision before submitting.');
  if (v.decision==='include') check(v.reason===null,'Included records cannot have an exclusion reason.');
  else check(EXCLUSIONS.includes(v.reason) && (stage==='full-text'||v.reason!=='Full text unavailable'),
    'Supply a suitable reason for every exclusion.');
}

function checkVotes(votes,batch) {
  check(Array.isArray(votes) && votes.length===batch.citations.length,'Return a decision for each assigned citation.');
  for (const [i,vote] of votes.entries()) voteShape(vote,batch.citations[i].ref,batch.stage);
}

export async function returnBallot(keys,assignment,votes) {
  const copy=structuredClone({assignment,votes});
  const {batch,fingerprint}=await readAssignment(copy.assignment);
  check(await publicHex(keys)!==copy.assignment.key,'Use a different browser profile from the coordinator.');
  checkVotes(copy.votes,batch);
  const ballot=await sign(keys,{type:'ballot',assignment:fingerprint,votes:copy.votes,returned:new Date().toISOString()});
  return {assignment:copy.assignment,ballot};
}

async function readReturn(packet) {
  exact(packet,['assignment','ballot']);
  const source=await readAssignment(packet.assignment);
  const body=await verify(packet.ballot,'ballot');
  exact(body,['type','assignment','votes','returned']); timestamp(body.returned);
  check(packet.assignment.key!==packet.ballot.key,'A coordinator cannot submit a reviewer ballot.');
  check(body.assignment===source.fingerprint,'The ballot belongs to another assignment.');
  checkVotes(body.votes,source.batch);
  return {...source, reviewer:await reviewDigest(packet.ballot.key),votes:body.votes};
}

export async function compareBallots(packets) {
  const results=structuredClone(packets);
  check(Array.isArray(results) && results.length===2,'Choose both signed returns.');
  const readers=await Promise.all(results.map(readReturn));
  readers.sort((a,b)=>a.slot.localeCompare(b.slot));
  const [a,b]=readers;
  check(a.slot==='A' && b.slot==='B','The two returns must cover distinct assignment slots.');
  check(a.reviewer!==b.reviewer,'The two returns use the same reviewer key.');
  check(a.coordinator===b.coordinator && await reviewDigest(a.batch)===await reviewDigest(b.batch),
    'Protocol, stage, batch or coordinator differs.');
  const items=a.votes.map((vote,i)=>{
    const other=b.votes[i];
    return {ref:vote.ref,first:vote.decision,second:other.decision,firstReason:vote.reason,secondReason:other.reason,
      needsResolution:vote.decision!==other.decision || vote.reason!==other.reason};
  });
  return {batch:a.batch,coordinator:a.coordinator,reviewers:[a.reviewer,b.reviewer],protocolHash:a.protocolHash,
    agreement:pairedScreen(items),items,conflicts:items.filter(x=>x.needsResolution).length};
}

function reconcile(comparison,resolutions) {
  check(Array.isArray(resolutions) && resolutions.length===comparison.conflicts,'Resolve every disagreement, including differences in exclusion reasons.');
  let idx=0;
  return comparison.items.map(item=>{
    const v={ref:item.ref,decision:item.first,reason:item.firstReason};
    if (!item.needsResolution) return {...v,rationale:''};
    const answer=resolutions[idx++];
    exact(answer,['vote','rationale']);
    voteShape(answer.vote,item.ref,comparison.batch.stage);
    text(answer.rationale,1000);
    return {...answer.vote,rationale:answer.rationale};
  });
}

export async function closeReview(keys,packets,resolutions) {
  const copy=structuredClone({packets,resolutions});
  const comparison=await compareBallots(copy.packets);
  check(await reviewKeyId(keys)===comparison.coordinator,'Use the original coordinator profile to sign the final decisions.');
  reconcile(comparison,copy.resolutions);
  return sign(keys,{type:'adjudication',...copy,closed:new Date().toISOString()});
}

export async function verifyReview(input) {
  const final=structuredClone(input);
  const body=await verify(final,'adjudication');
  exact(body,['type','packets','resolutions','closed']); timestamp(body.closed);
  const comparison=await compareBallots(body.packets);
  check(await reviewDigest(final.key)===comparison.coordinator,'Unexpected adjudicator key.');
  const decisions=reconcile(comparison,body.resolutions);
  return {...comparison,decisions,closed:body.closed,digest:await reviewDigest(final)};
}

// The calculation-review domain is disjoint from citation assignments and ballots.
// A receipt binds a known bundle and the ordered list of its public run digests.
const assessmentType='public-calculation-assessment-v1';
export const ASSESSMENTS=Object.freeze({
  checked:'Checked · no concern recorded', source:'Source or attribution needs review',
  methods:'Method or comparator needs review', uncertainty:'Uncertainty or interpretation needs review',
  exclusions:'Missing data or exclusions need review', disclosure:'Disclosure needs review',
  defer:'Unable to assess'
});

function assessmentShape(body) {
  exact(body,['type','bundle','protocol','at','runs']);
  check(body.type===assessmentType && isHex(body.bundle,64) && isHex(body.protocol,64));
  timestamp(body.at);
  sequence(body.runs,8);
  const found=new Set();
  for (const run of body.runs) {
    exact(run,['digest','assessment']);
    check(isHex(run.digest,64) && !found.has(run.digest) && typeof run.assessment==='string' &&
      Object.hasOwn(ASSESSMENTS,run.assessment),'Each distinct calculation needs a review decision.');
    found.add(run.digest);
  }
  return body;
}

export async function signCalculationAssessment(keys,bundle,protocol,runs) {
  const body=assessmentShape({type:assessmentType,bundle,protocol,at:new Date().toISOString(),
    runs:structuredClone(runs)});
  return sign(keys,body);
}

export async function checkCalculationAssessment(packet) {
  const snapshot=structuredClone(packet);
  assessmentShape(snapshot.body);
  const body=await verify(snapshot,assessmentType);
  return {body,reviewer:await reviewDigest(snapshot.key)};
}

// Protocol-only review is a different purpose from voting on publications
// or checking calculations. Both signatures cover an explicit purpose.
const requestType='protocol-request-v1', decisionType='protocol-decision-v1';
export const PROTOCOL_DECISIONS=Object.freeze({
  endorse:'Endorse this version', revise:'Request revisions', decline:'Decline endorsement',
});
function signingProtocol(protocol) {
  protocolShape(protocol);
  check(Object.hasOwn(TEMPLATES,protocol.template),'Unknown protocol template.');
  const fields=fieldsFor(protocol).slice(1);
  check(fields.length===protocol.sections.length && fields.every(([id,label],i)=>
    id===protocol.sections[i].id && label===protocol.sections[i].label),
  'The sections do not match the selected template.');
}
function pins(author,reviewer) {
  check(isHex(author,64) && isHex(reviewer,64),'Use two independently confirmed 64-character key fingerprints.');
  check(author!==reviewer,'The author and reviewer must use different profile keys.');
}

export async function issueProtocolRequest(keys,protocol,reviewer) {
  const snapshot=structuredClone(protocol);
  signingProtocol(snapshot);
  pins(await reviewKeyId(keys),reviewer);
  return sign(keys,{type:requestType,nonce:crypto.randomUUID(),at:new Date().toISOString(),reviewer,protocol:snapshot});
}

async function readSignedRequest(request) {
  const body=await verify(request,requestType);
  exact(body,['type','nonce','at','reviewer','protocol']);
  timestamp(body.at);
  check(typeof body.nonce==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.nonce));
  signingProtocol(body.protocol);
  const author=await reviewDigest(request.key);
  pins(author,body.reviewer);
  return {author,reviewer:body.reviewer,at:body.at,protocol:body.protocol,
    protocolSha256:await reviewDigest(body.protocol),requestSha256:await reviewDigest(request)};
}

export async function inspectProtocolRequest(input) {
  return readSignedRequest(structuredClone(input));
}

function judgment(body) {
  exact(body,['type','requestSha256','verdict','reason','at']);
  timestamp(body.at);
  check(body.type===decisionType && isHex(body.requestSha256,64));
  check(typeof body.verdict==='string' && Object.hasOwn(PROTOCOL_DECISIONS,body.verdict),'Choose a review decision.');
  text(body.reason,2000);
}

export async function decideProtocol(keys,input,{author,verdict,reason}) {
  const request=structuredClone(input);
  const read=await readSignedRequest(request);
  check(read.author===author,'The author key differs from the trusted fingerprint.');
  check(read.reviewer===await reviewKeyId(keys),'The request names a different reviewer key.');
  const body={type:decisionType,requestSha256:read.requestSha256,verdict,reason,at:new Date().toISOString()};
  judgment(body);
  return {request,decision:await sign(keys,body)};
}

export async function checkProtocolDecision(input,{author,reviewer}) {
  pins(author,reviewer);
  const snapshot=structuredClone(input);
  exact(snapshot,['request','decision']);
  const read=await readSignedRequest(snapshot.request);
  check(read.author===author && read.reviewer===reviewer,'The request does not match both independently confirmed keys.');
  const result=await verify(snapshot.decision,decisionType);
  judgment(result);
  check(await reviewDigest(snapshot.decision.key)===reviewer,'The response was signed by a different reviewer key.');
  check(result.requestSha256===read.requestSha256,'This decision belongs to a different signed request.');
  return {...read,verdict:result.verdict,reason:result.reason,decidedAt:result.at};
}
