import { store } from '../store.mjs';
import { $, esc, pageHead, toast, confirmDialog, download, notice } from '../ui.mjs';
import { inspectHistory, planRevision, protocolDiff } from '../../../lib/protocol-history.mjs';

const block = text => text===null ? '<em>Outside this template</em>' :
  text==='' ? '<em>Blank</em>' : '<div style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(text)+'</div>';
const link=id=>'<a class="btn" href="#protocols/'+encodeURIComponent(id)+'">Edit current draft</a> '+
  '<a class="btn" href="#protocols">All protocols</a>';

export async function renderProtocolHistory(main,id) {
  const panel=document.createElement('div');
  main.replaceChildren(panel);
  panel.innerHTML=pageHead('Study protocols','Version history','Checking local revisions.',link(id));
  const project=store.project;
  let history;
  try {
    history=await inspectHistory(project,id);
    if (!history.rows.length) throw Error('This draft is no longer in this project.');
  } catch (e) {
    panel.innerHTML=pageHead('Study protocols','History unavailable','No changes were made.',
      '<a class="btn" href="#protocols">All protocols</a>')+notice(esc(e.message),'warn');
    return;
  }
  if (!panel.isConnected || store.project!==project) return;
  const rows=history.rows.map(x=>x.body), latest=rows.at(-1);
  const version=entry=>entry.protocol.version;
  const label=entry=>'v'+version(entry)+' · '+({create:'Created',save:'Saved',baseline:'Existing draft',
    restore:'Restored from v'+entry.restoredFrom})[entry.action]+
    (entry.at?' · '+new Date(entry.at).toLocaleString():'');
  const options=rows.map((r,i)=>'<option value="'+i+'">'+esc(label(r))+'</option>').reverse().join('');
  panel.innerHTML=pageHead('Study protocols','Version history',
    'Compare sections against the current text. Restoring an earlier draft creates a new numbered version.',link(id))+
    '<section class="card" style="overflow-wrap:anywhere"><div class="eyebrow">Current version '+version(latest)+'</div>'+
    '<h2>'+esc(latest.protocol.title)+'</h2>'+
    '<label class="field">Compare with<select id="ph-select" style="min-width:0;width:100%;max-width:36rem">'+options+'</select></label>'+
    '<div id="ph-overview" aria-live="polite"></div>'+
    '<div id="ph-diff"></div><details id="ph-text"><summary>Read selected version and fingerprint</summary><div id="ph-full"></div></details>'+
    '<div class="actions"><button class="btn" id="ph-export">Export selected text</button></div>'+
    '<div id="ph-action"><label class="field">Local reason for restoring this text (optional)'+
    '<input id="ph-reason" maxlength="1000"></label><button class="btn primary" id="ph-restore">Restore as new version</button></div>'+
    '<p role="status" id="ph-status"></p></section>'+
    notice('Version notes and earlier drafts stay in the local workspace and its backups. The selected export contains the protocol text and fingerprint only. The history checks consistency within this copy. A fingerprint cannot establish authorship, independent approval or preregistration.');
  const get=key=>$('#ph-'+key,panel);
  const select=get('select');
  select.value=String(Math.max(rows.length-2,0));
  function draw() {
    const chosen=rows[Number(select.value)];
    const diff=protocolDiff(chosen.protocol,latest.protocol);
    get('overview').innerHTML='<p><strong>'+diff.length+' changed '+(diff.length===1?'section':'sections')+'</strong> · v'+
      version(chosen)+' compared with v'+version(latest)+'</p>'+
      (chosen.reason?'<p>Change note · '+esc(chosen.reason)+'</p>':'')+
      (chosen.action==='baseline'?'<p>History starts with the version already on this device. Previous edits are unavailable.</p>':'');
    get('diff').innerHTML=diff.map(item=>'<section style="border-top:1px solid var(--line);padding:12px 0"><h3>'+
      esc(item.label)+'</h3><div class="grid2"><div><div class="eyebrow">v'+version(chosen)+'</div>'+
      block(item.before)+'</div><div><div class="eyebrow">v'+version(latest)+'</div>'+block(item.after)+
      '</div></div></section>').join('');
    get('full').innerHTML='<p>Protocol SHA-256</p><code id="ph-sha" style="white-space:normal;overflow-wrap:anywhere">'+
      chosen.protocolSha256+'</code><h3>'+esc(chosen.protocol.title)+'</h3>'+
      chosen.protocol.sections.map(s=>'<h4>'+esc(s.label)+'</h4>'+block(s.value)).join('');
    get('action').hidden=chosen===latest;
    get('reason').value='';
    get('status').textContent='';
    get('export').onclick=()=>download('protocol-v'+version(chosen)+'.json',JSON.stringify({
      schema:'cerebro-protocol-text-v1',protocol:chosen.protocol,protocolSha256:chosen.protocolSha256
    },null,2));
    get('restore').onclick=async()=>{
      if (chosen===latest || store.project!==project) return;
      const ok=await confirmDialog('Use the text and template from v'+version(chosen)+' to create v'+(version(latest)+1)+
        '? The current evidence and run links will stay. Study plans may require review. Previous sign-offs do not transfer.',
        {confirmLabel:'Create new version'});
      if (!ok || !panel.isConnected || rows[Number(select.value)]!==chosen) return;
      get('restore').disabled=true;
      select.disabled=true;
      try {
        const plan=await planRevision(history,{restoredFrom:version(chosen),reason:get('reason').value});
        if (!panel.isConnected) return;
        const saved=await store.update(plan.apply);
        if (!saved) {
          get('status').textContent='The change is in memory only. Export the workspace before closing this tab.';
          return;
        }
        if (panel.isConnected && store.project===project) {
          toast('Saved version '+plan.version+'.','good');
          await renderProtocolHistory(main,id);
        }
      } catch(e) {
        get('status').textContent=e.message;
        select.disabled=false;
        get('restore').disabled=false;
      }
    };
  }
  select.onchange=draw;
  draw();
}
