// Compare an offline rerun to its reviewed aggregate before checkpointing it.
import {readFileSync} from 'node:fs';
import {sameReport} from '../web/lib/cross-task.mjs';
import {runRefits} from '../web/lib/run-refits-evidence.mjs';
import {runTransfer} from '../web/lib/run-transfer-evidence.mjs';
import {historyTransfer} from '../web/lib/history-transfer-evidence.mjs';
import {study,stability} from '../web/lib/cross-task-evidence.mjs';
import {balance} from '../web/lib/history-balance-evidence.mjs';
import {pca} from '../web/lib/covariance-pca-evidence.mjs';
import {calibration, matched} from '../web/lib/graz-b-evidence.mjs';

const studies = new Map([
  ['position',runTransfer],['position-unilateral',runRefits.unilateral],['position-bilateral',runRefits.bilateral],
  ['unilateral',stability.unilateral],['bilateral',stability.bilateral],
  ['balance-unilateral',historyTransfer.unilateral],['balance-bilateral',historyTransfer.bilateral],
  ['movement',study],['history',balance],['pca',pca],
  ['calibration',calibration],['matched',matched]]);
const [key,path] = process.argv.slice(2);
if(!studies.has(key) || !path) throw Error('Choose a reviewed study and its aggregate JSON');
const raw=readFileSync(path);
if(raw.byteLength>262144 || !sameReport(JSON.parse(raw),studies.get(key))) {
  throw Error('The replay differs from the published result for '+key);
}
console.log(key+' matches the reviewed aggregate.');
