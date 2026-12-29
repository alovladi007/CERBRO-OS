// Offline rehearsal only. Never run code from arbitrary revisions or serve a directory.
// The only evaluated source bytes are the two independently SHA-256-pinned sw.js files.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync,
  rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Script } from 'node:vm';

const REPO=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const MIB=1024*1024;
const ORIGIN='https://rollback.invalid';
const PINS=Object.freeze({
  previous:Object.freeze({
    commit:'34492ce9ebbef52a1efead0056003ceec54cc670',
    tree:'1826ce73140b598a34316b86c292d9121b25f2ae',
    worker:'3e3569767e49874826ea42a7da95d2a593bd3062c0a8f078c5c44f440d46bb9c',
    manifestSha256:'c7e48c0bf650a4c7dee0fa1e4a6c6c8ee7c1040a75b1550bb37ca169c3541f2b',
    version:'1.53.0-comparison',
  }),
  candidate:Object.freeze({
    commit:'5c246ea3e4903f3df4eb3ae901a41adb8c5b3e94',
    tree:'fbefb45ccde298d2da9400e8d053fbb4b795e3db',
    worker:'7e1b01fbbc52d6169c462c0c874d9c25fffc0d1a869e20cab36bee3db31dd6ee',
    manifestSha256:'7201a63a2d3ef18c7645b480586d09f4582380984063c46a21edef54144593d7',
    version:'1.61.0-tables',
  }),
});
const check=(ok,message)=>{ if (!ok) throw Error(message); };
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const asFile=path=>path.endsWith('/') ? path+'index.html' : path;
const safe=path=>/^[a-zA-Z0-9._/-]+$/.test(path) &&
  path.split('/').every(part=>part && part!=='.' && part!=='..' && part!=='.git');

