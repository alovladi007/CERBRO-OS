"""Paired EEG/fMRI connectomes. Fit and evaluate offline. No row-level output."""
import argparse
from hashlib import sha256
import io
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import scipy
from scipy.io import loadmat

import connectome_fetch as release
from physionet_fetch import ensure, private

PROTOCOL = "941a3f11f60602d56320b1d80a5e1f2e581047fc"
SITES = {"64Ch1_5T": 16, "64Ch3T": 26, "64Ch7T": 9, "256Ch3T": 21}
BANDS = ["delta", "theta", "alpha", "beta", "gamma"]
METHODS = ["cohi", "hilb_Ortho", "hilb_noOrtho"]


def many(item):
    return [item] if isinstance(item, dict) else item


def labels(root):
    with ZipFile(io.BytesIO(release.verified(root, "atlas_labels.zip"))) as z:
        data = loadmat(io.BytesIO(z.read("atlas_labels.mat")), simplify_cells=True)["atlas"]
    result = {a["name"]: [str(label).strip() for label in a["labels"]] for a in data}
    for key, size in release.ATLASES.items():
        ensure(len(set(result[key])) == len(result[key]) == size, "Unexpected atlas labels")
    return result


def vector(x, edges):
    ensure(x.shape == (edges,) and x.dtype.kind == "f" and np.isfinite(x).all()
           and np.ptp(x) > 0, "Invalid edge measurements")
    return x.astype(float)


def validate_sessions(sessions):
    names = [s["sess_name"] for s in sessions]
    # The pinned release uses empty MATLAB arrays for the single acquisition at three sites.
    # These records contribute to coverage only. Never infer identities for repeated sessions.
    if len(names) == 1 and isinstance(names[0], np.ndarray) and names[0].size == 0:
        return
    ensure(len(names) > 0 and all(isinstance(v, str) and v.strip() for v in names)
           and len({v.strip() for v in names}) == len(names), "Unexpected session labels")


def cohort(root, atlas, duration, *, keep_sessions=False):
    suffix = release.DURATIONS[duration]
    n = release.ATLASES[atlas]
    edges = n*(n-1)//2
    raw = release.verified(root, f"eeg-fmri_connectomes_{atlas}{suffix}.zip")
    methods = METHODS if duration == "full" else METHODS[:1]
    groups, x, y = [], {m: [] for m in methods}, []
    participants, seen = set(), set()
    with ZipFile(io.BytesIO(raw)) as bundle:
        ensure(len(bundle.namelist()) == len(SITES), "Unexpected archive contents")
        for s, (site, count) in enumerate(SITES.items()):
            name = f"eeg-fmri_connectomes_{atlas}_scrubbed{suffix}_{site}.mat"
            records = loadmat(io.BytesIO(bundle.read(name)), simplify_cells=True)["subj"]
            ensure(len(records) == count, "Unexpected cohort size")
            for person in records:
                key = (site, person["name"])
                ensure(key not in participants and person["atlas"] == atlas, "Subject or atlas mismatch")
                participants.add(key)
                sessions = many(person["sess"])
                if keep_sessions:
                    validate_sessions(sessions)
                fmri = []
                eeg = {method: [] for method in methods}
                for session in sessions:
                    v = vector(session["fMRI"], edges)
                    fingerprint = sha256(v.tobytes()).digest()
                    ensure(fingerprint not in seen, "Repeated fMRI observation")
                    seen.add(fingerprint)
                    fmri.append(v)
                    measures = many(session["EEG"])
                    ensure(sorted(a["name"] for a in measures) == sorted(methods), "Method mismatch")
                    for measure in measures:
                        bands = measure["bands"]
                        ensure([b["name"] for b in bands] == BANDS, "Frequency mismatch")
                        eeg[measure["name"]].append(np.stack([vector(b["conn"], edges) for b in bands]))
                groups.append(s)
                y.append(np.stack(fmri) if keep_sessions else np.mean(fmri, axis=0))
                for method in methods:
                    x[method].append(np.stack(eeg[method]) if keep_sessions else np.mean(eeg[method], axis=0))
    ensure(len(seen) == (121 if duration == "full" else 72), "Session count mismatch")
    if keep_sessions:
        return np.array(groups), x, y, len(seen)
    return np.array(groups), {k: np.stack(v) for k, v in x.items()}, np.stack(y), len(seen)


def weights(x, held):
    """Prediction is a linear combination of training outputs including the intercept."""
    ensure(x.ndim == 2 and x.shape[1] == held.shape[1] and np.isfinite(x).all()
           and np.isfinite(held).all(), "Invalid features")
    center, scale = x.mean(axis=0), x.std(axis=0)
    scale[scale < 1e-10] = 1
    z, t = (x-center)/scale, (held-center)/scale
    gram = z @ z.T / x.shape[1]
    cross = t @ z.T / x.shape[1]
    w = np.linalg.solve(gram + np.eye(len(x)), cross.T).T
    return w + (1-w.sum(axis=1, keepdims=True))/len(x)


def correlation(a, b):
    u = a - a.mean(axis=-1, keepdims=True)
    v = b - b.mean(axis=-1, keepdims=True)
    norm = np.linalg.norm(u, axis=-1) * np.linalg.norm(v, axis=-1)
    ensure(np.all(norm > 0), "Undefined correlation")
    return (u*v).sum(axis=-1)/norm


