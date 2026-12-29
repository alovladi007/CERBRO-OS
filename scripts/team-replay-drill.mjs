// Local operator rehearsal. Always provision a disposable PostgreSQL instance.
// Never read DATABASE_URL or accept a project, query, Python program or URL from the command line.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startPostgres, unavailable } from '../tests/postgres-fixture.mjs';
import { PostgresStore } from '../server/sync-postgres.mjs';
import { manageReplay } from '../server/replay-queue.mjs';
import { workerConfig, pollOne, runMethod } from './replay-worker.mjs';
import { costReport } from './replay-costs.mjs';

const label = 'cerebro-team-replay-drill-v1';
const age = start => Math.round(performance.now()-start);
const at = date => date.toISOString();
const credentials = () => randomBytes(32).toString('hex');
const member = username => ({ id:randomUUID(), username });
const rowQuery = 'SELECT id, pin, spec, project_hash, state, result, attempts, failure, verdict, reviewer, lease, deadline FROM cerebro_replays';

// The disposable Unix URL has an empty authority host and a socket in its query.
// pg accepts that spelling. WHATWG URL rejects it before a user can be set.
export function fixtureWorkerUrl(url, password) {
  const login = /^postgresql:\/\/cerebro(?::[0-9a-f]{64})?@/;
  if (!login.test(url) || !/^[0-9a-f]{64}$/.test(password)) throw Error('Invalid disposable login.');
  return url.replace(login, 'postgresql://drill_worker:' + password + '@');
}

// Use a separate database login, including on the loopback transport.
// Reviewers, project data and the queue method definition are outside its grants.
async function connectWorker(store, url, password, provision=false) {
  const target = fixtureWorkerUrl(url, password);
  if(provision) {
    await store.pool.query("CREATE ROLE drill_worker LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '"+password+"'");
    await store.pool.query('GRANT USAGE ON SCHEMA public TO drill_worker');
    await store.pool.query('GRANT SELECT(id,method,pin,attempts,created,updated,state,deadline,lease), '+
      'UPDATE(state,attempts,updated,deadline,lease,result,failure) ON cerebro_replays TO drill_worker');
  }
  const pg = (await import('pg')).default;
  const worker = new pg.Client({connectionString:target,connectionTimeoutMillis:15000});
  await worker.connect();
  try {
    const {rows:[row]} = await worker.query('SELECT current_user AS login, session_user AS session');
    assert.equal(row.login,'drill_worker');
    assert.equal(row.session,row.login);
    for(const sql of ['SELECT * FROM cerebro_users LIMIT 0','SELECT * FROM cerebro_projects LIMIT 0',
      'SELECT requester FROM cerebro_replays LIMIT 0','SELECT verdict FROM cerebro_replays LIMIT 0','UPDATE cerebro_replays SET verdict=NULL WHERE false',
      'UPDATE cerebro_replays SET spec=spec WHERE false','DELETE FROM cerebro_replays WHERE false'])
      await assert.rejects(worker.query(sql), {code:'42501'});
    return worker;
  } catch(error) { await worker.end(); throw error; }
}

function receipt(job) {
  const {id,revision,projectHash,method,state,attempts,result,failure,review}=job;
  return {schema:'cerebro-team-replay-v1',id,revision,projectHash,method,state,attempts,result,failure,
    created:at(job.created),updated:at(job.updated),review:review && {
      verdict:review.verdict,at:at(review.at),reviewerDeleted:review.reviewerDeleted
    }};
}

// The report omits all job, project, user and database identifiers.
function aggregate(job, accounting) {
  const submissionsSha256=createHash('sha256').update(JSON.stringify([job.id])).digest('hex');
  const costs=costReport({schema:'cerebro-pilot-window-v1',
    start:at(new Date(+job.created-1)),end:at(new Date(+job.updated+1)),submitted:1,submissionsSha256,
    receipts:[receipt(job)],setups:null,resumes:null,access:null,cost:null}, accounting);
  assert.equal(costs.jobs.reconciled,true);
  assert.equal(costs.evidence.capturedClaims,job.attempts);
  assert.equal(costs.evidence.capturedFinishes,job.attempts);
  assert.equal(costs.observedAttempts.cpuMicros.missing,0);
  return {firstWaitMillis:costs.queue.firstWaitMillis.measuredSum,
    attemptCpuMicros:costs.observedAttempts.cpuMicros.measuredSum,
    peakAttemptKiB:costs.observedAttempts.peakKiB.maximum,
    interruptedCpuMicros:costs.byDisposition.requeued.cpuMicros.measuredSum,
    settledCost:null};
}