function git(args,input,maxBuffer=MIB) {
  return execFileSync('git',['-c','protocol.allow=never','-c','pack.threads=1','-C',REPO,...args],{
    timeout:30000,maxBuffer,input,stdio:['pipe','pipe','pipe'],
    env:{PATH:process.env.PATH,GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1',
      GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'},
  });
}

export function havePins(treesOnly=false) {
  return Object.values(PINS).every(pin=>{
    try {
      return git(['cat-file','-t',treesOnly ? pin.tree : pin.commit]).toString().trim()===(treesOnly?'tree':'commit');
    } catch { return false; }
  });
}

export function parseTree(listing) {
  const entries=[], names=new Set();
  let total=0;
  for (const line of listing.split('\0')) {
    if (!line) continue;
    const m=/^100644 blob ([0-9a-f]{40}) +(\d+)\t([^\t]+)$/.exec(line);
    check(m && safe(m[3]) && !names.has(m[3].toLowerCase()),'Unexpected or unsafe static asset');
    const size=Number(m[2]);
    total+=size;
    check(entries.length<512 && size<=16*MIB && total<=32*MIB,'Static release exceeds rehearsal budget');
    names.add(m[3].toLowerCase());
    entries.push({oid:m[1],size,path:m[3]});
  }
  check(entries.length>0,'Empty static release');
  return entries;
}

export function verifyDirectory(root,expected) {
  const found=new Set(), buffer=Buffer.alloc(256*1024);
  function hashFile(path) {
    const fd=openSync(path,'r'), hash=createHash('sha256');
    try {
      let n;
      while ((n=readSync(fd,buffer,0,buffer.length,null))) hash.update(buffer.subarray(0,n));
      return hash.digest('hex');
    } finally { closeSync(fd); }
  }
  function walk(prefix) {
    for (const item of readdirSync(join(root,prefix),{withFileTypes:true})) {
      const rel=prefix+item.name;
      check(safe(rel),'Unsafe staged path');
      if (item.isDirectory()) {
        check([...expected.keys()].some(p=>p.startsWith(rel+'/')),'Unexpected staged directory');
        walk(rel+'/');
      } else {
        check(item.isFile() && expected.has(rel),'Missing, linked or unexpected staged file');
        check(hashFile(join(root,rel))===expected.get(rel),'Staged file bytes changed');
        found.add(rel);
      }
    }
  }
  walk('');
  check(found.size===expected.size,'Incomplete staged release');
}

function extract(name,root,treesOnly) {
  const pin=PINS[name];
  if (!treesOnly) {
    check(git(['rev-parse','--verify',pin.commit+'^{commit}']).toString().trim()===pin.commit &&
      git(['rev-parse','--verify',pin.commit+':web']).toString().trim()===pin.tree,'Commit or web tree differs');
  }
  const entries=parseTree(git(['ls-tree','-rlz',pin.tree]).toString('utf8'));
  const pack=git(['cat-file','--batch'],entries.map(f=>f.oid+'\n').join(''),33*MIB);
  const dir=join(root,name), files=new Map();
  mkdirSync(dir,{mode:0o700});
  let offset=0, total=0;
  for (const {oid,size,path} of entries) {
    const end=pack.indexOf(10,offset);
    check(end>=offset && pack.toString('ascii',offset,end)===oid+' blob '+size,'Unexpected Git object');
    const bytes=pack.subarray(end+1,end+1+size);
    check(bytes.length===size && pack[end+1+size]===10,'Incomplete Git batch');
    check(createHash('sha1').update('blob '+size+'\0').update(bytes).digest('hex')===oid,'Git blob changed');
    offset=end+size+2;
    total+=size;
    mkdirSync(dirname(join(dir,path)),{recursive:true,mode:0o700});
    writeFileSync(join(dir,path),bytes,{flag:'wx',mode:0o600});
    files.set(path,sha(bytes));
  }
  check(offset===pack.length && files.get('sw.js')===pin.worker,'Unexpected release or worker digest');
  check(sha(JSON.stringify([...files]))===pin.manifestSha256,'Static tree content differs from the reviewed inventory');
  verifyDirectory(dir,files);
  const text=path=>readFileSync(join(dir,path),'utf8');
  const worker=text('sw.js');
  check(worker.includes("const VERSION = CACHE_PREFIX + '"+pin.version+"';"),'Worker version differs');
  const coverage=offlineCoverage(files,text,new Map(entries.map(e=>[e.path,e.size])));
  return {name,dir,files,worker,pin,coverage,summary:{...pin,files:files.size,bytes:total,...coverage.summary}};
}

function promote(root,revision) {
  const next=join(root,'next'), active=join(root,'active');
  verifyDirectory(revision.dir,revision.files);
  symlinkSync(revision.name,next,'dir');
  renameSync(next,active);
  check(realpathSync(active)===revision.dir,'Release pointer changed unexpectedly');
  verifyDirectory(active,revision.files);
}

export function shellPaths(sw) {
  const block=sw.match(/const SHELL = (\[[\s\S]*?\]);/);
  check(block,'Worker shell is missing');
  const paths=JSON.parse(block[1].replaceAll("'",'"').replace(/,\s*\]$/,']'));
  check(Array.isArray(paths) && paths.length>0 && paths.length<=512,'Invalid shell size');
  const urls=new Set();
  for (const raw of paths) {
    check(typeof raw==='string' && raw.startsWith('/') && safe(asFile(raw.slice(1))) &&
      !raw.startsWith('/api/') && !urls.has(raw.slice(1)),'Unsafe, duplicate or API shell URL');
    urls.add(raw.slice(1));
  }
  return urls;
}

