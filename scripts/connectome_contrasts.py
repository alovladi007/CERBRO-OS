"""Score the preregistered EEG/fMRI contrasts offline and emit aggregate evidence only."""
import argparse
from collections import Counter
from contextlib import contextmanager
import gc
from hashlib import md5, sha256
import json
import os
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import scipy
from scipy.io import loadmat

from connectome_fetch import ATLASES, manifest
from connectome_sessions import validate_sessions
from connectome_study import BANDS, METHODS, SITES, many, vector
import contrast_statistics as stats
from physionet_fetch import ensure, private

ROOT = Path(__file__).resolve().parents[1]
PLAN = "docs/CONNECTOME-CONTRASTS-PLAN.md"
PROTOCOL = "be702f0a35293d9096c5936e15a459568f0b69f4"
PLAN_SHA = "ce9a6ba4f5bd743e2b1846fe8d7546c57a5be33ee102833383d3ad57dd6207a6"
LOCK_SHA = "5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c"
REPEAT = "64Ch3T"
SOURCE = ("connectome_contrasts.py", "contrast_statistics.py", "connectome_study.py",
          "connectome_sessions.py", "connectome_fetch.py", "physionet_fetch.py", "graz_fetch.py")
FILES = ("atlas_labels.zip", "eeg-fmri_connectomes_desikan.zip",
         "eeg-fmri_connectomes_destrieux.zip")


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def pins():
    ensure(digest(ROOT/PLAN) == PLAN_SHA, "Frozen contrast plan changed")
    ensure(digest(ROOT/"scripts/connectome.lock.json") == LOCK_SHA, "Source manifest changed")
    inventory = manifest()
    return {name: inventory[name] for name in FILES}


@contextmanager
def archive(path, pin):
    """Check both source commitments before parsing any MAT content. Never extract."""
    ensure(path.is_file() and not path.is_symlink(), "Missing or unsafe input")
    with path.open("rb") as stream:
        ensure(os.fstat(stream.fileno()).st_size == pin["bytes"], "Archive size changed")
        integrity, publisher = sha256(), md5(usedforsecurity=False)
        for block in iter(lambda: stream.read(1024*1024), b""):
            integrity.update(block)
            publisher.update(block)
        ensure(integrity.hexdigest() == pin["sha256"] and publisher.hexdigest() == pin["md5"],
               "Archive digest changed")
        stream.seek(0)
        with ZipFile(stream) as bundle:
            yield bundle


def check_labels(labels, left, right, n):
    half = n//2
    ensure(n % 2 == 0 and len(set(labels)) == len(labels) == n and
           all(label.startswith(left) and len(label) > len(left)
               and labels[i+half] == right+label[len(left):]
               for i, label in enumerate(labels[:half])), "Invalid homologous label order")


def validate_labels(root, pin):
    with archive(root/FILES[0], pin) as bundle:
        with bundle.open("atlas_labels.mat") as stream:
            items = loadmat(stream, simplify_cells=True, variable_names=["atlas"])["atlas"]
    ensure(len(items) == len(ATLASES) and {item["name"] for item in items} == set(ATLASES),
           "Unexpected atlas label sets")
    for item in items:
        atlas = item["name"]
        left, right = ("left_", "right_") if atlas == "desikan" else ("l", "r")
        check_labels([str(label).strip() for label in item["labels"]], left, right, ATLASES[atlas])


def measurements(session, edges, seen):
    target = vector(session["fMRI"], edges)
    fingerprint = sha256(target.tobytes()).digest()
    ensure(fingerprint not in seen, "Repeated fMRI measurement")
    seen.add(fingerprint)
    methods = many(session["EEG"])
    ensure(sorted(m["name"] for m in methods) == sorted(METHODS), "Unexpected EEG methods")
    source = None
    for method in methods:
        bands = method["bands"]
        ensure([b["name"] for b in bands] == BANDS, "Unexpected frequency order")
        for band in bands:
            values = vector(band["conn"], edges)
            if method["name"] == "cohi" and band["name"] == "alpha":
                source = values
    ensure(source is not None, "Missing alpha imaginary coherency")
    return source, target


