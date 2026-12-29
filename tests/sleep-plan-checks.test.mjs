import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRun } from '../web/app/js/provenance.mjs';
import { createWorkspaceStore, newProject, store } from '../web/app/js/store.mjs';
import { projectForSync } from '../web/app/js/sync-project.mjs';
import { render } from '../web/app/js/views/overview.mjs';
import { preflightWorkspaceBackup } from '../web/app/js/workspace-preflight.mjs';
import { fieldsFor } from '../web/lib/protocol-fields.mjs';
import { reviewDigest } from '../web/lib/signed-review.mjs';
import { makeReview, REVIEW_VERSION } from '../web/lib/sleep-review.mjs';
import { verifySleepRun, inspectSleepQueue } from '../web/lib/sleep-plan-checks.mjs';
import { inspectStudyPlans, prepareStudyEdit, applyStudyEdit } from '../web/lib/study-plan.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function saved(cohort = 'telemetry', state = 'pending', index = 0, scope = 'full', model = 'combined', stage = 1) {
  const review = await makeReview({ cohort, scope, model, stage });
  const { recipe, sha256, result, source } = review;
  const run = await createRun('sleep-review', { recipe, sha256 }, { state, dataset:source.dataset, study:source.study,
    windows:result.epochs, accuracy:result.accuracy, macroF1:result.macroF1 }, { methodVersion:REVIEW_VERSION, resultData:review });
  run.at = new Date(1_800_000_000_000 + index).toISOString();
  return run;
}
const study = p => inspectStudyPlans(p, fieldsFor);
async function change(p, action) {
  const ticket = await prepareStudyEdit(await study(p), action);
  applyStudyEdit(p, ticket);
  return ticket.id;
}
const freeze = (p, sourceId) => change(p, { action:'freeze', sourceId, protocolId:'generated' });
const link = (p, planId, run) => change(p, { action:'link', planId, runId:run.id, attested:true });
function project(...runs) {
  const p = newProject('Generated sleep project');
  p.runs = runs;
  p.protocols.push({ id:'generated', version:1, template:'generic', title:'Sleep counts', question:'How many rated epochs?' });
  return p;
}

test('all 80 released sleep recipes reconstruct exactly and distinguish the cohort from the shared DOI', async () => {
  const p = project();
  for (const cohort of ['telemetry','cassette']) for (const scope of ['full','sleepContext'])
    for (const model of ['combined','eeg','eog','progress']) for (let stage = 0; stage < 5; stage++) {
      const run = await saved(cohort, 'pending', 0, scope, model, stage);
      assert.equal((await verifySleepRun(run,cohort)).digest,run.input.sha256);
      p.runs.push(run);
    }
  const queue = await inspectSleepQueue(p);
  assert.equal(queue.open.length,80);
  assert.equal(queue.checked + queue.unverified,0);
  assert.equal(new Set(queue.open.map(row => row.digest)).size,80);
});

test('the plan checks the actual test cohort at assignment, including both directions and unrelated sources', async () => {
  const telemetry = await saved(), cassette = await saved('cassette', 'investigate', 1, 'sleepContext');
  const p = project(cassette, telemetry);
  const a = await freeze(p,'telemetry'), b = await freeze(p,'cassette'), unrelated = await freeze(p,'chb');
  const before = structuredClone(p);
  for (const [plan, run] of [[a, cassette], [b, telemetry], [unrelated, cassette]])
    await assert.rejects(link(p, plan, run), /different cohort/);
  assert.deepEqual(p,before);
  await link(p,a,telemetry);
  await link(p,b,cassette);
  const plans = (await study(p)).plans;
  assert.deepEqual(plans.map(r => r.status),['analysis','review','review']);
  assert.equal(plans[1].entry.snapshot.source.doi, plans[2].entry.snapshot.source.doi);
  p.runs.push({ ...cassette, tool:'other' });
  assert.equal((await study(p)).plans[1].status,'blocked');
});

