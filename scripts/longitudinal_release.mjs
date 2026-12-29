// Receive the reduced public visits in memory. Never print participant rows.
import {readFileSync} from 'node:fs';
import {reviewLongitudinal} from '../web/lib/longitudinal-review.mjs';

const input = readFileSync(0, 'utf8');
const report = reviewLongitudinal(input, 180);
if (report.developmentPeople !== 21 || report.evaluationPeople !== 21) throw Error('Expected the 42-person split.');
process.stdout.write(JSON.stringify(report));
