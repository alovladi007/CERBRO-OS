// Reconcile the two published, aggregate-only evaluations. Keep each run intact.
import { evaluation } from './encoder-evaluation.mjs';
import { encoder } from './encoder-results.mjs';
import { inspectEncoder } from './encoder-report.mjs';
import { pairedErrors } from './paired-errors.mjs';

export const publications = {
  main: { date: '2026-12-24', commit: 'e629428da59d6daa3c13f300ef596f94eab7037e', file: 'web/lib/encoder-evaluation.mjs' },
  workbench: { date: '2026-12-23', commit: '3dffa24a5c5c16e828c2b88b5148f8b2eb4cb07d', file: 'web/lib/encoder-results.mjs' },
};

function check(condition) {
  if (!condition) throw Error('Incompatible encoder evidence');
}

export function compareRuns(main, workbench) {
  check(main.schema === 'cerbro-encoder-inspection-v1' && workbench.schema === 'cerbro-encoder-rebuild-v1');
  check(main.protocol === workbench.protocol && main.trainingSha256 === workbench.trainingSha256);
  for (const run of [main,workbench]) {
    check(run.fits === 100 && run.pairs === 50 && Object.keys(run.studies).length === 3);
    check(run.maxAbsoluteError >= 0 && run.maxAbsoluteError <= 1e-12);
  }
  check(workbench.numpyError >= 0 && workbench.numpyError <= 1e-6);
  const cohorts = {};
  for (const key of ['source','graz','cho']) {
    const a = main.studies[key], b = workbench.studies[key];
    check(a.participants === b.participants && a.trials === b.trials);
    const spatial = a.models.spatial.balancedAccuracy;
    check(spatial === b.models.spatial.balancedAccuracy);
    for (const model of ['pre','post','spatial']) {
      const x = a.models[model], y = b.models[model];
      const counts = pairedErrors(x.confusion,y.confusion);
      check(counts.n === a.trials && counts.rows.length === 2);
      if (model === 'spatial') check(counts.rows.every(row=>row.net===0));
      for (const m of [x,y]) check(Number.isFinite(m.balancedAccuracy) && m.balancedAccuracy>=0 && m.balancedAccuracy<=1);
    }
    const aPost = a.models.post.balancedAccuracy, bPost = b.models.post.balancedAccuracy;
    cohorts[key] = {participants:a.participants, trials:a.trials, spatial, main:aPost, workbench:bPost,
      mainMinusWorkbenchPoints:100*(aPost-bPost)};
  }
  const referenceMatches = {};
  for (const key of ['transfer','cho']) {
    for (const run of [main,workbench]) check(/^[a-f0-9]{64}$/.test(run.referenceSha256[key]));
    referenceMatches[key] = main.referenceSha256[key] === workbench.referenceSha256[key];
  }
  return {schema:'cerbro-encoder-comparison-v1', publications, protocol:main.protocol,
    trainingSha256:main.trainingSha256, referenceMatches, cohorts,
    runs:{main,workbench},
    limitations:'The cohorts overlap. Differences are descriptive. The aggregate reports cannot establish why the scores differ or which individual predictions changed.'};
}
export const comparison = compareRuns(inspectEncoder(evaluation),encoder);
