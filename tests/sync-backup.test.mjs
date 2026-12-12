import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SyncStore} from '../server/sync-store.mjs';
const webRoot = fileURLToPath(new URL('../web', import.meta.url)), key='7'.repeat(64);
test('encrypted automatic backup, bounded retention and actual restore', async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'cerebro-backups-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const directory=path.join(root,'data'),backupDirectory=path.join(root,'backups');
  const store=new SyncStore({directory,key,webRoot,backupDirectory,backupKeep:2});
  try {
    await store.transaction(s=>s.projects.push({name:'synthetic marker'}));
    const initial=await readdir(backupDirectory);
    assert.equal(initial.length,1);
    const bytes=await readFile(path.join(backupDirectory,initial[0]));
    assert.deepEqual(bytes,await readFile(path.join(directory,'workspace.enc')));
    assert.ok(!bytes.includes(Buffer.from('synthetic marker')));
    assert.equal((await stat(path.join(backupDirectory,initial[0]))).mode & 0o777,0o600);
    await store.transaction(s=>s.projects.push({name:'second'}));
    await store.backupNow(); const latest=await store.backupNow();
    assert.equal((await readdir(backupDirectory)).length,2);
    assert.equal(store.health().writes,2); assert.ok(store.health().backup.lastSuccess);
    const restoredDir=path.join(root,'restored');
    const restored=new SyncStore({directory:restoredDir,key,webRoot}); await restored.close();
    await writeFile(path.join(restoredDir,'workspace.enc'),await readFile(latest),{mode:0o600});
    const check=new SyncStore({directory:restoredDir,key,webRoot});
    try { assert.deepEqual(await check.read(s=>s.projects),[{name:'synthetic marker'},{name:'second'}]); }
    finally { await check.close(); }
    assert.throws(()=>new SyncStore({directory:restoredDir,key:'8'.repeat(64),webRoot}),/Cannot decrypt/);
  } finally {await store.close();}
});
test('backup failure does not roll back a durable project mutation',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'cerebro-backup-fail-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const backupDirectory=path.join(root,'backups');
  const store=new SyncStore({directory:path.join(root,'data'),key,webRoot,backupDirectory});
  try {
    await rm(backupDirectory,{recursive:true});
    await store.transaction(s=>s.projects.push({name:'safe'}));
    assert.equal(await store.read(s=>s.projects.length),1);
    assert.equal(store.health().backup.failures,1);
  } finally {await store.close();}
});
