// The exchange contains signed text only. Local IDs and linkage stay here.
import { inspectHistory, protocolStamp } from './protocol-history.mjs';
import { issueProtocolRequest, reviewDigest } from './signed-review.mjs';

export const SIGNOFF_LIMIT=2*1024*1024;
const stale='The project or protocol changed. Open the saved draft again.';
export function readSignoff(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length>SIGNOFF_LIMIT)
    throw Error('Select a signed JSON file of at most 2 MiB.');
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
  catch { throw Error('Choose a valid UTF-8 JSON file.'); }
}

const selections=new WeakMap();
export async function selectProtocol(project,id) {
  const stamp=protocolStamp(project,id);
  const {rows}=await inspectHistory(project,id);
  const entry=rows.at(-1)?.body;
  if (!entry) throw Error('Save or select a current protocol first.');
  if (stamp!==protocolStamp(project,id)) throw Error(stale);
  const selected={protocol:structuredClone(entry.protocol),protocolSha256:entry.protocolSha256};
  selections.set(selected,{project,id,stamp,entry});
  return selected;
}

export async function requestCurrent(keys,project,selected,reviewer) {
  const captured=selections.get(selected);
  const same=()=>captured && captured.project===project &&
    captured.stamp===protocolStamp(project,captured.id) &&
    selected.protocolSha256===captured.entry.protocolSha256 &&
    JSON.stringify(selected.protocol)===JSON.stringify(captured.entry.protocol);
  if (!same()) throw Error(stale);
  const signed=await issueProtocolRequest(keys,captured.entry.protocol,reviewer);
  if (!same()) throw Error(stale);
  return signed;
}

// One decision describes one immutable text. Report a match only for the
// selected draft and show a distinct result for an earlier numbered version.
export async function locateDecision(project,id,checked) {
  const hash=checked.protocolSha256;
  if (await reviewDigest(checked.protocol)!==hash)
    throw Error('The checked protocol changed.');
  if (!id) return 'unselected';
  const {rows}=await inspectHistory(project,id);
  const position=rows.findIndex(row=>row.body.protocolSha256===hash);
  if (position<0) return 'different';
  return position===rows.length-1?'current':'older';
}