test('saved summaries, input, release and full result must match even when local hashes were recomputed', async () => {
  const reference = await saved();
  for (const edit of [
    r => r.result.accuracy /= 2, r => r.result.windows++, r => r.result.study = 'Hidden name',
    r => r.result.state = 'approved', r => r.input.recipe.stage = 3, r => r.input.recipe.trials = [1],
    r => r.input.sha256 = 'f'.repeat(64), r => r.methodVersion = 'retired', r => r.at = 'invalid',
    r => r.result.comment = 'private', r => delete r.fullResultSha256, r => r.fullResultSha256 = 'a'.repeat(64),
    r => r.provenanceSchema = 'earlier', r => r.fingerprintEncoding = 'legacy',
  ]) {
    const run = structuredClone(reference);
    edit(run);
    run.inputSha256 = hash(run.input);
    run.resultSha256 = hash(run.result);
    await assert.rejects(verifySleepRun(run,'telemetry'));
    assert.deepEqual(await inspectSleepQueue(project(run)),{ open:[], checked:0, unverified:1 });
  }
  for (const key of ['inputSha256','resultSha256'])
    await assert.rejects(verifySleepRun({ ...reference, [key]:'0'.repeat(64) },'telemetry'));
  const changed = structuredClone(reference);
  changed.result.windows++;
  changed.resultSha256 = hash(changed.result);
  const p = project(changed), id = await freeze(p,'telemetry');
  await assert.rejects(link(p,id,changed), /fingerprint/);
  assert.equal((await study(p)).plans[0].status,'analysis');
});

test('newest verified local decisions supersede only the same recipe and can reopen work', async () => {
  const pending = await saved(), investigate = await saved('telemetry','investigate',1);
  const checked = await saved('telemetry','checked',2), other = await saved('cassette','investigate');
  const p = project(investigate, pending, other);
  assert.deepEqual((await inspectSleepQueue(p)).open.map(row => row.state), ['investigate','investigate']);
  p.runs.unshift(checked);
  assert.deepEqual(await inspectSleepQueue(p), {
    open:[{ digest:other.input.sha256, study:'Sleep Cassette', state:'investigate' }], checked:1, unverified:0,
  });
  p.runs.unshift(await saved('telemetry','pending',3));
  assert.deepEqual((await inspectSleepQueue(p)).open.map(row => row.state), ['pending','investigate']);
  assert.equal((await inspectSleepQueue(project(checked))).checked,1); // A separate reviewer profile.
  const stale = await saved('telemetry','checked',0);
  assert.deepEqual((await inspectSleepQueue(project(stale,investigate))).open,[{ study:'Sleep Telemetry', state:'held' }]);
  // Same millisecond, newest saved record first.
  assert.equal((await inspectSleepQueue(project(stale,pending))).checked,1);
});

test('a damaged or duplicate first match cannot hide earlier work or expose arbitrary labels or routes', async () => {
  const pending = await saved(), changed = await saved('telemetry','checked',1);
  changed.result.study = 'private label';
  const p = project(changed,pending);
  const queue = await inspectSleepQueue(p);
  assert.deepEqual(queue,{ open:[{ study:'Sleep Telemetry', state:'held' }], checked:0, unverified:1 });
  assert.ok(!JSON.stringify(queue).includes('private label'));
  const checked = await saved('telemetry','checked',2);
  assert.deepEqual(await inspectSleepQueue(project(checked,pending,{ tool:'other', id:checked.id })),queue);
  assert.deepEqual(await inspectSleepQueue(project(checked,checked)),{ open:[], checked:0, unverified:2 });
  p.runs.unshift(await saved('telemetry','pending',3));
  assert.deepEqual((await inspectSleepQueue(p)).open,
    [{ digest:pending.input.sha256, study:'Sleep Telemetry', state:'pending' }]);
  const changedState = await saved();
  changedState.result.state = 'checked';
  assert.equal((await inspectSleepQueue(project(changedState,pending))).checked,0);
  const stale = inspectSleepQueue(p);
  p.runs.at(-1).result.windows++;
  await assert.rejects(stale,/project changed/);
});

