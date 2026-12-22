"""Cross-group schedule transfer on pinned event tables. No EEG or event-level output."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np

import dreyer_cues as study
from physionet_fetch import ensure

PLAN = "774ab2b9e98037d0bd87e7cdd78778cf4a45c5cc"
RULES = ("position", "run", "joint")


def predict(train, held):
    ensure({r[0] for r in train}.isdisjoint(r[0] for r in held), "Overlapping participants")
    votes = np.zeros((6,40),dtype=int)
    for _,run,seq in train:
        votes[run-1,:len(seq)] += np.array(seq)*2-1
    total = votes.sum(axis=0)
    decision = votes.sum(axis=1)
    rows = []
    for person,run,seq in held:
        predictions = np.vstack([total[:len(seq)]>0,
            np.full(len(seq),decision[run-1]>0),votes[run-1,:len(seq)]>0]).astype(int)
        rows.append([person,run,seq,predictions.tolist()])
    return rows


def summarize(rows):
    ids = sorted({r[0] for r in rows})
    n = len(ids)
    hist = np.zeros((n,3,2,2),dtype=np.int64)
    paired = np.zeros((2,4),dtype=int)
    for person,_,seq,output in rows:
        i = ids.index(person)
        for j,labels in enumerate(output):
            np.add.at(hist[i,j],(seq,labels),1)
        x = np.array(seq)
        first,second = x==output[0],x==output[2]
        code = 2*(~second).astype(int)+(~first)
        np.add.at(paired,(x,code),1)
    support = hist.sum(axis=3)
    ensure((support>0).all(), "Missing classes")
    hits = np.diagonal(hist,axis1=2,axis2=3)
    point = (hits.sum(axis=0)/support.sum(axis=0)).mean(axis=1)
    individual = (hits/support).mean(axis=(0,2))
    draws = []
    rng = np.random.default_rng(20261221)
    for _ in range(40):
        index = rng.integers(n,size=(250,n))
        draws.append((hits[index].sum(axis=1)/support[index].sum(axis=1)).mean(axis=2))
    samples = np.vstack(draws)
    ci = np.percentile(samples,[2.5,97.5],axis=0)
    methods = {}
    for k,name in enumerate(RULES):
        table = hist[:,k].sum(axis=0)
        methods[name] = dict(confusion=table.tolist(),accuracy=float(table.trace()/table.sum()),
            balanced=float(point[k]),equalPerson=float(individual[k]),balanced95=ci[:,k].tolist())
    interval = np.quantile(samples[:,2]-samples[:,0],[.025,.975])
    return dict(testIdentifiers=n,runs=len(rows),events=int(paired.sum()),rules=methods,
                byHand=paired.tolist(),gain=float(point[2]-point[0]),gain95=interval.tolist())


def independent(train, rows, summary):
    """Tally by Python dictionaries and direct voting, without a signed vote matrix."""
    from collections import Counter,defaultdict
    votes = defaultdict(Counter)
    for _,run,y in train:
        for t,code in enumerate(y):
            for key in [(None,t),(run,None),(run,t)]:
                votes[key][code] += 1
    cells = [[0]*4 for _ in range(2)]
    counts = [[[0,0],[0,0]] for _ in RULES]
    for _,run,seq,output in rows:
        for t,cue in enumerate(seq):
            choices = [votes[key] for key in [(None,t),(run,None),(run,t)]]
            q = [int(v[1]>v[0]) for v in choices]
            ensure(q == [method[t] for method in output], "Prediction mismatch")
            for j,p in enumerate(q):
                counts[j][cue][p] += 1
            category = {(True,True):0,(False,True):1,(True,False):2,(False,False):3}
            cells[cue][category[q[0]==cue,q[2]==cue]] += 1
    ensure(cells==summary["byHand"] and all(counts[j]==summary["rules"][k]["confusion"]
           for j,k in enumerate(RULES)), "Aggregate mismatch")


def run(tables):
    rows = study.verified(tables)
    first,second = [r for r in rows if r[0]<60],[r for r in rows if r[0]>=60]
    reports = {}
    for label,training,held in (("AtoB",first,second),("BtoA",second,first)):
        predictions = predict(training,held)
        result = summarize(predictions)
        independent(training,predictions,result)
        result["trainingIdentifiers"] = len({r[0] for r in training})
        reports[label] = result
    return dict(schema="cerbro-dreyer-transfer-v1",plan=PLAN,eventsSha256=study.PIN,
                seed=20261221,draws=10000,doi="10.82901/nemar.nm000250",license="CC BY 4.0",
                attribution="Dreyer et al. (2023). NEMAR nm000250. New cue transfer controls.",
                directions=reports)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--bids",type=Path)
    mode.add_argument("--fetch",action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        print(json.dumps(run(study.fetch() if args.fetch else study.local(args.bids)),indent=2,allow_nan=False))
    except Exception:
        sys.exit("Transfer check failed. No recording or event rows were exported.")
