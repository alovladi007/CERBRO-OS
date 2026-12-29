"""Replay a fixed calibration rule on a withheld session of the published 64-channel 3 T group."""
import argparse
import gc
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import scipy
from scipy.io import loadmat

from connectome_fetch import ATLASES, manifest
from connectome_study import BANDS, METHODS, SITES, many, vector
from connectome_sessions import validate_sessions
from physionet_fetch import ensure, private

PROTOCOL = "e9dab37f1ea0c6d6ce12cdf2f20e2125de2e8eef"
PLAN_SHA256 = "f029ed62e4134440b53ee4d7154980d4e85ec5675e6f5ec960f109020464a008"
SITE = "64Ch3T"
SEED = 3905106
DRAWS = 10000
MODELS = ("history","recent","peers","combined")
ROOT = Path(__file__).resolve().parents[1]


def stream_hash(stream):
    digest = sha256()
    for block in iter(lambda: stream.read(1024*1024), b""):
        digest.update(block)
    return digest.hexdigest()


def load_group(root, atlas):
    name = f"eeg-fmri_connectomes_{atlas}.zip"
    pin = manifest()[name]
    path = root/name
    ensure(not path.is_symlink() and path.is_file() and path.stat().st_size == pin["bytes"],
           "Missing or inconsistent archive")
    with path.open("rb") as raw:
        ensure(stream_hash(raw) == pin["sha256"], "Unexpected archive digest")
        raw.seek(0)
        with ZipFile(raw) as bundle:
            prefix = f"eeg-fmri_connectomes_{atlas}_scrubbed_"
            expected = {prefix+s+".mat" for s in SITES}
            ensure(len(bundle.namelist()) == len(expected) and set(bundle.namelist()) == expected,
                   "Unexpected archive contents")
            # Stream just the repeated group. Avoid holding the whole zip and decompressed MAT in memory.
            with bundle.open(prefix+SITE+".mat") as stream:
                people = loadmat(stream,simplify_cells=True,variable_names=["subj"])["subj"]
    ensure(len(people) == SITES[SITE] == 26, "Unexpected acquisition group")
    regions = ATLASES[atlas]
    edges = regions*(regions-1)//2
    ids, sessions, seen = set(), [], set()
    fmri, eeg = [], []
    for item in people:
        key = item["name"]
        ensure(item["atlas"] == atlas and isinstance(key,str) and key.strip() and key.strip() not in ids,
               "Invalid or duplicate person or wrong atlas")
        ids.add(key.strip())
        blocks = many(item["sess"])
        ensure(len(blocks) >= 2, "Missing repeat")
        validate_sessions(blocks)
        sessions.append((key,tuple(b["sess_name"] for b in blocks)))
        x, y = [], []
        for b in blocks:
            target = vector(b["fMRI"],edges)
            digest = sha256(target.tobytes()).digest()
            ensure(digest not in seen, "Duplicate fMRI vector")
            seen.add(digest)
            measures = many(b["EEG"])
            ensure(sorted(m["name"] for m in measures)==sorted(METHODS), "EEG method mismatch")
            bands = next(m["bands"] for m in measures if m["name"]=="cohi")
            ensure([row["name"] for row in bands]==BANDS,"EEG band mismatch")
            x.append(np.concatenate([vector(row["conn"],edges) for row in bands]))
            y.append(target)
        fmri.append(np.stack(y))
        eeg.append(np.stack(x))
    ensure(len(seen)==75, "Wrong number of sessions")
    return sessions, dict(fmri=fmri,eeg=eeg), pin["sha256"]


def forecasts(histories):
    """Accept calibration vectors only. All final entries must be removed upstream."""
    ensure(len(histories)>=2, "No peer reference")
    shape = histories[0].shape
    ensure(all(h.ndim==2 and len(h)>0 and h.shape[1:]==shape[1:] and h.shape[1]>0
               and h.dtype.kind in "fiu" and np.isfinite(h).all() for h in histories),
           "Invalid calibration array")
    count = np.array([len(h) for h in histories])[:,None]
    first = np.stack([h[0] for h in histories]).astype(float, copy=False)
    history = np.stack([np.mean(h,axis=0,dtype=float) for h in histories])
    recent = np.stack([h[-1] for h in histories]).astype(float, copy=False)
    # Direct exclusion also avoids cancellation from adding then subtracting the
    # person's own measurement when its scale differs sharply from their peers.
    indices = np.arange(len(first))
    peers = np.stack([first[indices!=i].mean(axis=0) for i in indices])
    return dict(history=history,recent=recent,peers=peers,combined=(history*count+peers)/(count+1))