export async function drill(kind, interrupt=false, env=process.env, delay=250) {
  assert.ok(delay===250 || (interrupt && delay===10000 && ['eeg-integrity','eeg-archive'].includes(kind)));
  assert.ok(typeof kind==='string' && kind && !kind.includes(',') && typeof interrupt==='boolean');
  assert.equal(unavailable,false);
  const started=performance.now();
  const accounting=mkdtempSync(join(tmpdir(),'cerebro-replay-meter-'));
  let pg, store, worker;
  try {
    const config=workerConfig({ ...env,REPLAY_ACCOUNTING_DIR:accounting,REPLAY_METHODS:kind });
    const [method]=config.methods;
    pg=startPostgres();
    const url=await pg.database();
    store=await PostgresStore.connect({databaseUrl:url,key:credentials()});
    const owner=member('owner'), editor=member('editor'), viewer=member('viewer'), stranger=member('unassigned');
    const users=[owner,editor,viewer,stranger];
    const team={id:randomUUID(),name:'Local replay',invites:[],
      members:users.slice(0,3).map(u=>({userId:u.id,role:u.username}))};
    const projects=[{id:'check',teamId:team.id,revision:1,project:{name:'Generated local recovery rehearsal'}}];
    await store.importState({version:1,users,teams:[team],sessions:[],audit:[],projects});
    const secret=credentials();
    worker=await connectWorker(store,url,secret,true);
    const log=[];
    const request=(action,data,user)=>store.run('SERIALIZABLE',client=>
      manageReplay(client,{action,data,user,team,projects,methods:config.methods,record:name=>log.push(name)}));
    const data={projectId:'check',revision:1,method:kind};
    await assert.rejects(request('request',data,viewer),{status:403});
    await assert.rejects(request('request',data,stranger),{status:404});
    const setupMillis=age(started), began=performance.now();
    const {id}=await request('request',data,owner);
    assert.equal((await request('request',data,owner)).id,id);
    const read=async()=>{
      const {jobs}=await request('list',{},viewer);
      assert.equal(jobs.length,1);
      assert.equal(jobs[0].id,id);
      return jobs[0];
    };
    let recoveryMillis=null,stopped;
    if (interrupt) {
      const controller=new AbortController();
      const first=await pollOne(worker,config,{signal:controller.signal,runnerFn:async(...args)=>{
        const timer=setTimeout(()=>controller.abort(),delay);
        try { return await runMethod(...args); } finally { clearTimeout(timer); }
      }});
      assert.equal(first.outcome,'interrupted');
      assert.equal(first.accounting,'recorded');
      stopped=performance.now();
      assert.equal((await read()).state,'queued');
      await worker.end();
      worker=null;
      worker=await connectWorker(store,url,secret);
      recoveryMillis=age(stopped);
    }
    const final=await pollOne(worker,config);
    const job=await read();
    const elapsed=age(began);
    assert.equal(final.accounting,'recorded');
    assert.equal(job.attempts,interrupt?2:1);
    assert.equal(job.state==='verified' ? job.result.fingerprint : job.failure,
      job.state==='verified' ? method.expected : final.outcome);
    assert.equal(await pollOne(worker,config),null);
    await worker.end();
    worker=null;
    if(job.state==='verified') {
      const decision={id,verdict:'investigate'};
      await assert.rejects(request('review',decision,owner),{status:403});
      await assert.rejects(request('review',decision,viewer),{status:403});
      await request('review',decision,editor);
      await assert.rejects(request('review',decision,editor),{status:409});
      assert.deepEqual(log,['replay.queued','replay.investigate']);
    }
    const reviewed=await read();
    const usage=aggregate(reviewed,accounting);
    const before=await pg.query(url,rowQuery);
    assert.equal(before.length,1);
    assert.equal(before[0].lease,null);
    assert.equal(before[0].deadline,null);
    assert.equal(before[0].reviewer,job.state==='verified'?editor.id:null);
    const restore=performance.now();
    const copy=await pg.database();
    pg.dumpRestore(url,copy);
    assert.deepEqual(await pg.query(copy,rowQuery),before);
    const restoreMillis=age(restore);
    return {schema:label,method:kind,methodPin:method.pin,state:job.state,failure:job.failure,
      attempts:job.attempts,interruptionRequested:interrupt,interruptAfterMillis:interrupt?delay:null,setupMillis,
      submitToResultMillis:elapsed,workerReconnectMillis:recoveryMillis,restoreMillis,
      workerLoginChecks:'passed',generatedTeam:true,humanReview:false,decision:reviewed.review?.verdict??null,
      restoredReceiptMatches:true,measurement:job.result ? {
        wallMillis:job.result.wallMillis,cpuMillis:job.result.cpuMillis,peakKiB:job.result.peakKiB
      }:null,usage};
  } finally {
    try { await worker?.end(); } finally {
      try { await store?.close(); } finally {
        try { pg?.stop(); } finally { rmSync(accounting,{recursive:true,force:true}); }
      }
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const [kind,flag,...extra]=process.argv.slice(2);
    assert.ok(!extra.length && (flag===undefined||flag==='--interrupt'||flag==='--interrupt-after-10s'));
    const result=await drill(kind,flag!==undefined,process.env,flag==='--interrupt-after-10s'?10000:250);
    console.log(JSON.stringify(result,null,2));
    if(result.state!=='verified')process.exitCode=2;
  } catch {
    console.error('Local replay rehearsal stopped. Check the method, private input, runtime, worker permissions and disposable PostgreSQL setup.');
    process.exitCode=2;
  }
}
