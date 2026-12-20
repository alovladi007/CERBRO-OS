"""Aggregate center maps on pinned inputs and verify all correlations offline."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat

import connectome_study as study
from connectome_study import release
from physionet_fetch import ensure, private
from verify_atlas_alignment import read

PLAN = "2c8c24d00a2202af47850e20b46aa41724bf9cd8"
CHECK = Path(__file__).with_name("atlas_center_check.mjs")


def verified_stream(path, meta):
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size == meta["bytes"],
           "Missing or unsafe archive")
    stream = path.open("rb")
    try:
        digest = sha256()
        for block in iter(lambda: stream.read(131072), b""):
            digest.update(block)
        ensure(digest.hexdigest() == meta["sha256"], "Archive mismatch")
        stream.seek(0)
        return stream
    except BaseException:
        stream.close()
        raise


def center(records, count, atlas, site, methods, edges, people, seen):
    ensure(len(records) == count, "Unexpected center size")
    rows = []
    for person in records:
        key = (site, person["name"])
        ensure(key not in people and person["atlas"] == atlas, "Participant or atlas drift")
        people.add(key)
        pairs = []
        for session in study.many(person["sess"]):
            fmri = study.vector(session["fMRI"], edges)
            fingerprint = sha256(fmri.tobytes()).digest()
            ensure(fingerprint not in seen, "Repeated observation")
            seen.add(fingerprint)
            measures = study.many(session["EEG"])
            ensure(sorted(m["name"] for m in measures) == sorted(methods), "Missing EEG method")
            for m in measures:
                ensure([b["name"] for b in m["bands"]] == study.BANDS, "Band mismatch")
                for b in m["bands"]:
                    values = study.vector(b["conn"], edges)
                    if m["name"] == "cohi" and b["name"] == "alpha":
                        pairs.append((values, fmri))
        ensure(len(pairs) > 0, "Missing sessions")
        rows.append(np.mean(pairs, axis=0))
    return np.mean(rows, axis=0)


def maps(root, atlas, duration):
    suffix = release.DURATIONS[duration]
    n = release.ATLASES[atlas]
    name = f"eeg-fmri_connectomes_{atlas}{suffix}.zip"
    methods = study.METHODS if duration == "full" else study.METHODS[:1]
    people, seen, results = set(), set(), []
    with verified_stream(root/name, release.manifest()[name]) as stream, ZipFile(stream) as bundle:
        ensure(len(bundle.namelist()) == 4, "Unexpected archive contents")
        for site, count in study.SITES.items():
            member = f"eeg-fmri_connectomes_{atlas}_scrubbed{suffix}_{site}.mat"
            with bundle.open(member) as file:
                records = loadmat(file, simplify_cells=True)["subj"]
            results.append(center(records, count, atlas, site, methods, n*(n-1)//2, people, seen))
            del records
    ensure(len(people) == 72 and len(seen) == (121 if duration == "full" else 72),
           "Incomplete study")
    return np.stack(results).transpose(1, 0, 2), people


def project(values, n):
    """Joint least squares on all center maps, including the held-center complements."""
    ensure(type(n) is int and 6 <= n <= 256 and n%2 == 0 and
           values.shape == (2, 4, n*(n-1)//2) and np.isfinite(values).all(), "Invalid center maps")
    i, j = np.triu_indices(n, 1)
    kind = np.select([j < n//2, i >= n//2, j-i == n//2], [0, 1, 2], default=3)
    design = np.column_stack([np.eye(4)[kind], np.eye(n)[i]+np.eye(n)[j]])
    others = (values.sum(axis=1, keepdims=True)-values)/3
    y = np.concatenate([values, others], axis=1).reshape(16, -1).T
    fit, _, rank, _ = np.linalg.lstsq(design, y, rcond=1e-12)
    ensure(rank == n+2, "Incorrect projection rank")
    residual = y-design@fit
    ensure(np.max(abs(design.T@residual)) < 2e-9, "Invalid projection")
    result = {}
    for method, x in (("raw", y-y.mean(axis=0)), ("adjusted", residual)):
        norms = np.linalg.norm(x, axis=0)
        ensure(np.all(norms > 1e-12), "Degenerate center map")
        result[method] = (x/norms).T.reshape(2, 8, -1)
    return result


def describe(projected):
    a, b = projected
    matrix = a[:4]@b[:4].T
    off = ~np.eye(4, dtype=bool)
    omitted = []
    for j in range(4):
        keep = np.arange(4) != j
        remaining = matrix[off & np.outer(keep, keep)]
        ensure(len(remaining) == 6, "Invalid omission")
        omitted.append(remaining.mean())

    def summary(x):
        return dict(mean=float(x.mean()), limits=[float(x.min()), float(x.max())])

    return dict(same=summary(matrix.diagonal()), different=summary(matrix[off]),
                omissionRange=[float(min(omitted)), float(max(omitted))],
                heldEEG=np.sum(a[:4]*b[4:], axis=1).tolist(),
                heldFMRI=np.sum(b[:4]*a[4:], axis=1).tolist(),
                matrix=matrix.tolist())


def analyze(values, n):
    projected = project(values, n)
    reports = {k: describe(v) for k, v in projected.items()}
    # Only center averages and their normalized projections enter this local pipe.
    packet = dict(n=n, maps=values.tolist(), reports=reports,
                  projections={k: v.tolist() for k, v in projected.items()})
    check = subprocess.run(["node", str(CHECK)], input=json.dumps(packet, allow_nan=False),
                           capture_output=True, text=True, timeout=120)
    ensure(check.returncode == 0 and check.stdout.strip() == "verified", "Independent check failed")
    return reports


def run(root):
    root = private(root)
    original = read("connectome-evidence.mjs")
    pinned = [release.LOCK, Path(release.__file__), Path(study.__file__)]
    ensure(original["sha256"] == {p.name: sha256(p.read_bytes()).hexdigest() for p in pinned} and
           original["sites"] == study.SITES and original["protocol"] == study.PROTOCOL,
           "Original study changed")
    labels = study.labels(root)
    cohort = None
    studies = {}
    for atlas, n in release.ATLASES.items():
        for duration in release.DURATIONS:
            key = atlas+"-"+duration
            values, people = maps(root, atlas, duration)
            if cohort is None:
                cohort = people
            ensure(people == cohort, "Participant set drift")
            if duration == "full":
                ref = original["studies"][key]["atlas"]
                ensure(ref["labels"] == labels[atlas] and all(
                    np.array_equal(values[k].mean(axis=0).round(7), ref[field])
                    for k, field in enumerate(("alpha", "fmri"))), "Original group mean changed")
            studies[key] = analyze(values, n)
    return dict(plan=PLAN, sites=list(study.SITES), studies=studies,
                attribution=original["attribution"], doi=original["doi"], license=original["license"])


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.source), allow_nan=False))
    except Exception:
        sys.exit("Center analysis stopped. Verify input archives and both offline implementations.")
