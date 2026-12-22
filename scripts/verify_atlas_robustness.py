"""Reconstruct every block and residual with dummy-variable least squares."""
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy.stats import rankdata

ROOT = Path(__file__).resolve().parents[1]
PLAN = "bb187aace06bbe9f6f3ca19175ce7ddf571032de"

EXTRACT = """
import {evidence} from './web/lib/connectome-evidence.mjs';
import {transform,residuals,blocks,transforms} from './web/lib/atlas-robustness.mjs';
import {layout} from './web/lib/atlas-alignment.mjs';
const out={};
for(const name of ['desikan','destrieux']){
  const atlas=evidence.studies[name+'-full'].atlas,m=atlas.labels.length/2,ix=layout(m);
  for(const [index,k] of blocks.entries()){
    const rows=[];
    ix.kind.forEach((v,edge)=>{
      if(v===[0,1,3][index])rows.push({i:ix.from[edge]%m,j:ix.to[edge]%m,edge});
    });
    for(const mode of transforms){
      out[[name,k,mode].join('-')]=['alpha','fmri'].map(field=>
        residuals(rows,transform(rows.map(r=>atlas[field][r.edge]),mode),m,index===2));
    }
  }
}
console.log(JSON.stringify(out));
"""


def near(x, y, tol=2e-11):
    np.testing.assert_allclose(x, y, atol=tol, rtol=0, equal_nan=False)


def mirror(x, y, report):
    plus, minus = x+y, x-y
    total = np.sum(plus**2+minus**2, axis=0)
    near(total, 2*np.sum(x**2+y**2, axis=0), 1e-10)
    near(np.sum(minus**2, axis=0)/total, [report["alphaFraction"], report["fmriFraction"]])
    if report["pairs"] != len(x):
        raise ValueError("Wrong number of matched edges")
    for key, values in (("shared", plus), ("difference", minus)):
        vectors = values / np.linalg.norm(values, axis=0)
        near(vectors[:, 0]@vectors[:, 1], report[key])


def compare(name, data, summary, saved):
    if summary["plan"] != PLAN or summary["atlas"] != name:
        raise ValueError("Unexpected plan or atlas")
    m = len(data["labels"])//2
    if m != summary["omittedHomologues"]:
        raise ValueError("Homologue exclusions differ")
    matrices = np.zeros((2*m, 2*m, 2))
    u, v = np.triu_indices(2*m, 1)
    matrices[u, v] = np.column_stack([data["alpha"], data["fmri"]])
    upper = np.triu_indices(m, 1)
    unequal = np.where(~np.eye(m, dtype=bool))
    original, totals = {}, np.zeros(3)
    for key, values, (i, j) in (("left", matrices[:m, :m], upper),
                                 ("right", matrices[m:, m:], upper),
                                 ("cross", matrices[:m, m:], unequal)):
        observed = values[i, j]
        design = np.ones((len(i), 1+(2*m if key == "cross" else m)))
        design[:, 1:] = 0
        design[np.arange(len(i)), i+1] = 1
        design[np.arange(len(j)), j+1+(m if key == "cross" else 0)] = 1
        lo, hi = np.quantile(observed, [.025, .975], axis=0)
        columns = np.column_stack((observed, np.clip(observed, lo, hi), rankdata(observed, axis=0)))
        beta, _, rank, _ = np.linalg.lstsq(design, columns, rcond=None)
        if rank != (2*m-1 if key == "cross" else m):
            raise ValueError("Unexpected rank")
        residual = columns-design@beta
        near(design.T@residual/len(i), 0, 1e-10)
        original[key] = residual[:, :2]
        for position, mode in enumerate(("original", "clipped", "ranks")):
            stats = summary["results"][mode]["scores"][key]
            if stats["n"] != len(i):
                raise ValueError("Edge count mismatch")
            column = slice(position*2, position*2+2)
            near(residual[:, column], np.asarray(saved[f"{name}-{key}-{mode}"]).T,
                 2e-9 if mode == "ranks" else 2e-11)
            near(np.corrcoef(columns[:, column].T)[0, 1], stats["raw"])
            corr = np.corrcoef(residual[:, column].T)[0, 1]
            near(corr, stats["adjusted"])
            totals[position] += corr
    for mode, average in zip(("original", "clipped", "ranks"), totals/3, strict=True):
        near(average, summary["results"][mode]["equalBlockMean"])
    mirror(original["left"], original["right"], summary["mirror"]["within"])
    x = np.zeros((m, m, 2))
    x[unequal] = original["cross"]
    mirror(x[upper], x.transpose(1, 0, 2)[upper], summary["mirror"]["cross"])
    return 6*(len(u)-m)


def verify():
    raw = (ROOT/"web/lib/connectome-evidence.mjs").read_text().split("export const evidence = ", 1)[1]
    maps = json.loads(raw.strip().removesuffix(";"))["studies"]
    reports = json.loads(subprocess.check_output(["node", "scripts/atlas-robustness.mjs"], cwd=ROOT))["studies"]
    residuals = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", EXTRACT], cwd=ROOT))
    for name in ("desikan", "destrieux"):
        n = compare(name, maps[name+"-full"]["atlas"], reports[name], residuals)
        print(name, n, "residual values and all summary comparisons verified", flush=True)


if __name__ == "__main__":
    verify()
