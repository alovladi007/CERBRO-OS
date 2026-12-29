// Run after reviewing and pinning the aggregate set. No job history or raw data is opened.
import { readFileSync, writeFileSync } from 'node:fs';
import { reviewDrills, reviewedSet } from './replay-drill-audit.mjs';
const source=readFileSync(new URL('../docs/TEAM-REPLAY-RECEIPTS.json',import.meta.url));
const dest=new URL('../web/lib/replay-drill-evidence.mjs',import.meta.url);
const r=reviewDrills(source,reviewedSet);
if (r.failures) throw Error('Review the failed reports and their presentation before packaging.');
const text='// Only the reviewed aggregate set. Regenerate with scripts/package-replay-drills.mjs.\n'+
  "export const drillPin='"+reviewedSet+"';\n"+
  'const set='+JSON.stringify(JSON.parse(source))+';\n'+
  "export const drillText=()=>JSON.stringify(set,null,2)+'\\n';\n";
if (process.argv.length===2) writeFileSync(dest,text);
else if (process.argv.length!==3 || process.argv[2]!=='--check' || readFileSync(dest,'utf8')!==text)
  throw Error('Expected the exact installed evidence and --check.');
console.log(r.reports+' retained receipts across '+r.methodsWithVerifiedReport+' methods.');