function offlineCoverage(files,text,sizes) {
  const shell=shellPaths(text('sw.js'));
  const referenced=new Set(), optional=new Set();
  for (const url of shell) check(files.has(asFile(url)),'Shell target missing from snapshot');
  const modules=[...files.keys()].filter(p=>/^(?:app\/js|lib)\/.*\.mjs$/.test(p));
  function verify(source,relative) {
    const resolved=posix.normalize(posix.join(posix.dirname(source),relative));
    check(files.has(asFile(resolved)),'Missing referenced file '+resolved);
    if (source==='lib/models/infer-worker.mjs' && resolved.startsWith('vendor/onnxruntime-web/')) {
      optional.add(resolved);
    } else {
      check(shell.has(resolved),'Dependency absent from shell '+resolved);
      referenced.add(resolved);
    }
  }
  for (const file of modules) {
    check(shell.has(file),'Uncached application module '+file);
    const source=text(file);
    for (const m of source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\bnew URL\(\s*)['"](\.\.?\/[^'"\s]+(?:\.mjs|\.json))['"]/g))
      verify(file,m[1]);
  }
  const pre='app/js/preload.mjs', source=text(pre);
  const core=JSON.parse(source.match(/const CORE = (\[[^\n]*\]);/)[1]);
  const routes=JSON.parse(source.match(/const ROUTES = (\{[\s\S]*?\});/)[1]);
  const preloads=new Set([...core,...Object.values(routes).flat()]);
  for (const file of preloads) verify(pre,file);
  for (const m of text('app/index.html').matchAll(/<(?:script|img|link)\b[^>]*?(?:src|href)="([^"]+)"/gi))
    verify('app/index.html',m[1]);
  for (const css of ['assets/css/tokens.css','app/app.css'])
    for (const m of text(css).matchAll(/url\(["']?([^"')]+)["']?\)/gi)) verify(css,m[1]);
  const manifest=JSON.parse(text('manifest.webmanifest'));
  check(manifest.scope==='./' && manifest.start_url==='./app/','Unexpected install scope');
  verify('manifest.webmanifest',manifest.start_url);
  for (const icon of manifest.icons) verify('manifest.webmanifest',icon.src);
  check(text('app/js/main.mjs').includes("navigator.serviceWorker.register(new URL('../../sw.js', import.meta.url))"),
    'Registration scope changed');
  const bytes=[...shell].reduce((n,url)=>n+sizes.get(asFile(url)),0);
  const distinct=new Set([...shell].map(asFile));
  return {shell,summary:{shellUrls:shell.size,uniqueShellFiles:distinct.size,shellBytes:bytes,
    modules:modules.length,preloadTargets:preloads.size,preloadGroups:Object.keys(routes).length,
    staticReferences:referenced.size,optionalVendorImports:[...optional].sort()}};
}

