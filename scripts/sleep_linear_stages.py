"""Aggregate, paired linear recall differences within reference stage."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np
from physionet_fetch import ensure
import sleep_linear as linear
from sleep_linear import paired, cross

PLAN = "5ec8cf48d4a5c0cc3c33abd0f62033f484d0ec0a"
EVIDENCE = Path(__file__).resolve().parents[1]/"web"/"lib"/"sleep-linear-evidence.mjs"


def stage_row(hist, first, second, k):
    ensure(hist.shape==(78,5,4) and first.shape==second.shape==(78,5,5) and
           type(k) is int and 0 <= k < 5, "Invalid stage counts")
    a, b = first[:,k],second[:,k]
    x = hist[:,k]
    n = x.sum(axis=1)
    ensure(np.all(x>=0) and np.array_equal(n,a.sum(axis=1)) and np.array_equal(n,b.sum(axis=1))
           and np.array_equal(x[:,0]+x[:,2],a[:,k]) and np.array_equal(x[:,0]+x[:,1],b[:,k]),
           "Stage margins disagree")
    people = int(np.count_nonzero(n))
    ensure(people >= 2, "Insufficient support")
    one = np.zeros_like(hist)
    one[:,k] = x
    result = paired.estimate(one)
    cross.check(result,cross.direct_rates(one))
    delta = b[:,k]-a[:,k]
    keep = n>0
    ensure(abs(delta.sum()/n.sum()-result["pooledChange"]["value"])<1e-12 and
           abs(np.mean(delta[keep]/n[keep])-result["personMeanChange"]["value"])<1e-12,
           "Recall estimate mismatch")
    return dict(people=people,epochs=int(n.sum()),corrected=int(x[:,1].sum()),lost=int(x[:,2].sum()),
                pooled=result["pooledChange"],equalPerson=result["personMeanChange"])


def run(root):
    source = EVIDENCE.read_text().split("export const evidence = ")[1].strip().removesuffix(";")
    reference = json.loads(source)
    ensure(reference["plan"]==linear.PLAN and reference["schema"]=="cerbro-linear-sleep-v1",
           "Original linear report required")
    rows = {}
    def collect(matrices, direct):
        for key in ("full","sleepContext","outside"):
            def group(method):
                if key=="outside":
                    return matrices["full"][method]-matrices["sleepContext"][method]
                return matrices[key][method]
            a,b = group("eeg"),group("combined")
            rows[key] = [stage_row(direct[key]["combined-eeg"],a,b,k)
                         for k in range(5 if key=="full" else 1)]
    replay = linear.run(root,observe=collect)
    cross.check(replay,reference)
    return dict(schema="cerbro-linear-stages-v1",plan=PLAN,sourcePlan=linear.PLAN,
                attribution=reference["attribution"],doi=reference["doi"],license=reference["license"],
                bootstrap=reference["bootstrap"],scopes=rows)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache",type=Path)
    try:
        print(json.dumps(run(parser.parse_args().cache),allow_nan=False,indent=2))
    except Exception:
        sys.exit("Stage replay stopped. No private data exported.")
