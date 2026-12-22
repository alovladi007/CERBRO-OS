// Run the browser numerical code locally without a UI, network or project storage.
import {constants} from 'node:fs';
import {open,readdir,realpath,stat} from 'node:fs/promises';
import {resolve,relative,sep,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chooseRelease} from '../web/lib/eeg-release-files.mjs';
import {reproduce,matches} from '../web/lib/motor-imagery.mjs';
import {pairExport} from '../web/lib/imagery-overlap.mjs';
import {evidence} from '../web/lib/motor-imagery-evidence.mjs';

function check(ok){if(!ok)throw Error('Invalid private release or replay mismatch');}

export async function localFiles(dir){
  const root=await realpath(dir), folder=await stat(root);
  const source=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  const rel=relative(source,root);
  check((rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)) &&
    folder.isDirectory() && (folder.mode&0o077)===0);
  const selected=chooseRelease(await readdir(root,{withFileTypes:true}),'imagery',{folder:true});
  const files=[];
  for(const entry of selected){
    check(entry.isFile() && !entry.isSymbolicLink());
    const path=resolve(root,entry.name);
    const {size}=await stat(path);
    check(size>0 && size<=5_000_000);
    async function read(){
      const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
      try{
        const current=await handle.stat();
        check(current.isFile() && current.size===size);
        const chunk=new Uint8Array(size);
        let done=0;
        while(done<size){
          const {bytesRead}=await handle.read(chunk,done,size-done,done);
          check(bytesRead>0);
          done+=bytesRead;
        }
        check((await handle.stat()).size===size);
        return chunk;
      }finally{await handle.close();}
    }
    files.push({name:entry.name,size,arrayBuffer:async()=>(await read()).buffer,
      stream:()=>new ReadableStream({async start(controller){
        controller.enqueue(await read());controller.close();
      }})});
  }
  return files;
}

export async function replay(dir,progress,uncertainty=false){
  const result=await reproduce(await localFiles(dir),progress);
  check(matches(result,evidence));
  const pairs=pairExport(result.overlap,evidence);
  return uncertainty?{pairs,uncertainty:result.uncertainty}:pairs;
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const intervals=process.argv.length===4 && process.argv[3]==='--uncertainty';
    check(process.argv.length===3 || intervals);
    const aggregate=await replay(process.argv[2],done=>{
      if(done%10===0||done===109)console.error('Participants processed:',done);
    },intervals);
    process.stdout.write(JSON.stringify(aggregate,null,2)+'\n');
  }catch{
    console.error('Replay stopped. Check the private flat directory, release, dependencies and study version.');
    process.exitCode=1;
  }
}
