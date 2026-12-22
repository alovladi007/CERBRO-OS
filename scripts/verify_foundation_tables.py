"""Compare browser summaries with exact rational metrics on frozen aggregate tables."""
from fractions import Fraction
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT/"web"/"lib"


def read(name):
    text = (SOURCE/(name+"-evidence.mjs")).read_text()
    return json.loads(text.split("export const evidence = ")[1].strip().rstrip(";"))


def verify():
    script = """import {protocols,compareTask} from './foundation-validation.mjs';
    console.log(JSON.stringify(Object.fromEntries(Object.keys(protocols).map(id=>[id,compareTask(id)]))))"""
    view = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=SOURCE))
    transfer, cho, sleep = map(read, ("eeg-transfer", "cho", "sleep"))
    cohorts = dict(source=transfer["sourceTest"], graz=transfer["external"], cho=cho["external"],
                   full=sleep["full"], sleepContext=sleep["sleepContext"])
    if set(view) != {*cohorts, "dreyer"} or view["dreyer"]["models"]:
        raise ValueError("Unexpected cohort or unevaluated model")
    count = 0
    for key, cohort in cohorts.items():
        estimates = view[key]["models"]
        if len(estimates) != len(cohort["models"]) or sorted(e["method"] for e in estimates) != sorted(cohort["models"]):
            raise ValueError("Models changed")
        for estimate in estimates:
            matrix = cohort["models"][estimate["method"]]["confusion"]
            k = len(matrix)
            matches = 0
            recall = f1 = Fraction()
            for i, column in enumerate(zip(*matrix)):
                tp = column[i]
                fn = sum(matrix[i])-tp
                fp = sum(column)-tp
                matches += tp
                recall += Fraction(tp, tp+fn)
                f1 += Fraction(2*tp, 2*tp+fp+fn)
            n = sum(map(sum, matrix))
            expected = dict(n=n, accuracy=Fraction(matches, n), balanced=recall/k, macroF1=f1/k)
            if any(not abs(estimate[name]-float(value)) < 1e-14 for name, value in expected.items()):
                raise ValueError("Metric mismatch")
            count += 1
    return count


if __name__ == "__main__":
    print("Verified aggregate model tables", verify())
