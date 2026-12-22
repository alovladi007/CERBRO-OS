"""Re-read pinned raw files with SciPy periodograms and independently replay the primary comparison."""
import argparse
from collections import Counter
import json
from pathlib import Path

import numpy as np
from scipy.io import loadmat
from scipy.signal import periodogram

from graz_b_input import BANDS, manifest, verify, checkpoint, private, ensure


def raw_sessions(root, name, digest):
    verify(root/name, digest)
    expected = checkpoint(root, name, digest, None)["sessions"]
    blocks = loadmat(root/name, simplify_cells=True)["data"]
    ensure(len(expected) == len(blocks), "Session count mismatch")
    sessions = []
    for original, cached in zip(blocks, expected):
        indices = np.flatnonzero(original["artifacts"] == 0)
        starts = original["trial"][indices].astype(int)-1
        y = np.where(original["y"][indices] == 1, -1, 1)
        ensure(np.array_equal(y, [row[0] for row in cached["rows"]]), "Label mismatch")
        for field, offset in enumerate((0, 1000), 1):
            x = original["X"][starts[:, None]+offset+np.arange(500), :3]
            f, density = periodogram(x, fs=250, window="hann", axis=1)
            power = np.stack([density[:, (f >= a) & (f < b)].sum(axis=1)*.5 for a,b in BANDS], axis=1)
            features = np.log10(np.maximum(1e-12, power))
            ensure(np.allclose(features, [row[field] for row in cached["rows"]], atol=1e-10, rtol=0),
                   "Power mismatch")
        sessions.append(np.column_stack([y, features.reshape(len(y), 9)]))
    return sessions


def replay(train, test):
    x, y = train[:, 1:], train[:, 0]
    scale = np.maximum(x.std(axis=0), 1e-10)
    design = np.column_stack([np.ones(len(y)), (x-x.mean(axis=0))/scale])
    w = np.linalg.lstsq(np.r_[design, np.sqrt(10)*np.eye(10)[1:]], np.r_[y, np.zeros(9)], rcond=None)[0]
    scores = w[0]+((test[:, 1:]-x.mean(axis=0))/scale)@w[1:]
    return np.where(scores >= 0, 1, -1)


def audit(root, report):
    index, summary = manifest(), Counter()
    scores, counts = [], np.zeros((2, 4), dtype=int)
    for i in range(1, 10):
        t, e = f"B0{i}T.mat", f"B0{i}E.mat"
        train = raw_sessions(root, t, index[t])
        test = np.vstack(raw_sessions(root, e, index[e]))
        summary.update(files=2, windows=2*(sum(map(len, train))+len(test)), predictions=2*len(test))
        first, second = [replay(np.vstack(train[:n]), test) for n in (2, 3)]
        truth = test[:, 0]
        scores.append([np.mean([(pred[truth == k] == k).mean() for k in (-1, 1)]) for pred in (first, second)])
        for y, a, b in zip(truth, first, second):
            counts[int(y > 0), int(a != y)+2*int(b != y)] += 1
    ref = report["results"]["post"]["full"]["both"]
    ensure(np.array_equal(counts, ref["all"]["cells"]) and
           np.allclose(np.mean(scores, axis=0), [ref[k]["score"] for k in ("screen", "all")],
                       rtol=0, atol=1e-12), "Primary comparison mismatch")
    return dict(summary, verified=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    print(json.dumps(audit(private(args.root), json.loads(args.report.read_bytes()))))
