"""Paired linear sleep control, using two independently accumulated training designs."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

import numpy as np

from physionet_fetch import ensure, private
import sleep_overlap as paired
from sleep_replay import LOCK, release, scores
import verify_sleep_overlap as cross

PLAN = "6e7c2a53bf95fabc8c7da67ff9d9a997cce20ab7"
GROUPS = {"eeg": slice(0,24), "eog": slice(24,36), "combined": slice(0,36),
          "progress": slice(36,37)}


def nights(root, reference):
    """Every pass must reproduce the original feature commitment before results can leave."""
    index = root/"index"
    ensure(not index.is_symlink() and index.is_file() and index.stat().st_size < 100000,
           "Invalid sleep index")
    pairs = release.inventory(index.read_bytes())
    people = sorted({k[:5] for k in pairs}, key=lambda k:sha256(("cerbro-sleep-v1|"+k).encode()).digest())
    ensure(len(pairs)==153 and len(people)==78, "Incomplete cohort")
    digest = sha256()
    for key, spec in pairs.items():
        file = release.cache_path(root, spec)
        ensure(not file.is_symlink() and file.is_file() and file.stat().st_size < 2000000, "Invalid cache")
        with np.load(file, allow_pickle=False) as data:
            x,y,p,mask,audit = [np.ascontiguousarray(data[k]) for k in ("x","y","progress","window","audit")]
        for k,v in zip(("x","y","progress","window","audit"),(x,y,p,mask,audit)):
            digest.update(f"{k}|{v.shape}|{v.dtype.str}|".encode())
            digest.update(v.tobytes())
        n = len(y)
        ensure(y.shape == p.shape == mask.shape == (n,) and x.shape == (n,3,12) and
               mask.dtype == bool and np.isin(y,range(5)).all() and not y[~mask].any() and
               np.isfinite(x).all() and np.isfinite(p).all(), "Inconsistent sleep features")
        yield people.index(key[:5]), np.column_stack((x.reshape(n,36),p)), y.astype(int), mask
    ensure(digest.hexdigest() == reference["featuresSha256"] == LOCK.read_text().strip(),
           "Ordered features changed")


def train_statistics(iterator):
    # The last column holds the intercept. Keep all five training partitions separate.
    gram = np.zeros((5,5,38,38))
    triangular = np.zeros_like(gram)
    for person, x, y, _ in iterator:
        fold = person%5
        a = np.column_stack([x, np.ones(len(x))])
        for stage in range(5):
            part = a[y==stage]
            gram[fold,stage] += part.T@part
            triangular[fold,stage] = np.linalg.qr(np.vstack([triangular[fold,stage],part]),mode="r")
    ensure(np.all(gram[:,:,-1,-1]>0), "Absent fold or stage")
    return gram,triangular


def fit(gram, triangular, held, columns):
    """Solve normal equations and a separate augmented QR problem without any held data."""
    use = np.arange(5)!=held
    g = gram[use].sum(axis=0)
    weights = g[:,-1,-1]
    weighted = g/(5*weights[:,None,None])
    pooled = weighted.sum(axis=0)
    mu = pooled[columns,-1]
    cov = pooled[columns,columns]-np.outer(mu,mu)
    sd = np.sqrt(np.maximum(0,cov.diagonal()))
    sd[sd<1e-12] = 1
    standardized = cov/np.outer(sd,sd)
    target = (weighted[:,columns,-1].T-mu[:,None]/5)/sd[:,None]
    slopes = np.linalg.solve(standardized+.01*np.eye(len(mu)),target)/sd[:,None]
    primary = np.vstack([slopes,np.full(5,.2)-mu@slopes])

    pieces, outcomes = [], []
    for k in range(5):
        block = np.vstack(triangular[use,k])
        ones = block[:,-1:]
        factor = np.sqrt(5)*np.linalg.norm(ones)
        pieces.append(np.column_stack([block[:,columns],ones])/factor)
        outcomes.append(ones*np.eye(5)[k]/factor)
    design = np.vstack(pieces)
    center = design[:,-1]@design[:,:-1]
    centered = design[:,:-1]-design[:,-1:]*center
    scale = np.linalg.norm(centered,axis=0)
    scale[scale<1e-12] = 1
    penalty = np.column_stack([.1*np.diag(scale),np.zeros(len(scale))])
    alternative = np.linalg.lstsq(np.vstack([design,penalty]),
        np.vstack([*outcomes,np.zeros((len(scale),5))]),rcond=None)[0]
    return primary,alternative


def predict(x, models):
    design = np.column_stack([x,np.ones(len(x))])
    a,b = [design@w for w in models]
    ensure(np.isfinite(a).all() and np.allclose(a,b,atol=1e-8,rtol=0) and
           np.array_equal(a.argmax(axis=1), b.argmax(axis=1)), "Linear prediction mismatch")
    return a.argmax(axis=1)


def evaluate(iterator, models, reference, *, observe=None):
    matrices = {s:{k:np.zeros((78,5,5),dtype=np.int64) for k in GROUPS}
                for s in ("full","sleepContext")}
    joint = {s:np.zeros((78,5,16),dtype=np.int64) for s in matrices}
    independent = {s:{b+"-"+a:np.zeros((78,5,4),dtype=np.int64) for a,b in paired.PAIRS}
                   for s in ("full","sleepContext","outside")}
    for person,x,y,context in iterator:
        predictions = {name:predict(x[:,columns],models[person%5][name])
                       for name,columns in GROUPS.items()}
        bits = np.zeros(len(y),dtype=int)
        for j,(name,pred) in enumerate(predictions.items()):
            bits += (y==pred).astype(int)*(1<<j)
            for s,take in (("full",slice(None)),("sleepContext",context)):
                np.add.at(matrices[s][name][person],(y[take],pred[take]),1)
        for s,take in (("full",slice(None)),("sleepContext",context)):
            np.add.at(joint[s][person],(y[take],bits[take]),1)
        direct = cross.independent_counts(y,predictions,np.full(len(y),person),context)
        for s,tab in direct.items():
            for name,table in tab.items():
                independent[s][name] += table

    folds = [dict(epochs=int(matrices["full"]["eeg"][f::5].sum()),people=len(range(f,78,5))) for f in range(5)]
    ensure(folds == reference["folds"], "Partition drift")
    results = {}
    for s,table in paired.validate(matrices,joint).items():
        pairs = {}
        for a,b in paired.PAIRS:
            name = b+"-"+a
            counts = paired.collapse(table,a,b)
            ensure(np.array_equal(counts,independent[s][name]), "Count mismatch")
            pairs[name] = paired.estimate(counts)
            cross.check(pairs[name],cross.direct_rates(independent[s][name]))
        results[s] = dict(pairs=pairs)
        if s in matrices:
            models_out = {}
            for name, by_person in matrices[s].items():
                matrix = by_person.sum(axis=0)
                orig = reference[s]["models"][name]["confusion"]
                ensure(np.array_equal(matrix.sum(axis=1),np.sum(orig,axis=1)), "Label margins changed")
                models_out[name] = dict(confusion=matrix.tolist(),**{k:float(v) for k,v in scores(matrix).items()})
            results[s]["models"] = models_out
    if observe is not None:
        observe(matrices, independent)
    return results


def run(root, *, observe=None):
    root = private(root)
    ref = paired.published()
    ensure(ref["protocol"] == release.PROTOCOL and ref["indexSha256"] == release.INDEX and
           ref["sha256"][Path(release.__file__).name] == sha256(Path(release.__file__).read_bytes()).hexdigest(),
           "Wrong original study")
    g,r = train_statistics(nights(root,ref))
    models = [{k:fit(g,r,f,columns) for k,columns in GROUPS.items()} for f in range(5)]
    return dict(schema="cerbro-linear-sleep-v1", plan=PLAN, featuresSha256=ref["featuresSha256"],
                stages=ref["stages"], attribution=ref["attribution"], doi=ref["doi"], license=ref["license"],
                bootstrap=dict(seed=818,draws=10000,unit="participant"),
                scopes=evaluate(nights(root,ref),models,ref,observe=observe))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache",type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.cache), allow_nan=False,indent=2))
    except Exception:
        sys.exit("No linear result. Verify the sleep feature cache and numerical checks.")
