import { logRun } from '../ui.mjs';
import { store } from '../store.mjs';

// Worker lifetime follows the rendered page. No inputs are copied to project history.
export function wireReplay(main,get,e,workerURL,tool,success) {
  const required = e.files + 1;
  const files = get('files'), run = get('run'), cancel = get('cancel'), save = get('record');
  const status = get('status'), progress = get('progress');
  let worker, observer, result;
  function stop(message) {
    observer?.disconnect();
    worker?.terminate();
    worker = null;
    files.disabled = false;
    run.disabled = files.files.length !== required;
    cancel.disabled = true;
    status.textContent = message;
  }
  files.onchange = () => {
    result = null;
    save.disabled = true;
    progress.value = 0;
    stop(files.files.length === required ? 'Ready to verify file contents.' : 'Select exactly '+required+' release files.');
  };
  cancel.onclick = () => stop('Cancelled. No results saved.');
  run.onclick = () => {
    run.disabled = files.disabled = save.disabled = true;
    cancel.disabled = false;
    progress.value = 0;
    result = null;
    status.textContent = 'Checking release…';
    try {
      worker = new Worker(workerURL,{type:'module'});
      observer = new MutationObserver(() => { if (!status.isConnected) stop('Left study.'); });
      observer.observe(main,{childList:true});
      worker.onerror = worker.onmessageerror = () => stop('Worker failed. You can retry.');
      worker.onmessage = ({data}) => {
        if (data.done) {
          progress.value = data.done;
          status.textContent = `${data.done} / 109 participants processed`;
        } else if (data.matched) {
          result = data.report;
          save.disabled = false;
          stop('Reproduced. '+success);
        } else stop(data.error || 'Results differ from Python. Verification failed.');
      };
      worker.postMessage(Array.from(files.files));
    } catch { stop('Cannot start local analysis. Use a browser with module workers.'); }
  };
  save.onclick = async () => {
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