def read_center(records, site, atlas, destination, seen):
    """Fill the preallocated session block. Identities are used only for private checks."""
    ensure(len(records) == SITES[site], "Unexpected group size")
    names, keys, sizes = set(), [], []
    index = 0
    for person in records:
        name = person["name"]
        ensure(person["atlas"] == atlas and isinstance(name, str) and name.strip()
               and name.strip() not in names, "Invalid participant or atlas")
        names.add(name.strip())
        sessions = many(person["sess"])
        validate_sessions(sessions)
        sizes.append(len(sessions))
        labels = tuple(s["sess_name"].strip() if isinstance(s["sess_name"], str) else None
                       for s in sessions)
        keys.append((site, name, labels))
        for session in sessions:
            ensure(index < len(destination), "Too many sessions")
            destination[index] = measurements(session, destination.shape[-1], seen)
            index += 1
    expected = {2: 3, 3: 23} if site == REPEAT else {1: SITES[site]}
    ensure(Counter(sizes) == expected and index == len(destination), "Session structure changed")
    return keys, sizes


def read_atlas(root, atlas, pin):
    n = ATLASES[atlas]
    scans = np.empty((121, 2, n*(n-1)//2))
    keys, sizes, seen = [], {}, set()
    first = 0
    with archive(root/f"eeg-fmri_connectomes_{atlas}.zip", pin) as bundle:
        members = {site: f"eeg-fmri_connectomes_{atlas}_scrubbed_{site}.mat" for site in SITES}
        ensure(sorted(bundle.namelist()) == sorted(members.values()), "Unexpected archive members")
        for site, member in members.items():
            stop = first+(75 if site == REPEAT else SITES[site])
            with bundle.open(member) as stream:
                records = loadmat(stream, simplify_cells=True, variable_names=["subj"])["subj"]
            identities, sizes[site] = read_center(records, site, atlas, scans[first:stop], seen)
            keys.extend(identities)
            first = stop
            del records
            gc.collect()
    ensure(first == len(seen) == 121 and len(keys) == 72, "Incomplete coverage")
    return keys, sizes, scans


def coverage(sizes):
    rows = {}
    for name, sessions in sizes.items():
        n = len(sessions)
        rows[name] = dict(people=n, sessions=sum(sessions), personPairs=n*(n-1)//2,
                          sessionPairs=sum(k*(k-1)//2 for k in sessions))
    totals = {key: sum(row[key] for row in rows.values()) for key in rows[REPEAT]}
    ensure(totals == dict(people=72, sessions=121, personPairs=691, sessionPairs=72),
           "Unexpected contrast denominators")
    return dict(centers=rows, totals=totals, repeatCenter=REPEAT)


def run(root):
    ensure(not root.is_symlink(), "Use a direct path to private storage")
    root = private(root)
    sources = pins()
    validate_labels(root, sources[FILES[0]])
    results, reference = {}, None
    counts = stats.multiplicities(list(SITES.values()))
    for atlas in ("desikan", "destrieux"):
        keys, sizes, scans = read_atlas(root, atlas, sources[f"eeg-fmri_connectomes_{atlas}.zip"])
        if reference is None:
            reference = keys
        ensure(keys == reference, "Session identities or order differ across atlases")
        results[atlas] = stats.analyze(scans, ATLASES[atlas], sizes, REPEAT, counts,
                                       primary=atlas == "desikan")
        del scans
        gc.collect()
    return dict(schema="cerbro-connectome-contrasts-v1",
                protocolCommit=PROTOCOL, protocolSha256=PLAN_SHA, manifestSha256=LOCK_SHA,
                codeSha256={name: digest(ROOT/"scripts"/name) for name in SOURCE},
                doi="10.5281/zenodo.3905103", attribution="Wirsich et al., Zenodo v1, CC BY 4.0",
                files=sources, numpy=np.__version__, scipy=scipy.__version__,
                primary="desikan/adjusted/pooled/gain",
                bootstrap=dict(seed=stats.BOOTSTRAP_SEED, draws=stats.BOOTSTRAP,
                               unit="person within center", interval="conditional percentile 95%"),
                coverage=coverage(sizes), results=results)


def encode(report, module=False):
    payload = json.dumps(report, indent=2, allow_nan=False)
    if not module:
        return payload
    return ("// Generated by scripts/connectome_contrasts.py · Wirsich et al., Zenodo 3905103 v1, CC BY 4.0.\n"
            "export const CONNECTOME_CONTRASTS = "+payload+";")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--module", action="store_true", help="emit the same JSON as a named ES export")
    args = parser.parse_args()
    print(encode(run(args.root), args.module))
