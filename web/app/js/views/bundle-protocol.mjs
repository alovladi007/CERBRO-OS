import {serializeBundle} from '../../../lib/project-bundle.mjs';
import {compareBundleProtocol} from '../../../lib/bundle-protocol.mjs';
import {SIGNOFF_LIMIT} from '../../../lib/protocol-signoff.mjs';
import {PROTOCOL_DECISIONS} from '../../../lib/signed-review.mjs';

// This check is local, optional and independent of the calculation controls.
export function attachBundleProtocol(root,bundle,expected) {
  const box=document.createElement('details');
  box.id='bp-panel';
  root.append(box);
  const summary=document.createElement('summary');
  summary.textContent='Check a signed protocol against this bundle';
  box.append(summary);
  if (!expected || expected!==bundle.sha256) {
    const hint=document.createElement('p');
    hint.textContent='Enter the bundle SHA-256 confirmed separately above and reopen the file to compare a signed decision.';
    box.append(hint);
    return;
  }
  const raw=serializeBundle(bundle);
  box.insertAdjacentHTML('beforeend',`
    <p>Use the returned protocol decision and two key fingerprints confirmed outside these files. This checks the exact numbered wording, including empty sections. It does not endorse any calculation or establish a reviewer’s identity.</p>
    <label class="field">Signed protocol decision up to 2 MiB
      <input id="bp-file" type="file" accept=".json,application/json"></label>
    <div class="grid2">
      <label class="field">Expected author key fingerprint<input id="bp-author" maxlength="64" spellcheck="false" autocomplete="off"></label>
      <label class="field">Expected reviewer key fingerprint<input id="bp-reviewer" maxlength="64" spellcheck="false" autocomplete="off"></label>
    </div>
    <div class="actions"><button id="bp-check" class="btn primary" type="button" disabled>Compare protocol text</button>
    <button id="bp-clear" class="btn" type="button">Clear decision</button></div>
    <p id="bp-status" role="status"></p>
    <details id="bp-details" hidden><summary>Read the signed reason and text fingerprint</summary>
      <p id="bp-reason" dir="auto" style="white-space:pre-wrap;overflow-wrap:anywhere"></p>
      <p id="bp-fingerprint" class="small" style="overflow-wrap:anywhere"></p>
    </details>
    <p class="small muted">The decision and reason stay on this page. Bundle export trims surrounding whitespace and standardizes line endings and Unicode. Even these changes can prevent an exact match. Compare the texts before requesting a new decision.</p>`);
  const id=name=>box.querySelector('#bp-'+name);
  const file=id('file'),author=id('author'),reviewer=id('reviewer'),result=id('status');
  const check=id('check'), details=id('details');
  const valid=x=>/^[a-f0-9]{64}$/.test(x);
  let generation=0;
  const enabled=()=>file.files.length===1 && valid(author.value) &&
    valid(reviewer.value) && author.value!==reviewer.value;
  function reset() {
    generation++;
    result.textContent='';
    details.open=false;
    details.hidden=true;
    id('reason').textContent=id('fingerprint').textContent='';
    check.disabled=!enabled();
    if (valid(author.value) && author.value===reviewer.value)
      result.textContent='Use distinct author and reviewer fingerprints.';
  }
  file.onchange=author.oninput=reviewer.oninput=reset;
  id('clear').onclick=()=>{
    file.value=author.value=reviewer.value='';
    reset();
    file.focus();
  };
  check.onclick=async()=>{
    reset();
    if (!enabled()) return;
    const snapshot=generation,selected=file.files[0];
    const pins={author:author.value,reviewer:reviewer.value};
    const current=()=>box.isConnected && snapshot===generation && selected===file.files[0] &&
      pins.author===author.value && pins.reviewer===reviewer.value;
    if (!selected.size || selected.size>SIGNOFF_LIMIT) {
      result.textContent='Select a nonempty signed decision of at most 2 MiB.';
      return;
    }
    check.disabled=true;
    result.textContent='Checking both signatures and the numbered protocol…';
    try {
      const bytes=new Uint8Array(await selected.arrayBuffer());
      if (!current()) return;
      const out=await compareBundleProtocol(raw,expected,bytes,pins);
      if (!current()) return;
      if (!out.matches) {
        result.textContent=`Both signatures verified. The signed protocol (version ${out.signedVersion}) differs from the bundled wording or version (version ${out.version}). No decision applies to this text.`;
        return;
      }
      result.textContent=`Exact protocol match for version ${out.version}. ${PROTOCOL_DECISIONS[out.verdict]}. This decision covers the protocol text only.`;
      id('reason').textContent=out.reason;
      id('fingerprint').textContent=`Signed text SHA-256 ${out.textSha256} · reviewer clock ${out.decidedAt}`;
      details.hidden=false;
    } catch {
      if (current()) result.textContent='Decision could not be verified. Check the signed decision file and both trusted key fingerprints.';
    } finally { if (current()) check.disabled=!enabled(); }
  };
}
