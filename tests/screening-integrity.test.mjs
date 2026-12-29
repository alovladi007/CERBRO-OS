import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject } from '../web/app/js/store.mjs';
import { createScreeningSession, decisionCsv, prismaCounts } from '../web/app/js/views/screening.mjs';
import { parseCSV } from '../web/lib/csv.mjs';

const paper = key => ({ key, title:'Generated paper ' + key, url:'https://example.org/' + key });
const prior = { decision:'include', reason:null, at:'2026-01-01T00:00:00.000Z' };
const full = { decision:'exclude', reason:'Full text unavailable', at:'2026-01-02T00:00:00.000Z',
  stage:'full-text', prior };
function fixture(read = async () => '') {
  const p = newProject();
  p.papers = [paper('a'), paper('b')];
  const work = { project:p, writes:0, active:true, update(change) { change(this.project); this.writes++; } };
  const session = createScreeningSession(work, () => work.active, read);
  return { p, work, session, a:p.papers[0], b:p.papers[1] };
}

test('manual decisions undo in order, including repeat edits of one paper', () => {
  const { session, p, work, a, b } = fixture();
  const card = session.bind(a);
  assert.equal(card.decide('exclude',''),false);
  assert.equal(card.decide('unsupported'),false);
  assert.equal(card.decide('exclude','Duplicate'),true);
  const first = structuredClone(p.screening.a);
  assert.equal(card.decide('include'),false);
  assert.equal(session.bind(b).decide('maybe'),true);
  assert.equal(session.bind(a).decide('include'),true);
  assert.equal(session.undo(),true);
  assert.deepEqual(p.screening.a, first);
  assert.equal(session.undo(),true);
  assert.ok(!Object.hasOwn(p.screening,'b'));
  assert.equal(session.undo(),true);
  assert.deepEqual(p.screening,{});
  assert.equal(session.undo(),false);
  assert.equal(work.writes,6);
});

test('a different project or same-ID restore cannot receive a decision or undo even with matching keys', () => {
  for (const replacement of ['project','restore','ledger','citation','removed','duplicate','left']) {
    const { session, work, p, a, b } = fixture();
    p.screening.a = { ...prior };
    const card = session.bind(b);
    assert.equal(session.bind(a).decide('maybe'),true);
    if (replacement === 'project' || replacement === 'restore') {
      work.project = structuredClone(p);
      if (replacement === 'project') work.project.id = 'second';
    } else if (replacement === 'ledger') p.screening = structuredClone(p.screening);
    else if (replacement === 'citation') p.papers = structuredClone(p.papers);
    else if (replacement === 'removed') p.papers.length = 0;
    else if (replacement === 'duplicate') p.papers.push(paper('a'),paper('b'));
    else work.active = false;
    const original = structuredClone(p), selected = structuredClone(work.project);
    assert.equal(card.decide('include'),false,replacement);
    assert.equal(session.undo(),false,replacement);
    assert.equal(work.writes,1);
    assert.deepEqual(p, original);
    assert.deepEqual(work.project, selected);
  }
});

test('stale edits, unavailable or changed record identities cannot replace a newer choice', () => {
  for (const change of [
    ({p}) => { p.screening.a = { ...p.screening.a }; },
    ({p}) => { p.screening.a.decision = 'include'; },
    ({p}) => { p.screening.a = structuredClone(full); },
    ({p}) => { p.pairedReview = [{key:'a',stage:'abstract'}]; },
    ({a}) => { a.title = 'Revised'; },
    ({a}) => { a.key = 'c'; },
  ]) {
    const item = fixture(), {p,work,session,a} = item;
    assert.ok(session.bind(a).decide('maybe'));
    const stale = session.bind(a);
    change(item);
    const before = structuredClone(p);
    assert.equal(session.undo(),false);
    assert.equal(stale.decide('exclude','Other'),false);
    assert.equal(work.writes,1);
    assert.deepEqual(p,before);
  }
});

