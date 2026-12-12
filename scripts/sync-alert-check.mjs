// Read one sync pilot's JSON logs from its trusted operator log collector on stdin.
// Output only codes and heartbeat age. Exit 2 for critical, 1 for warning, 0 for healthy.
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const codes = new Set(['backup-disabled','backup-overdue','backup-failed','storage-write-failed','storage-write-slow']);
export async function checkAlertLog(lines, now=Date.now()) {
  const alerts = new Map();
  let latest = null;
  for await (const line of lines) {
    let event;
    try { event=JSON.parse(line); } catch { continue; }
    if (!event || typeof event !== 'object') continue;
    const time=Date.parse(event.time);
    if (!Number.isFinite(time) || time > now+30000 || time < now-180000) continue;
    if (event.msg === 'sync-health') latest=Math.max(latest ?? 0,time);
    if (event.msg === 'sync-alert' && codes.has(event.code) &&
        ['firing','cleared'].includes(event.state) &&
        time >= (alerts.get(event.code)?.time ?? 0)) {
      alerts.set(event.code,{time,state:event.state,severity:event.code === 'backup-disabled' || event.code === 'storage-write-slow' ? 'warning' : 'critical'});
    }
  }
  const active=[...alerts].filter(([,v])=>v.state==='firing').map(([code,{severity}])=>({code,severity}));
  if (latest === null) active.push({code:'sync-heartbeat-missing',severity:'critical'});
  return {status:active.some(a=>a.severity==='critical')?'critical':active.length?'warning':'healthy',heartbeatAgeSeconds:latest===null?null:Math.max(0,Math.floor((now-latest)/1000)),alerts:active};
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result=await checkAlertLog(createInterface({input:process.stdin,crlfDelay:Infinity}));
  console.log(JSON.stringify(result));
  process.exitCode=result.status==='critical'?2:result.status==='warning'?1:0;
}