// Minimal host for the pinned workers. Cache values are response status and body digests.
// Each addAll batch commits together. There is no listener, real network, browser or persistent cache.
function harness(root,scope) {
  const base=ORIGIN+scope, prefix='cerebro-shell:'+scope+':';
  const keep=['cerebro-models-v1','cerebro-shell:/another-app/:old','unrelated-app'];
  const legacy='cerebro-0.7.1';
  const records=new Map([...keep,legacy].map(key=>[key,new Map([['sentinel','kept']])]));
  const network={online:true,interrupt:null,stale:null};
  const response=(status,digest)=>({status,ok:status===200,digest,clone:()=>response(status,digest)});
  const lookup=req=>typeof req==='string' ? req : req.url;
  const version=revision=>prefix+revision.pin.version;
  const shell=revision=>records.get(version(revision));
  function serve(req) {
    const url=lookup(req);
    check(url.startsWith(base),'Unexpected request outside rehearsal scope');
    const rel=url.slice(base.length);
    if (!network.online || network.interrupt===rel) throw Error('Injected network interruption');
    if (network.stale?.url===rel) return response(200,network.stale.digest);
    const file=asFile(rel);
    check(safe(file),'Invalid virtual request');
    try { return response(200,sha(readFileSync(join(root,'active',file)))); }
    catch (e) {
      if (e.code==='ENOENT') return response(404,null);
      throw e;
    }
  }
  function worker(revision) {
    const hooks={}, counts={waiting:0,claims:0,batches:[],put:0};
    const caches={
      open:async name=>{
        check(name===version(revision),'Unexpected cache namespace');
        if (!records.has(name)) records.set(name,new Map());
        const content=records.get(name);
        return {
          async addAll(urls) {
            counts.batches.push(urls.length);
            const batch=[];
            for (const url of urls) {
              const result=serve(url);
              check(result.ok,'Unservable shell URL');
              batch.push([url,result]);
            }
            for (const [url,result] of batch) content.set(url,result);
          },
          async match(req) { return content.get(lookup(req)); },
          async put(req,result) { counts.put++; content.set(lookup(req),result); },
        };
      },
      keys:async()=>[...records.keys()],
      delete:async name=>records.delete(name),
    };
    const self={
      location:new URL('sw.js',base),
      addEventListener(name,fn) { hooks[name]=fn; },
      async skipWaiting() { counts.waiting++; },
      clients:{async claim() { counts.claims++; }},
    };
    check(Object.values(PINS).some(p=>sha(revision.worker)===p.worker),'Refuse unpinned worker bytes');
    new Script(revision.worker,{filename:'sw.js'}).runInNewContext({
      URL,self,caches,fetch:async req=>serve(req),Response:{error:()=>response(0,null)},
    },{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
    async function event(type) {
      let pending;
      hooks[type]({waitUntil(promise) { pending=promise; }});
      check(pending,'Missing worker lifecycle promise');
      return pending;
    }
    async function request(path,{mode='cors',method='GET'}={}) {
      let pending;
      hooks.fetch({request:{url:new URL(path,base).href,method,mode},respondWith(result) { pending=result; }});
      const result=await pending;
      await Promise.resolve(); // Let the worker's detached Cache.put callback settle in this host.
      return result;
    }
    return {counts,event,request};
  }
  const differences=revision=>[...revision.coverage.shell].filter(rel=>
    shell(revision)?.get(base+rel)?.digest!==revision.files.get(asFile(rel)));
  async function offline(active,revision) {
    network.online=false;
    let hits=0;
    for (const path of revision.coverage.shell) {
      const result=await active.request(path);
      check(result.ok && result.digest===revision.files.get(asFile(path)),'Wrong offline asset bytes');
      hits++;
    }
    const navigation=await active.request('app/path-not-in-cache?probe=1',{mode:'navigate'});
    check(navigation.digest===revision.files.get('app/index.html'),'Offline app navigation fallback failed');
    check((await active.request('app/js/unknown.mjs')).status===0,'Unknown script returned content');
    check((await active.request('index.html',{mode:'navigate'})).status===0,'Landing page unexpectedly precached');
    check((await active.request('vendor/onnxruntime-web/1.30.0/ort.wasm.min.mjs')).status===0,
      'Vendor inference runtime unexpectedly in the shell');
    check(await active.request('api/sync/status')===undefined &&
      await active.request('app/',{method:'POST'})===undefined &&
      await active.request('https://external.invalid/app/')===undefined,'Bypass policy failed');
    if (scope!=='/') check(await active.request('/app/')===undefined,'Request escaped a subpath');
    network.online=true;
    return hits;
  }
  async function activate(revision,previous=null) {
    const next=worker(revision);
    await next.event('install');
    check(next.counts.waiting===1 && !next.counts.claims && !differences(revision).length &&
      shell(revision).size===revision.coverage.shell.size,'Installation was incomplete');
    if (previous) check(shell(previous),'Prior cache deleted before activation');
    await next.event('activate');
    check(next.counts.claims===1 && keep.every(key=>records.get(key)?.get('sentinel')==='kept') &&
      records.has(legacy)===(scope!=='/') && (!previous || !shell(previous)),'Activation affected another cache');
    const hits=await offline(next,revision);
    return {active:next,summary:{version:revision.pin.version,offlineHits:hits,
      batches:next.counts.batches.length,maxBatch:Math.max(...next.counts.batches)}};
  }
  async function interrupt(next,previous,active) {
    const trial=worker(next);
    network.interrupt=[...next.coverage.shell].at(-1);
    let failed=false;
    try { await trial.event('install'); }
    catch (e) { if (e.message==='Injected network interruption') failed=true; else throw e; }
    finally { network.interrupt=null; }
    check(failed && !trial.counts.waiting && !trial.counts.claims && !differences(previous).length,
      'Interrupted install lost the previous release');
    return {partialUrls:shell(next).size,priorOfflineHits:await offline(active,previous)};
  }
  async function staleBody(next,previous) {
    const trial=worker(next), path='app/js/main.mjs';
    network.stale={url:path,digest:previous.files.get(path)};
    try { await trial.event('install'); } finally { network.stale=null; }
    const mismatch=differences(next);
    check(trial.counts.waiting===1 && mismatch.length===1 && mismatch[0]===path,
      'Stale successful response no longer reproduces the expected mismatch');
    // Do not dispatch activate for the mixed cache. Retry the entire install against fresh bytes.
    return {skipWaitingRequested:true,wrongDigests:mismatch.length};
  }
  return {network,activate,interrupt,staleBody,differences};
}

async function cycle(root,scope,a,b) {
  const host=harness(root,scope);
  const old='app/js/main.mjs', added='app/js/views/paired-screening.mjs';
  promote(root,a);
  const start=await host.activate(a);
  promote(root,b);
  const updateInterrupted=await host.interrupt(b,a,start.active);
  const staleUpdate=await host.staleBody(b,a);

  // An A worker during B publication can cache B's main entry while its new route is still absent.
  const fromB=await start.active.request(old);
  host.network.online=false;
  const main=await start.active.request(old), missing=await start.active.request(added);
  const mixed=host.differences(a);
  check(fromB.digest===b.files.get(old) && main.digest===fromB.digest && mixed.length===1 && mixed[0]===old &&
    missing.status===0 && !a.files.has(added) && b.files.has(added) &&
    readFileSync(join(b.dir,old),'utf8').includes("import('./views/paired-screening.mjs')"),
    'Unexpected mixed-generation behavior');
  host.network.online=true;
  const updated=await host.activate(b,a);

  promote(root,a);
  const restoreInterrupted=await host.interrupt(a,b,updated.active);
  const staleRollback=await host.staleBody(a,b);
  const removedOnline=await updated.active.request(added);
  host.network.online=false;
  const removedOffline=await updated.active.request(added);
  check(removedOnline.status===404 && removedOffline.digest===b.files.get(added),'Removed route behavior changed');
  host.network.online=true;
  const restored=await host.activate(a,b);
  host.network.online=false;
  const gone=await restored.active.request(added);
  check(gone.status===0 && !host.differences(a).length,'Candidate leaked after rollback');
  return {scope,start:start.summary,updated:updated.summary,restored:restored.summary,
    updateInterrupted,restoreInterrupted,staleUpdate,staleRollback,
    mixedGeneration:{oldCacheChangedUrls:mixed.length,addedRouteOfflineMiss:true},
    removedRoute:{oldWorkerWhileOnline:removedOnline.status,oldWorkerWhileOffline:removedOffline.status,
      restoredWorkerOfflineMiss:true},unrelatedCachesPreserved:true};
}

function scratchDirectory() {
  const parent=realpathSync(tmpdir());
  check(process.platform!=='win32' && parent!==REPO && !parent.startsWith(REPO+'/'),'Use a POSIX temporary directory outside the repository');
  return mkdtempSync(join(parent,'cerebro-static-rollback-'));
}

// Let upgrade tests use the same pinned inventory and private staging checks as the
// historical comparison. Neither a revision nor a path to a different worker can be supplied.
export async function withPinnedCandidate(fn) {
  const root=scratchDirectory();
  try {
    const candidate=extract('candidate',root,!havePins());
    return await fn(candidate);
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
}

export async function rehearse({treesOnly=false}={}) {
  const root=scratchDirectory();
  try {
    const a=extract('previous',root,treesOnly), b=extract('candidate',root,treesOnly);
    const added=[...b.files.keys()].filter(p=>!a.files.has(p));
    const removed=[...a.files.keys()].filter(p=>!b.files.has(p));
    const modified=[...a.files.keys()].filter(p=>b.files.has(p) && a.files.get(p)!==b.files.get(p));
    const sharedPaths=modified.filter(p=>a.coverage.shell.has(p) && b.coverage.shell.has(p));
    check(a.pin.version!==b.pin.version && a.files.get('app/js/store.mjs')===b.files.get('app/js/store.mjs'),
      'Cache separation or storage source differs from the reviewed pair');
    const scenarios=[];
    for (const scope of ['/','/CERBRO-OS/web/']) scenarios.push(await cycle(root,scope,a,b));
    return {schema:'cerebro-static-rollback-v1',mode:treesOnly ? 'pinned-web-trees' : 'pinned-commits',
      scope:'isolated-static-only',node:process.version,previous:a.summary,candidate:b.summary,
      delta:{added:added.length,removed:removed.length,modified:modified.length,
        sharedShellUrlsWithChangedBytes:sharedPaths.length,storeSourceUnchanged:true},
      scenarios,staticRestore:'matched',migrationReview:'required',
      limitations:['Modeled worker lifecycle and digest-backed cache. No browser, HTTP server or live deployment.',
        'Synthetic interruption and stale-200 probes. No traffic, clock or crash-recovery claims.',
        'Persistent browser workspaces, signing keys, account data and service compatibility require separate review.']};
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const args=process.argv.slice(2);
    check(!args.length || (args.length===1 && args[0]==='--trees'),'Expected no arguments or --trees');
    const result=await rehearse({treesOnly:args.length===1});
    process.stdout.write(JSON.stringify(result,null,2)+'\n');
  } catch (error) {
    console.error('Rollback rehearsal failed. '+(error.cmd ? 'Check local Git objects.' : error.message));
    process.exitCode=1;
  }
}
