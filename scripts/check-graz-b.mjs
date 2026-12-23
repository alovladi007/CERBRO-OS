// Offline comparison with the full analysis. No personal records are needed.
import { readFileSync } from 'node:fs';
import { calibration } from '../web/lib/graz-b-evidence.mjs';
import { matchesReport } from '../web/lib/graz-b.mjs';

if (process.argv.length !== 3) throw Error('Supply the JSON output from scripts/graz_b.py');
const result=JSON.parse(readFileSync(process.argv[2],'utf8'));
if (result.schema!=='cerbro-graz-b-v1' || !matchesReport(calibration,result)) {
  throw Error('Published summary differs from the analysis. Check the release and method.');
}
console.log('All published estimates match at the stated precision.');
