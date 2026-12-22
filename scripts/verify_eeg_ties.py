"""Independent linear-program check of the browser's accuracy tie calculation."""
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy.optimize import linprog

ROOT = Path(__file__).resolve().parents[1]
JS = """
import {motorReport,sleepReport,cohorts,sleepScopes,sleepModels} from './web/lib/eeg-sensitivity.mjs';
function emit(group,models,pair){
  for(const a of models)for(const b of models)if(a!==b){
    const r=pair(group,a,b);
    console.log(JSON.stringify([group,a,b,r.baselineMatrix,r.alternativeMatrix,r.observedAccuracyTie]));
  }
}
for(const key of Object.keys(sleepScopes))emit(key,Object.keys(sleepModels),sleepReport);
for(const [key,[,group]] of Object.entries(cohorts))
  emit(key,Object.keys(group.models),(g,a,b)=>motorReport(g,a,b,.5));
"""


def verify(a, b, report):
    counts = a.sum(axis=1)
    np.testing.assert_array_equal(counts, b.sum(axis=1))
    p = counts/counts.sum()
    recall = np.diag(b-a)/counts
    n = len(p)
    # Variables q and t. Minimize sum(t)/2 subject to -t <= q-p <= t,
    # both variables nonnegative, q on the simplex, and equal accuracy.
    eye = np.eye(n)
    sol = linprog(np.r_[np.zeros(n), np.full(n, .5)],
                  A_ub=np.block([[eye, -eye], [-eye, -eye]]), b_ub=np.r_[p, -p],
                  A_eq=np.block([[np.ones(n), np.zeros(n)], [recall, np.zeros(n)]]),
                  b_eq=[1, 0], method="highs")
    if report["canReverse"] != (recall.min() < 0 < recall.max()):
        raise ValueError("Reversal mismatch")
    if report["distance"] is None:
        if sol.status != 2 or report["shares"] is not None:
            raise ValueError("Incorrect infeasibility claim")
        return False
    if not sol.success:
        raise ValueError(sol.message)
    q = np.array(report["shares"])
    if q.shape != p.shape or not ((0 <= q) & (q <= 1)).all():
        raise ValueError("Invalid probability vector")
    np.testing.assert_allclose([q.sum(), q@recall, abs(p-q).sum()/2, report["distance"]],
                               [1, 0, sol.fun, sol.fun], rtol=0, atol=1e-11)
    return True


def main():
    output = subprocess.check_output(["node", "--input-type=module", "-e", JS], cwd=ROOT, text=True)
    seen = set()
    feasible = 0
    for line in output.splitlines():
        key, a, b, before, after, tie = json.loads(line)
        if (key, a, b) in seen:
            raise ValueError("Duplicate comparison")
        seen.add((key, a, b))
        feasible += verify(np.asarray(before), np.asarray(after), tie)
    if not seen or not all((k, b, a) in seen for k, a, b in seen):
        raise ValueError("Missing reverse comparison")
    print(len(seen), "ordered comparisons verified,", feasible, "with an attainable tie")


if __name__ == "__main__":
    main()
