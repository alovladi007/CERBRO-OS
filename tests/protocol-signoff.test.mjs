import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject } from '../web/app/js/store.mjs';
import { inspectHistory, planRevision } from '../web/lib/protocol-history.mjs';
import { createReviewKey, reviewKeyId, issueProtocolRequest, inspectProtocolRequest, decideProtocol,
  checkProtocolDecision, reviewDigest, PROTOCOL_DECISIONS } from '../web/lib/signed-review.mjs';
import { readSignoff, selectProtocol, requestCurrent, locateDecision, SIGNOFF_LIMIT } from '../web/lib/protocol-signoff.mjs';

const writer=await createReviewKey(), reader=await createReviewKey(), third=await createReviewKey();
const author=await reviewKeyId(writer), reviewer=await reviewKeyId(reader), pins={author,reviewer};
const id='private-protocol-id';
const answer={author,verdict:'revise',reason:'Describe the end of the review period.'};
async function save(p,question='How many recordings?') {
  const edit=await planRevision(await inspectHistory(p,id),{fields:{
    title:'Registered endpoints',template:'review',question,selection:'Two readers',outcomes:'A count'},
    reason:'Private discussion',linkedRuns:['private-run'],evidence:[{title:'Unshared record',url:'https://example.org'}]});
  edit.apply(p);
}
async function example() {
  const p=newProject('Private name');
  await save(p);
  const selected=await selectProtocol(p,id);
  const request=await requestCurrent(writer,p,selected,reviewer);
  return {p,selected,request};
}

test('the author signs only current protocol text for a particular reviewer',async()=>{
  const {p,selected,request}=await example();
  const view=await inspectProtocolRequest(request);
  assert.deepEqual(view.protocol,selected.protocol);
  assert.equal(view.protocolSha256,selected.protocolSha256);
  assert.equal(view.author,author);
  assert.equal(view.reviewer,reviewer);
  const bytes=JSON.stringify(request);
  for(const ignored of [p.id,id,'Private name','Private discussion','Unshared record','private-run','example.org'])
    assert(!bytes.includes(ignored));
  assert.equal(writer.privateKey.extractable,false);
  assert.equal(reader.privateKey.extractable,false);
  assert.deepEqual(readSignoff(new TextEncoder().encode(bytes)),request);
  assert.throws(()=>readSignoff(new Uint8Array(SIGNOFF_LIMIT+1)),/at most/);
  assert.throws(()=>readSignoff(new Uint8Array([255])),/UTF-8/);
  assert.throws(()=>readSignoff(new TextEncoder().encode('truncated')),/UTF-8/);
  await assert.rejects(requestCurrent(writer,p,selected,author),/different profile/);
  await assert.rejects(requestCurrent(writer,p,selected,'someone'),/fingerprint/);
  await assert.rejects(requestCurrent(writer,structuredClone(p),selected,reviewer),/changed/);
  selected.protocol.sections[0].value='Modified in the preview';
  await assert.rejects(requestCurrent(writer,p,selected,reviewer),/changed/);
});

test('decisions require the named reviewer, correct author and a reason, then both trusted keys',async()=>{
  const {p,request}=await example();
  await assert.rejects(decideProtocol(writer,request,answer),/different reviewer/);
  await assert.rejects(decideProtocol(third,request,answer),/different reviewer/);
  await assert.rejects(decideProtocol(reader,request,{...answer,author:reviewer}),/author key/);
  for (const patch of [{reason:''},{reason:'\0'},{reason:'r'.repeat(2001)},{verdict:'approve'},{verdict:'__proto__'}])
    await assert.rejects(decideProtocol(reader,request,{...answer,...patch}));
  for(const verdict of Object.keys(PROTOCOL_DECISIONS)) {
    const receipt=await decideProtocol(reader,request,{...answer,verdict});
    const checked=await checkProtocolDecision(receipt,pins);
    assert.equal(checked.verdict,verdict);
    assert.equal(checked.reason,answer.reason);
    assert.equal(checked.requestSha256,await reviewDigest(request));
    assert.equal(await locateDecision(p,id,checked),'current');
    assert.equal(await locateDecision(p,null,checked),'unselected');
    await assert.rejects(checkProtocolDecision(receipt,{author,reviewer:await reviewKeyId(third)}),/both/);
    await assert.rejects(checkProtocolDecision(receipt,{reviewer,author:reviewer}),/different profile/);
  }
});

test('a fresh request for identical text is distinct and later versions never inherit an endorsement',async()=>{
  const {p,request,selected}=await example();
  const receipt=await decideProtocol(reader,request,{...answer,verdict:'endorse'});
  const checked=await checkProtocolDecision(receipt,pins);
  const another=await requestCurrent(writer,p,selected,reviewer);
  assert.notEqual(another.body.nonce,request.body.nonce);
  await assert.rejects(checkProtocolDecision({...receipt,request:another},pins),/different signed request/);
  await save(p,'How many hours?');
  await assert.rejects(requestCurrent(writer,p,selected,reviewer),/changed/);
  assert.equal(await locateDecision(p,id,checked),'older');
  const edit=await planRevision(await inspectHistory(p,id),{restoredFrom:1,reason:'Use earlier text'});
  edit.apply(p);
  assert.equal(await locateDecision(p,id,checked),'older');
  const other=newProject(); await save(other,'Different question?');
  assert.equal(await locateDecision(other,id,checked),'different');
  checked.protocol.title='Other';
  await assert.rejects(locateDecision(p,id,checked),/changed/);
});

test('content corruption, wrong template, unsigned extras and missing research questions are rejected',async()=>{
  const {request,selected}=await example();
  const receipt=await decideProtocol(reader,request,answer);
  for(const mutate of [
    r=>r.request.body.protocol.title='Other', r=>r.request.body.reviewer=author,
    r=>r.decision.body.reason='Different', r=>r.decision.body.verdict='endorse',
    r=>r.decision.signature='invalid', r=>r.request.signature='invalid',
    r=>r.notes='unsigned', r=>r.decision.details='unsigned',r=>r.decision=r.request,
  ]) {
    const copy=structuredClone(receipt); mutate(copy);
    await assert.rejects(checkProtocolDecision(copy,pins));
  }
  for(const change of [p=>p.template='generic',p=>p.template='constructor',p=>p.sections.reverse(),
    p=>p.sections[0].label='Different field',p=>p.sections[0].value=' ',p=>p.linkedRuns=[]]) {
    const p=structuredClone(selected.protocol); change(p);
    await assert.rejects(issueProtocolRequest(writer,p,reviewer));
  }
});
