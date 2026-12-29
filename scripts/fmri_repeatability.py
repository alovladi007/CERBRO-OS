"""Within-person and same-site session variability from pinned simultaneous EEG/fMRI connectomes."""
import argparse
import json
from pathlib import Path

import numpy as np
import scipy
from scipy.spatial.distance import cdist

import connectome_fetch as release
from connectome_study import SITES
from connectome_sessions import session_cohort
from physionet_fetch import ensure, private

PROTOCOL = "0cf7e07666a9e7b8609e6ad792002475112ca656"
SEED = 3905103
RESAMPLES = 10_000


def distances(people):
    """Session pair MSE without expanding all edge-by-pair arrays."""
    ensure(len(people) >= 5, "Insufficient repeated participants")
    means, within, variance = [], [], []
    for x in people:
        ensure(x.ndim >= 2 and len(x) >= 2 and x.size <= 10_000_000 and
               x.dtype.kind in "fiu" and np.isfinite(x).all(), "Invalid session block")
        vectors = x.astype(float, copy=False).reshape(len(x), -1)
        mean = vectors.mean(0)
        means.append(mean)
        # Two independent sessions from different people contribute their population variances.
        v = float(np.mean((vectors - mean)**2))
        variance.append(v)
        # Within a person, exclude pairing a session with itself.
        within.append(2*v*len(x)/(len(x)-1))
    means = np.stack(means)
    between = cdist(means, means, "sqeuclidean") / means.shape[1]
    between += np.add.outer(variance, variance)
    np.fill_diagonal(between, 0.)
    ensure(np.isfinite(between).all() and np.isfinite(within).all(), "Nonfinite distance")
    return np.array(within), between


def multiplicities(rng, n, draws):
    ensure(n >= 5 and draws >= 1, "Invalid resampling dimensions")
    p = np.full(n, 1/n)
    result = rng.multinomial(n, p, size=draws)
    degenerate = result.max(1) == n
    while degenerate.any():
        result[degenerate] = rng.multinomial(n, p, size=degenerate.sum())
        degenerate = result.max(1) == n
    return np.vstack([np.ones(n, dtype=int), result])


def errors(people, counts):
    within, between = distances(people)
    ensure(counts.ndim == 2 and counts.shape[1] == len(people) and counts.dtype.kind in "iu"
           and (counts >= 0).all() and np.all(counts.sum(1) == len(people)), "Invalid draw weights")
    # Denominator counts ordered pairs of different original people with multiplicities.
    denom = len(people)**2 - (counts**2).sum(1)
    ensure((denom > 0).all(), "No distinct pairs")
    w = counts @ within / len(people)
    b = ((counts @ between)*counts).sum(1)/denom
    ensure(np.all(b > 0), "Undefined same-site contrast")
    return np.stack((w, b))


def report(estimated):
    within, between = estimated
    contrast = 1 - within/between
    return dict(withinMse=float(within[0]), betweenMse=float(between[0]),
                contrast=float(contrast[0]), conditional95=np.quantile(contrast[1:], [.025, .975]).tolist())


def analyze(root, atlas):
    name = f"eeg-fmri_connectomes_{atlas}.zip"
    groups, eeg, fmri, total = session_cohort(root, atlas, "full")
    rng = np.random.Generator(np.random.PCG64(SEED))
    sites, all_errors = {}, {"fmri": [], "eegImaginaryCoherency": []}
    for number, site in enumerate(SITES):
        ids = np.flatnonzero(groups == number)
        repeated = [i for i in ids if len(fmri[i]) >= 2]
        n = len(repeated)
        entry = dict(people=len(ids), sessions=sum(len(fmri[i]) for i in ids), repeatedPeople=n,
                     repeatSubsetSessions=sum(len(fmri[i]) for i in repeated), eligible=n >= 5)
        sites[site] = entry
        if not entry["eligible"]:
            continue
        counts = multiplicities(rng, n, RESAMPLES)
        for key, source in (("fmri", fmri), ("eegImaginaryCoherency", eeg["cohi"])):
            values = errors([source[i] for i in repeated], counts)
            entry[key] = report(values)
            all_errors[key].append(values)
    combined = {key: report(np.mean(v, axis=0)) for key, v in all_errors.items() if v}
    return dict(protocol=PROTOCOL, atlas=atlas, source="10.5281/zenodo.3905103",
                sourceSha256=release.manifest()[name]["sha256"], sessions=total, people=len(groups),
                numpy=np.__version__, scipy=scipy.__version__, seed=SEED, resamples=RESAMPLES,
                groups=sites, equalEligibleGroupWeights=combined or None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("atlas", choices=release.ATLASES)
    args = parser.parse_args()
    print(json.dumps(analyze(private(args.root), args.atlas), indent=2, sort_keys=True, allow_nan=False))