def folds(groups, x, y):
    ensure(groups.ndim == 1 and len(groups) == len(x) == len(y) and y.ndim == 2
           and np.isfinite(y).all() and len(np.unique(groups)) >= 2, "Unpaired data")
    result = []
    for site in np.unique(groups):
        a, b = np.flatnonzero(groups != site), np.flatnonzero(groups == site)
        ensure(len(b) >= 2, "Wrong-pair control needs multiple people")
        w = weights(x[a], x[b])
        predicted, mean = w @ y[a], y[a].mean(axis=0)
        test = y[b]
        mse = ((predicted - test)**2).mean(axis=1)
        baseline = ((mean - test)**2).mean(axis=1)
        distances = ((predicted**2).mean(axis=1)[:, None] + (test**2).mean(axis=1)[None, :]
                     - 2*(predicted @ test.T)/y.shape[1])
        wrong = (distances.sum(axis=0) - mse)/(len(b)-1)
        scores = np.column_stack((mse, baseline, wrong, correlation(predicted, test), correlation(mean, test)))
        result.append((a, b, w, scores))
    return result


def summary(row):
    loss, base, wrong, r, r_base = map(float, row)
    ensure(base > 0 and wrong > 0, "Degenerate baseline")
    return dict(mse=loss, baseline=base, gain=1-loss/base, wrong=wrong, pairingGain=1-loss/wrong,
                correlation=r, baselineCorrelation=r_base)


def describe(parts):
    rows = [scores.mean(axis=0) for _, _, _, scores in parts]
    return dict(overall=summary(np.mean(rows, axis=0)), sites=[summary(r) for r in rows])


def intervals(parts):
    rng = np.random.default_rng(2722)
    means = []
    for _, _, _, scores in parts:
        samples = rng.integers(len(scores), size=(10000, len(scores)))
        means.append(scores[samples, :2].mean(axis=1))
    mse, base = np.mean(means, axis=0).T
    return np.quantile(1-mse/base, [.025, .975]).tolist()


def permuted_losses(parts, y, orders):
    """Reassign target rows within site. Evaluate ridge refits using outcome Gram matrices."""
    gram = y @ y.T / y.shape[1]
    result = np.zeros(len(orders))
    for a, b, w, _ in parts:
        # E maps outcomes to prediction errors. tr(EYY'E') = <E'E, YY'>.
        error = np.zeros((len(b), len(y)))
        error[:, a] = w
        error[:, b] = -np.eye(len(b))
        multiplier = error.T @ error / (len(b) * len(parts))
        result += np.einsum("ij,kij->k", multiplier, gram[orders[:, :, None], orders[:, None, :]])
    return result


def null(parts, y, repeats=99999):
    observed = describe(parts)["overall"]
    observed_loss = observed["mse"]
    original = np.arange(len(y))
    ensure(abs(permuted_losses(parts, y, original[None, :])[0]-observed_loss) < 1e-12,
           "Null statistic mismatch")
    rng = np.random.default_rng(2721)
    tail = 0
    for offset in range(0, repeats, 256):
        orders = np.tile(original, (min(256, repeats-offset), 1))
        for _, b, _, _ in parts:
            orders[:, b] = rng.permuted(orders[:, b], axis=1)
        loss = permuted_losses(parts, y, orders)
        tail += int(np.count_nonzero(loss <= observed_loss + 1e-12 * observed["baseline"]))
    return dict(repeats=repeats, tail=tail, p=(1+tail)/(1+repeats), seed=2721)


def equal_centers(groups, matrix):
    return np.mean([matrix[groups == site].mean(axis=0) for site in np.unique(groups)], axis=0)


def analyze(root):
    root = private(root)
    names = labels(root)
    report = {}
    for atlas in release.ATLASES:
        for duration in release.DURATIONS:
            groups, data, y, sessions = cohort(root, atlas, duration)
            result = dict(sessions=sessions, edges=y.shape[1], measures={})
            report[atlas+"-"+duration] = result
            for method, eeg in data.items():
                x = eeg.reshape(len(y), -1)
                forward = folds(groups, x, y)
                result["measures"][method] = dict(forward=describe(forward),
                    reverse=describe(folds(groups, y, x)),
                    bands=[describe(folds(groups, band, y))["overall"] for band in eeg.transpose(1, 0, 2)])
                if (atlas, duration, method) == ("desikan", "full", "cohi"):
                    result.update(bootstrap95=intervals(forward), permutation=null(forward, y))
            if duration == "full":
                result["atlas"] = dict(labels=names[atlas],
                    fmri=equal_centers(groups, y).round(7).tolist(),
                    alpha=equal_centers(groups, data["cohi"][:, 2]).round(7).tolist())
    return dict(schema="cerbro-connectome-v1", protocol=PROTOCOL, files=5, participants=72,
                sites=SITES, bands=BANDS, studies=report,
                sha256={p.name: sha256(p.read_bytes()).hexdigest() for p in
                        [release.LOCK, Path(release.__file__), Path(__file__)]},
                versions=dict(numpy=np.__version__, scipy=scipy.__version__),
                attribution="Wirsich et al. (2020), simultaneous EEG and fMRI connectomes, Zenodo v1. "
                            "New analyses and group averages. NeuroImage 2021, doi:10.1016/j.neuroimage.2021.117864.",
                doi="10.5281/zenodo.3905103", license="CC BY 4.0",
                licenseUrl="https://creativecommons.org/licenses/by/4.0/",
                limitations="Published connectivity estimates. Four cohorts. No clinical or identification use.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    print(json.dumps(analyze(parser.parse_args().root), allow_nan=False, separators=(",", ":")))