test('a legacy mismatched plan stays accessible after workspace preflight, blocks checking and permits withdrawal', async () => {
  const run = await saved(), p = project(run);
  const id = await freeze(p,'telemetry');
  await link(p,id,run);
  // Construct the intact history a pre-check release could have saved against the wrong inventory item.
  const entry = p.studyPlans[0];
  const wrong = (await study(p)).sources.find(s => s.id === 'cassette');
  entry.snapshot.source = structuredClone(wrong);
  entry.snapshot.sourceSha256 = await reviewDigest(wrong);
  entry.snapshotSha256 = await reviewDigest(entry.snapshot);
  entry.history[0].body.previous = entry.snapshotSha256;
  entry.head = entry.history[0].sha256 = await reviewDigest(entry.history[0].body);
  const ws = createWorkspaceStore(), destination = createWorkspaceStore();
  ws.state.projects.push(p);
  destination.save = async () => true; // Generated in-memory storage, real restore/normalization.
  const backup = await preflightWorkspaceBackup(new Blob([ws.exportJSON()]),destination);
  assert.equal(await backup.apply(),true);
  const restored = destination.state.projects[1];
  assert.deepEqual(restored,p);
  const [plan] = (await study(restored)).plans;
  assert.equal(plan.status,'blocked');
  assert.match(plan.issues.join(' '),/cohort/);
  await assert.rejects(change(restored,{ action:'check', planId:id }),/Resolve/);
  await change(restored,{ action:'withdraw', planId:id, note:'Use the correct test cohort.' });
  assert.equal((await study(restored)).plans[0].status,'withdrawn');
  assert.deepEqual(restored.runs,p.runs);
  assert.deepEqual(restored.protocols,p.protocols);
  assert.ok(!JSON.stringify(projectForSync(restored)).includes(run.input.sha256));
});

test('Overview loads evidence only for sleep rows and ignores late results after a project switch', async t => {
  const initial = store.state;
  t.after(() => { store.state = initial; });
  store.state = createWorkspaceStore().state;
  const node = { isConnected:true, innerHTML:'', textContent:'' };
  // The study queue has its own DOM target, absent until a plan is saved.
  const plans = { isConnected:true, innerHTML:'', textContent:'' };
  const main = { querySelector(selector) {
    if (selector==='#overview-sleep') return node;
    if (selector==='#overview-study-queue' && this.innerHTML.includes('id="overview-study-queue"')) return plans;
    return null;
  } };
  await render(main);
  assert.match(main.innerHTML,/0 open · 0 checked/);
  assert.equal(node.innerHTML,'');
  assert.equal(plans.innerHTML,'');
  const pending = await saved(), damaged = await saved('telemetry','checked',1);
  damaged.inputSha256 = 7;
  store.project.runs = [damaged,pending];
  await render(main);
  assert.match(node.innerHTML,/1 open · 0 checked/);
  assert.match(node.innerHTML,/Needs verification/);
  assert.doesNotMatch(node.innerHTML,/#research-labs\/sleep-review\//);
  store.project.runs = [pending];
  await render(main);
  assert.ok(node.innerHTML.includes('#research-labs/sleep-review/' + pending.input.sha256));
  node.innerHTML = '';
  const later = render(main);
  store.state = createWorkspaceStore().state;
  await later;
  assert.equal(node.innerHTML,'');
  assert.match(node.textContent,/could not be checked/);
});

test('a saved plan and a sleep assignment render into separate Overview panels', async t=>{
  const initial=store.state;
  t.after(()=>{store.state=initial;});
  store.state=createWorkspaceStore().state;
  const run=await saved();
  const p=project(run);
  await freeze(p,'telemetry');
  store.state.projects.push(p);
  store.state.activeProjectId=p.id;
  const panels=Object.fromEntries(['#overview-study-queue','#overview-sleep'].map(id=>
    [id,{isConnected:true, innerHTML:'', textContent:''}]));
  const main={querySelector:selector=>panels[selector]??null};
  await render(main);
  for (const id of Object.keys(panels)) assert.ok(main.innerHTML.includes('id="'+id.slice(1)+'"'));
  assert.match(panels['#overview-study-queue'].innerHTML,/Study queue · 1 open/);
  assert.ok(panels['#overview-sleep'].innerHTML.includes('#research-labs/sleep-review/'+run.input.sha256));
  assert.doesNotMatch(panels['#overview-sleep'].innerHTML,/Study queue/);
  assert.ok(!panels['#overview-study-queue'].innerHTML.includes(run.input.sha256));
});
