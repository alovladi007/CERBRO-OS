// Redirect stdout to a temporary file for independent Python verification.
import {benchmark,protocol} from '../web/lib/circuit-diffusion.mjs';
import {evidence} from '../web/lib/connectome-evidence.mjs';
import {once} from 'node:events';

if (process.argv.length !== 2) throw Error('Usage: node scripts/circuit-diffusion.mjs');
const studies = {};
for (const name of ['desikan','destrieux']) studies[name] = await benchmark(name);
const {doi,attribution,license} = evidence;
const report = {schema:'cerbro-circuit-diffusion-v1',protocol,doi,attribution,license,studies};
if (!process.stdout.write(JSON.stringify(report)+'\n')) await once(process.stdout,'drain');
