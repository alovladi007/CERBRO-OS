import { chooseRelease } from '../../../lib/eeg-release-files.mjs';
import { logRun } from '../ui.mjs';
import { store } from '../store.mjs';

// Worker lifetime follows the rendered page. No inputs are copied to project history.
export function wireReplay(main,get,e,workerURL,tool,success,onResult=()=>{},kind=null) {
  const required = e.files + 1;
  const files = get('files'), run = get('run'), cancel = get('cancel'), save = get('record');
  const status = get('status'), progress = get('progress');
  const folder=kind?get('folder'):null,release=kind?get('release'):null;
  let worker, observer, result, selected=[];
  if(folder && 'webkitdirectory' in folder)get('folder-label').hidden=false;
  function stop(message) {
    observer?.disconnect();
    worker?.terminate();
    worker = null;
    files.disabled = false;
    if(folder)folder.disabled=false;
    if(release)release.disabled=!files.files.length && !folder?.files.length;
    run.disabled = selected.length !== required;
    cancel.disabled = true;
    status.textContent = message;
  }
  function clear() {
    result = null;
    onResult(null);
    save.disabled = true;
    progress.value = 0;
  }
  function select(input){
    clear();
    selected=[];
    if(input!==files)files.value='';
    if(folder && input!==folder)folder.value='';
    if(!input?.files.length){stop('No release selected.');return;}
    try{
      selected=kind?chooseRelease(input.files,kind,{folder:input===folder}):Array.from(input.files);
      if(selected.length!==required)throw Error('Check the required file count.');
      const packed=selected.filter(f=>f.name?.endsWith('.edf.z')).length;
      if(packed && typeof DecompressionStream==='undefined'){
        selected=[];
        stop('Packed recordings need browser decompression support. Use the original EDF files.');
        return;
      }
      stop(e.files+' recordings selected'+(packed?' ('+packed+' packed)':'')+'. Ready to verify checksums.');
    }catch(error){selected=[];stop(error.message);}
  }
  files.onchange=()=>select(files);
  if(folder)folder.onchange=()=>select(folder);
  if(release)release.onclick=()=>{select(null);files.focus();};
  cancel.onclick = () => stop('Cancelled. No results saved.');
  run.onclick = () => {
    if (worker || selected.length!==required) return;
    clear();
    run.disabled = files.disabled = true;
    if(folder)folder.disabled=true;
    if(release)release.disabled=true;
    cancel.disabled = false;
    status.textContent = 'Checking release…';
    try {
      const current = worker = new Worker(workerURL,{type:'module'});
      observer = new MutationObserver(() => { if (worker===current && !status.isConnected) stop('Left study.'); });
      observer.observe(main,{childList:true});
      worker.onerror = worker.onmessageerror = () => { if (worker===current) stop('Worker failed. You can retry.'); };
      worker.onmessage = ({data}) => {
        if (worker!==current || !status.isConnected) return;
        if (data.done) {
          progress.value = data.done;
          status.textContent = `${data.done} / 109 participants processed`;
        } else if (data.matched===true && data.report) {
          try { onResult(data.report); }
          catch { clear(); stop('Aggregate checks failed. No results saved.'); return; }
          result = data.report;
          save.disabled = false;
          stop('Reproduced. '+success);
        } else stop(data.error || 'Results differ from Python. Verification failed.');
      };
      worker.postMessage(selected);
    } catch { stop('Cannot start local analysis. Use a browser with module workers.'); }
  };
  save.onclick = async () => {
    if (!result || save.disabled) return;
    save.disabled = true;
    const current = result;
    try {
      const record = await logRun(tool,
        {indexSha256:e.indexSha256, protocol:e.protocol}, {matched:true, test:e.test},
        {methodVersion:e.schema, projectId:store.project.id, resultData:current});
      if (current === result) status.textContent = record.persistence === 'local'
        ? 'Aggregate verification saved to local project history.' : 'Verification could not be saved durably.';
    } catch { if (current === result) status.textContent = 'Unable to record verification.'; }
  };
}
