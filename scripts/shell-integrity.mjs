// Run after gen-host-configs.mjs has regenerated web/app/js/preload.mjs.
// Keep the table inside sw.js so worker updates never need a separate manifest fetch.
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEB=fileURLToPath(new URL('../web/',import.meta.url));
const BEGIN='// BEGIN GENERATED SHELL DIGESTS · scripts/shell-integrity.mjs';
const END='// END GENERATED SHELL DIGESTS';
const CORE=[
  '/app/', '/app/index.html', '/app/app.css', '/assets/css/tokens.css', '/assets/favicon.svg',
  '/manifest.webmanifest', '/assets/js/theme-init.js', '/models/registry.json',
  '/assets/fonts/inter-var.woff2', '/assets/fonts/source-serif-4-var.woff2',
  '/assets/fonts/source-serif-4-var-italic.woff2', '/assets/fonts/ibm-plex-mono-400.woff2',
  '/assets/fonts/ibm-plex-mono-500.woff2',
];
const digest=data=>createHash('sha256').update(data).digest('hex');
class ShellError extends Error {}
function check(ok,message) { if (!ok) throw new ShellError(message); }

// Emit only short, validated local URLs. Neither manifest keys nor raw asset
// contents, digests, filesystem errors or parser excerpts belong in build logs.
function publicPaths(paths) {
  const shown=paths.filter(url=>url.length<=160 && /^\/[a-zA-Z0-9_./-]+$/.test(url)).slice(0,5);
  const omitted=paths.length-shown.length;
  return [...shown,...(omitted ? [omitted+' more omitted'] : [])].join(', ');
}

function location(root,path) {
  const names=path.slice(1).split('/');
  let file=root;
  for (const name of names) {
    check(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(name),'Unsafe shell path');
    file=join(file,name);
    check(!lstatSync(file).isSymbolicLink(),'Symlink in shell source');
  }
  return file;
}

export function shellInventory(worker,root=WEB) {
  check(lstatSync(root).isDirectory(),'Expected a real web directory');
  const declaration=worker.match(/const SHELL = (\[[\s\S]*?\]);/);
  check(declaration && worker.indexOf('const SHELL = ')===worker.lastIndexOf('const SHELL = '),
    'Expected one literal SHELL array in sw.js');
  let urls;
  try { urls=JSON.parse(declaration[1].replaceAll("'",'"').replace(/,\s*\]$/,']')); }
  catch { throw new ShellError('Unable to read or validate the literal SHELL array.'); }
  check(Array.isArray(urls) && urls.length<=512 && urls.every(path=>typeof path==='string') &&
    new Set(urls.map(path=>path.toLowerCase())).size===urls.length,
    'Duplicate URL or too many shell entries');
  const allowed=new Set(CORE);
  let visited=0;
  function walk(prefix,depth=0) {
    check(depth<=12,'Unexpected module nesting');
    for (const item of readdirSync(location(root,prefix),{withFileTypes:true})) {
      check(++visited<=1024,'Too many files under app/js or lib');
      check(!item.isSymbolicLink(),'Symlink in shell source');
      if (item.isDirectory()) walk(prefix+'/'+item.name,depth+1);
      else if (item.name.endsWith('.mjs')) {
        check(item.isFile(),'Unexpected module type');
        allowed.add(prefix+'/'+item.name);
      }
    }
  }
  walk('/app/js');
  walk('/lib');
  const remaining=new Set(allowed);
  let total=0;
  const map={};
  for (const url of urls.sort()) {
    check(remaining.delete(url),'URL outside the app shell allowlist');
    const file=location(root,url==='/app/' ? '/app/index.html' : url);
    const info=lstatSync(file);
    check(info.isFile() && info.size>0 && info.size<=2*1024**2,'Missing or oversized shell asset');
    total+=info.size;
    check(total<=16*1024**2,'Shell exceeds the offline budget');
    const bytes=readFileSync(file);
    check(bytes.length===info.size,'Asset changed while generating shell digests');
    map[url]=[bytes.length,digest(bytes)];
  }
  check(!remaining.size,'Missing required core or application modules in SHELL '+publicPaths([...remaining]));
  check(map['/app/'][1]===map['/app/index.html'][1],'App entry changed while generating shell digests');
  return {map,sha256:digest(JSON.stringify(map)),bytes:total};
}

function renderShell(worker,root) {
  const start=worker.indexOf(BEGIN), end=worker.indexOf(END);
  check(start>worker.indexOf('const SHELL = ') && start===worker.lastIndexOf(BEGIN) &&
    end>start && end===worker.lastIndexOf(END),'Expected one marked service-worker digest block');
  const {map,sha256}=shellInventory(worker,root);
  const lines=Object.entries(map).map(([key,row])=>'  '+JSON.stringify(key)+': '+JSON.stringify(row));
  const block=[BEGIN,"const SHELL_DIGEST = '"+sha256+"';",'const SHELL_CONTENT = {',
    lines.join(',\n'),'};',END].join('\n');
  return {map,generated:worker.slice(0,start)+block+worker.slice(end+END.length)};
}

export function withIntegrity(worker,root=WEB) {
  return renderShell(worker,root).generated;
}

function staleDetails(current,map) {
  // The marked block is bounded by the worker size limit. Parse data only,
  // and always iterate the allowlisted inventory from the fresh build.
  const block=current.slice(current.indexOf(BEGIN),current.indexOf(END));
  const marker='const SHELL_CONTENT = ', start=block.indexOf(marker);
  const table=block.slice(start+marker.length).trimEnd();
  let saved;
  if (start!==-1 && start===block.lastIndexOf(marker) && table.endsWith(';')) {
    try { saved=JSON.parse(table.slice(0,-1)); } catch { /* malformed generated data */ }
  }
  if (!saved || Array.isArray(saved) || typeof saved!=='object') return 'The saved table is missing or unreadable.';
  const different=Object.keys(map).filter(url=>{
    const row=saved[url], [size,sha]=map[url];
    return !Object.hasOwn(saved,url) || !Array.isArray(row) || row.length!==2 || row[0]!==size || row[1]!==sha;
  });
  if (!different.length) return 'Expected URL rows match. Check the overall digest and table structure.';
  return 'Changed or missing URL rows ('+different.length+') '+publicPaths(different)+'.';
}

export function refreshShell(write=false,root=WEB) {
  const file=location(root,'/sw.js');
  const info=lstatSync(file);
  check(info.isFile() && info.size<=256*1024,'Unexpected service worker size or type');
  const current=readFileSync(file,'utf8');
  const {map,generated}=renderShell(current,root);
  if (current!==generated) {
    if (!write) throw new ShellError('Offline digests have changed. '+staleDetails(current,map)+
      ' Regenerate after the route preloads.');
    const temp=join(dirname(file),'.sw-'+randomUUID()+'.tmp');
    try {
      writeFileSync(temp,generated,{flag:'wx',mode:0o644});
      check(readFileSync(file,'utf8')===current,'Concurrent service worker edit. Regenerate again.');
      renameSync(temp,file);
    } finally { rmSync(temp,{force:true}); }
  }
  return generated.match(/const SHELL_DIGEST = '([a-f0-9]{64})';/)[1];
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    check(process.argv.length===3 && ['--check','--write'].includes(process.argv[2]),
      'Use node scripts/shell-integrity.mjs --check or --write');
    console.log('Offline shell SHA-256 '+refreshShell(process.argv[2]==='--write'));
  } catch (error) {
    console.error(error instanceof ShellError ? error.message : 'Unable to read or validate the offline shell.');
    process.exitCode=1;
  }
}
