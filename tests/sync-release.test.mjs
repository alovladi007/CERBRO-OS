import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, stat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SyncStore } from '../server/sync-store.mjs';
import { restoreSnapshot } from '../server/sync-restore.mjs';
import { syncPreflight } from '../scripts/sync-preflight.mjs';
import { checkAlertLog } from '../scripts/sync-alert-check.mjs';
import { createSyncMonitor } from '../server/sync-monitor.mjs';
const webRoot = fileURLToPath(new URL('../web',import.meta.url)), key = 'b'.repeat(64);

test('offline restore authenticates source, clears sessions, retains projects, and cannot overwrite', async t => {
  const root = await mkdtemp(path.join(tmpdir(),'cerebro-restore-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const directory = path.join(root,'live'), backupDirectory = path.join(root,'backup');
  const db = new SyncStore({ directory,key,webRoot,backupDirectory });
  try {
    await db.transaction(s => {
      s.users.push({id:'test-user'});
      s.projects.push({userId:'test-user',project:{name:'Synthetic brain study'},revision:2});
      s.sessions.push({userId:'test-user',hash:'synthetic-session-hash'});
    });
    const snapshot = await db.backupNow(), destination = path.join(root,'recovered');
    const before = await readFile(snapshot), liveBefore = await readFile(path.join(directory,'workspace.enc'));
    const options = {snapshot,destination,key,webRoot,protectedDirectories:[directory,backupDirectory]};
    await assert.rejects(restoreSnapshot({...options,key:'c'.repeat(64)}),/authenticate/);
    const tampered = path.join(root,'bad.enc'), bytes = Buffer.from(before); bytes[30] ^= 1;
    await writeFile(tampered,bytes);
    await assert.rejects(restoreSnapshot({...options,snapshot:tampered}),/authenticate/);
    assert.ok(!(await readdir(root)).includes('recovered'));
    await assert.rejects(restoreSnapshot({...options,destination:path.join(directory,'child')}),/overlaps/);
    assert.deepEqual(await restoreSnapshot(options),{users:1,projects:1,revokedSessions:1,revokedInvites:0});
    assert.equal((await stat(destination)).mode & 0o777,0o700);
    const check = new SyncStore({directory:destination,key,webRoot});
    try {
      assert.deepEqual(await check.read(s=>s.sessions),[]);
      assert.equal(await check.read(s=>Object.hasOwn(s,'teams')),false);
      assert.deepEqual(await check.read(s=>s.projects),await db.read(s=>s.projects));
      assert.deepEqual(await check.read(s=>s.users),await db.read(s=>s.users));
    } finally { await check.close(); }
    await assert.rejects(restoreSnapshot(options),{code:'EEXIST'});
    assert.deepEqual(await readFile(snapshot),before);
    assert.deepEqual(await readFile(path.join(directory,'workspace.enc')),liveBefore);
  } finally { await db.close(); }
});

test('production preflight fails closed without real config and rejects a same-device backup',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'cerebro-preflight-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const data=path.join(root,'data'),backup=path.join(root,'backup');
  await mkdir(data,{mode:0o700}); await mkdir(backup,{mode:0o700});
  const missing=await syncPreflight({}); assert.equal(missing.ok,false);
  const result=await syncPreflight({TRUST_PROXY:'1',TRUSTED_PROXY_CIDRS:'192.0.2.5/32',WORKERS:'1',SYNC_ENABLED:'1',SYNC_ORIGIN:'https://example.net',SYNC_DATA_DIR:data,SYNC_BACKUP_DIR:backup,SYNC_KEY:key});
  assert.deepEqual(result.gates.filter(g=>!g.ok).map(g=>g.name),['private-separate-volume']);
  assert.ok(!JSON.stringify(result).includes(key));
  const bad=await syncPreflight({TRUST_PROXY:'1',TRUSTED_PROXY_CIDRS:'0.0.0.0/0'});
  assert.equal(bad.gates[0].ok,false);
});

test('operator alerts detect failure, freshness, latency and explicit recovery',()=>{
  let now=1900000000000; const log=[];
  const monitor=createSyncMonitor({logger:e=>log.push(e),now:()=>now});
  const health={writes:1,failedWrites:0,rejectedWrites:0,lastWriteMs:30,hasData:true,backup:{enabled:true,lastSuccess:new Date(now).toISOString(),intervalMs:60000,failures:0}};
  monitor(health); assert.deepEqual(log,[]);
  health.failedWrites++; health.backup.failures++; now+=200000;
  monitor(health);
  assert.deepEqual(log.filter(l=>l.state==='firing').map(l=>l.code).sort(),['backup-failed','backup-overdue','storage-write-failed']);
  log.length=0; monitor(health); assert.equal(log.filter(l=>l.state==='firing').length,3);
  log.length=0; health.writes++; health.backup.lastSuccess=new Date(now).toISOString();
  monitor(health); assert.equal(log.filter(l=>l.state==='cleared').length,3);
  log.length=0; health.rejectedWrites++; monitor(health); assert.equal(log.length,0);
  health.writes++; health.lastWriteMs=1500; monitor(health); health.writes++; monitor(health);
  assert.ok(log.some(l=>l.code==='storage-write-slow'&& l.state==='firing'));
});

test('collector check reports missing heartbeat, critical alert and recovery without exposing log content',async()=>{
  const now=1900000000000, time=new Date(now).toISOString();
  assert.equal((await checkAlertLog([],now)).status,'critical');
  const lines=[JSON.stringify({time,msg:'sync-health',private:'SECRET'}),JSON.stringify({time,msg:'sync-alert',code:'backup-failed',state:'firing'})];
  const result=await checkAlertLog(lines,now);
  assert.equal(result.status,'critical'); assert.ok(!JSON.stringify(result).includes('SECRET'));
  lines.push(JSON.stringify({time,msg:'sync-alert',code:'backup-failed',state:'cleared'}));
  assert.equal((await checkAlertLog(lines,now)).status,'healthy');
  assert.equal((await checkAlertLog(lines,now+181000)).alerts[0].code,'sync-heartbeat-missing');
});

test('corrupt live ciphertext cannot rotate away a valid encrypted backup',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'cerebro-retention-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const directory=path.join(root,'live'),backupDirectory=path.join(root,'backup');
  const db=new SyncStore({directory,key,webRoot,backupDirectory,backupKeep:1});
  try {
    await db.transaction(s=>s.projects.push({name:'synthetic'}));
    const files=await readdir(backupDirectory),file=path.join(directory,'workspace.enc');
    const bytes=await readFile(file);bytes[30]^=1;await writeFile(file,bytes);
    await assert.rejects(db.backupNow(),/authenticate/);
    assert.deepEqual(await readdir(backupDirectory),files);
    assert.equal(db.health().backup.failures,1);
    assert.ok((await readFile(path.join(backupDirectory,files[0])))[30]!==bytes[30]);
  } finally {await db.close();}
});