def partition(data, reverse=False):
    ordered = [x[::-1] if reverse else x for x in data]
    ensure(len(ordered)>=2 and all(x.ndim==2 and len(x)>=2 for x in ordered), "Repeated scans required")
    # Form every prediction before presenting the withheld matrix to the scorer.
    estimates = forecasts([x[:-1] for x in ordered])
    held = np.stack([x[-1] for x in ordered])
    ensure(np.isfinite(held).all(), "Invalid held-out scan")
    return estimates,held


def person_errors(estimates, target):
    ensure(tuple(estimates)==MODELS and target.ndim==2 and np.isfinite(target).all() and
           all(v.shape==target.shape and np.isfinite(v).all() for v in estimates.values()),
           "Unpaired targets")
    losses = np.column_stack([np.mean((estimates[key]-target)**2,axis=1) for key in MODELS])
    ensure(np.isfinite(losses).all(), "Nonfinite prediction loss")
    return losses


def summarize(estimates, target, draws):
    losses = person_errors(estimates,target)
    n = len(losses)
    ensure(draws.ndim==2 and draws.shape[1]==n and len(draws)>0 and draws.dtype.kind in "iu" and
           draws.min()>=0 and draws.max()<n, "Invalid participant draws")
    point = losses.mean(axis=0)
    samples = losses[draws].mean(axis=1)
    ensure(np.all(point[:-1]>0) and np.all(samples[:,:-1]>0), "Undefined baseline ratio")
    gains = {}
    for j,key in enumerate(MODELS[:-1]):
        bootstrap = 1-samples[:,-1]/samples[:,j]
        gains[key] = dict(gain=float(1-point[-1]/point[j]),
                          conditional95=np.quantile(bootstrap,[.025,.975],method="linear").tolist())
    change = losses[:,-1] - losses[:,0]
    epsilon = 1e-12*point[0]
    drift = target.mean(axis=1)-estimates["history"].mean(axis=1)
    return dict(mse={k:float(point[i]) for i,k in enumerate(MODELS)},vs=gains,
                comparedWithHistory=dict(lower=int(np.sum(change < -epsilon)),
                                         tied=int(np.sum(np.abs(change)<=epsilon)),
                                         higher=int(np.sum(change > epsilon))),
                meanShift=float(np.mean(drift)),meanAbsoluteShift=float(np.mean(np.abs(drift))))


def analyze(data,draws):
    estimates,target = partition(data)
    result = {"forward":summarize(estimates,target,draws)}
    for key,scale in (("scaleDown",0.90),("scaleUp",1.10)):
        result[key] = summarize(estimates,target*scale,draws)
    del estimates,target
    reverse,held = partition(data,reverse=True)
    result["reverse"] = summarize(reverse,held,draws)
    return result


def run(root):
    ensure(sha256((ROOT/"docs/STATE-REPLAY-PLAN.md").read_bytes()).hexdigest()==PLAN_SHA256,
           "Frozen protocol changed")
    rng = np.random.Generator(np.random.PCG64(SEED))
    draws = rng.integers(0,26,size=(DRAWS,26))
    source,results,participants = {},{},None
    for atlas in ("desikan","destrieux"):
        identities,modalities,digest = load_group(root,atlas)
        if participants is None:
            participants=identities
        ensure(identities == participants, "Person or session order differs between atlases")
        source[atlas]=digest
        gc.collect()
        results[atlas]={mode:analyze(data,draws) for mode,data in modalities.items()}
        del modalities
        gc.collect()
    return dict(schema="cerbro-state-replay-v1",protocolCommit=PROTOCOL,protocolSha256=PLAN_SHA256,
                runnerSha256=sha256(Path(__file__).read_bytes()).hexdigest(), sourceSha256=source,
                doi="10.5281/zenodo.3905103",attribution="Wirsich et al., Zenodo v1, CC BY 4.0",
                numpy=np.__version__,scipy=scipy.__version__,site=SITE,people=26,sessions=75,
                calibrationSessions=49,withheldSessions=26,seed=SEED,resamples=DRAWS,
                order="Release array order. Acquisition times and elapsed intervals unverified.",
                primary="desikan/fmri/forward/vs/history",results=results)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root",type=Path)
    parser.add_argument("--module",action="store_true")
    args=parser.parse_args()
    report=run(private(args.root))
    encoded=json.dumps(report,indent=2,allow_nan=False)
    if args.module:
        print("// Generated by scripts/state_replay.py · Wirsich et al., Zenodo 3905103 v1, CC BY 4.0.")
        print("export const STATE_REPLAY = "+encoded+";")
    else:
        print(encoded)
