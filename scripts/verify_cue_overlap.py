"""Check all displayed hand-specific overlap limits against an integer solver."""
import itertools
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

ROOT = Path(__file__).resolve().parents[1]
METHODS = ("pre", "post", "earlySpatial", "spatial", "sequence")
PATTERNS = np.array(list(itertools.product([0, 1], repeat=5)), dtype=int).T
INDICATORS = dict(zip(METHODS, PATTERNS, strict=True))


def module(name):
    text = (ROOT/"web/lib"/(name+"-evidence.mjs")).read_text(encoding="utf-8")
    return json.loads(text.split(" = ", 1)[1].strip().removesuffix(";"))


def require(ok):
    if not ok:
        raise ValueError("Invalid cue overlap or solver certificate")


def problem(group, side):
    study = module("eeg-transfer")["sourceTest" if group == "source" else "external"]
    pairs = module("transfer-pairs")["cohorts"]["source" if group == "source" else "external"]
    n = sum(study["models"]["pre"]["confusion"][side])
    rows, values = [np.ones(32, dtype=int)], [n]
    for name, indicator in INDICATORS.items():
        counts = study["models"][name]["confusion"][side]
        require(sum(counts) == n)
        rows.append(indicator)
        values.append(counts[side])
    for name, record in pairs["comparisons"].items():
        a, b = name.split("-")
        rows.append(INDICATORS[a]*INDICATORS[b])
        values.append(record["rows"][side]["bothCorrect"])
    if group == "source":
        rows.append(INDICATORS["sequence"]*INDICATORS["post"])
        values.append(module("imagery-pairs")["pairs"]["order"][side]["bothCorrect"])
    return np.array(rows), np.array(values)


def extrema(matrix, rhs, a, b):
    objective = INDICATORS[a]*INDICATORS[b]
    result = []
    for sign in (1, -1):
        fit = milp(sign*objective, integrality=np.ones(32),
                   bounds=Bounds(0, rhs[0]), constraints=LinearConstraint(matrix, rhs, rhs),
                   options={"mip_rel_gap": 0.0})
        require(fit.success and fit.mip_gap == 0)
        solution = np.rint(fit.x).astype(int)
        require(np.all(solution >= 0) and np.array_equal(matrix@solution, rhs))
        value = int(objective@solution)
        require(abs(value*sign-fit.fun) < 1e-7)
        result.append(value)
    return result


def verify():
    script = """
    import {motorReport} from './web/lib/eeg-sensitivity.mjs';
    const [methods]=process.argv.slice(1).map(JSON.parse);
    const rows=[];
    for(const group of ['source','graz'])for(const [i,a] of methods.entries())
      for(const b of methods.slice(i+1)){
        const {overlap,comparison}=motorReport(group,a,b,.5);
        rows.push({group,a,b,overlap,comparison});
      }
    console.log(JSON.stringify(rows));
    """
    cases = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", script, json.dumps(METHODS)], cwd=ROOT))
    require(len(cases) == 20)
    result = {"measured": 0, "tightened": 0, "unchanged": 0, "exactHandRanges": 0, "reductions": []}
    for case in cases:
        group, a, b = (case[k] for k in ("group", "a", "b"))
        overlap = case["overlap"]
        measured = overlap["kind"] == "measured"
        reduction = 0
        for side in (0, 1):
            margin = case["comparison"]["rows"][side]["bothCorrect"]
            reported = overlap["rows"][side]["bothCorrect"] if "rows" in overlap else margin
            low, high = [reported]*2 if measured else reported
            x, y = extrema(*problem(group, side), a, b)
            require(margin[0] <= low <= x <= y <= high <= margin[1])
            result["exactHandRanges"] += int((low, high) == (x, y))
            reduction += margin[1]-margin[0]-(high-low)
        result["measured" if measured else "tightened" if reduction else "unchanged"] += 1
        if reduction and not measured:
            result["reductions"].append([group, a, b, reduction])
    require((result["measured"], result["tightened"], result["unchanged"], result["exactHandRanges"]) == (9, 7, 4, 40))
    return result


if __name__ == "__main__":
    print(json.dumps(verify(), sort_keys=True))