test('applied stages and their prior decisions stay intact, including after manual actions elsewhere', () => {
  const { session, p, work, a, b } = fixture();
  for (const result of [{...prior,stage:'abstract'},full,{...full,stage:undefined},{...full,stage:'future'}]) {
    p.screening.a = structuredClone(result);
    const card = session.bind(a);
    assert.ok(card.locked);
    for (const value of ['include','maybe','exclude']) assert.equal(card.decide(value,'Other'),false);
    assert.deepEqual(p.screening.a,result);
  }
  assert.equal(work.writes,0);
  p.screening.a = structuredClone(full);
  p.pairedReview = [{key:'a',stage:'full-text',first:'exclude',second:'exclude'}];
  const before = structuredClone(p);
  assert.ok(session.bind(b).decide('exclude','Other'));
  assert.ok(session.undo());
  assert.deepEqual(p,before);
});

test('a late result or failure cannot change the next abstract or stored project', async () => {
  for (const reason of ['left','next','changed','restore','offline-next']) {
    const deferred = {};
    deferred.promise = new Promise((resolve,reject) => Object.assign(deferred, {resolve,reject}));
    const { session, work, a, p } = fixture(() => deferred.promise);
    const target = { isConnected:true, textContent:'loading' };
    const pending = session.bind(a).showAbstract(target);
    if (reason === 'left') work.active = false;
    else if (reason === 'changed') a.title = 'New title';
    else if (reason === 'restore') work.project = structuredClone(p);
    else target.isConnected = false;
    target.textContent = 'Next abstract';
    const original = structuredClone(p);
    if (reason === 'offline-next') deferred.reject(Error('Generated offline'));
    else deferred.resolve('Obsolete abstract');
    await pending;
    assert.equal(target.textContent,'Next abstract');
    assert.deepEqual(p,original);
    assert.equal(work.writes,0);
  }
});

test('the visible abstract is cached only in this screen and failures leave the source readable', async () => {
  let reads = 0;
  const {session,p,a,b} = fixture(async rec => {
    reads++;
    if (rec.key === 'b') throw Error('Generated');
    return 'Current <em>text</em>';
  });
  const original = structuredClone(p);
  for (let i=0;i<2;i++) {
    const target = {isConnected:true};
    await session.bind(a).showAbstract(target);
    assert.equal(target.textContent,'Current <em>text</em>');
  }
  assert.equal(reads,1);
  const offline = {isConnected:true};
  await session.bind(b).showAbstract(offline);
  assert.match(offline.textContent,/unavailable offline/);
  assert.deepEqual(p,original);
});

test('exports retain both stages and keep the latest decision total separate from stage counts', () => {
  const {p} = fixture();
  p.papers.push(paper('c'),paper('d'),paper('e'));
  p.screening = { a:full, b:{...prior,stage:'abstract'}, c:{decision:'maybe'}, d:{...full,prior:null} };
  const result = prismaCounts(p);
  assert.deepEqual(result.stages,{titleAbstract:{include:2,exclude:0,maybe:1},
    fullText:{include:0,exclude:2,maybe:0}, missingPrior:1,unresolved:0});
  assert.deepEqual([result.included,result.excluded,result.maybe,result.unscreened],[1,2,1,1]);
  const {headers,rows} = parseCSV(decisionCsv(p));
  assert.deepEqual(headers.slice(0,9),['key','title','year','doi','pmid','decision','reason','decidedAt','url']);
  assert.deepEqual(rows[0].slice(9),['full-text','include','',prior.at]);
  assert.deepEqual(rows.map(row=>row[9]),['full-text','abstract','manual','full-text','']);
});

test('a surviving paired reason blocks manual overwrites without inventing a stage', () => {
  const {p,work,session,a} = fixture();
  p.screening.a = {...prior};
  p.pairedReview = [{key:'a',firstReason:null,secondReason:null}];
  const card = session.bind(a);
  assert.equal(card.stage,'unresolved');
  assert.equal(card.decide('exclude','Other'),false);
  assert.equal(work.writes,0);
  const counts = prismaCounts(p);
  assert.equal(counts.stages.unresolved,1);
  assert.deepEqual([counts.stages.titleAbstract.include,counts.stages.fullText.include],[0,0]);
  assert.equal(parseCSV(decisionCsv(p)).rows[0][9],'unresolved');
});
