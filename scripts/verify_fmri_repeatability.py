"""Privately compare aggregate session estimates with direct pairwise differences."""
import argparse
import io
import itertools
import json
import math
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat

from connectome_study import SITES, many
from connectome_sessions import session_cohort, validate_sessions
from connectome_fetch import ATLASES, manifest, verified
from fmri_repeatability import PROTOCOL
from physionet_fetch import ensure, private


def _session_index(root, atlas):
    """Build a transient site/person/session key set. Keep all key material local."""
    keys = set()
    with ZipFile(io.BytesIO(verified(root, f"eeg-fmri_connectomes_{atlas}.zip"))) as archive:
        for site, size in SITES.items():
            name = f"eeg-fmri_connectomes_{atlas}_scrubbed_{site}.mat"
            records = loadmat(io.BytesIO(archive.read(name)), simplify_cells=True)["subj"]
            ensure(len(records) == size, "Unexpected acquisition group")
            for person in records:
                sessions = many(person["sess"])
                validate_sessions(sessions)
                for item in sessions:
                    label = item["sess_name"]
                    key = (site, person["name"], None if isinstance(label, np.ndarray) else label)
                    ensure(key not in keys, "Duplicated session")
                    keys.add(key)
    return keys


def matching_sessions(root):
    first = _session_index(root, "desikan")
    second = _session_index(root, "destrieux")
    ensure(len(first) == 121 and first == second and len({k[:2] for k in first}) == 72,
           "Different session sets across atlases")
    return len(first)


def direct(people):
    def mse(x, y):
        return float(np.mean((x-y)**2))

    def mean(items):
        values = list(items)
        return math.fsum(values)/len(values)

    within = mean(mean(mse(a, b) for a, b in itertools.combinations(person, 2)) for person in people)
    between = mean(mean(mse(a, b) for a, b in itertools.product(i, j))
                   for i, j in itertools.combinations(people, 2))
    return within, between, 1-within/between


def verify(root, report):
    atlas = report["atlas"]
    ensure(atlas in ATLASES and report["protocol"] == PROTOCOL and
           report["sourceSha256"] == manifest()[f"eeg-fmri_connectomes_{atlas}.zip"]["sha256"],
           "Source or method mismatch")
    groups, eeg, fmri, total = session_cohort(root, atlas, "full")
    ensure((len(groups), total) == (report["people"], report["sessions"]), "Coverage mismatch")
    delta = []
    for k, site in enumerate(SITES):
        ids = [i for i in range(len(groups)) if groups[i] == k and len(fmri[i]) > 1]
        entry = report["groups"][site]
        ensure(entry["repeatedPeople"] == len(ids) and entry["eligible"] == (len(ids) >= 5)
               and entry["repeatSubsetSessions"] == sum(len(fmri[i]) for i in ids), "Subset mismatch")
        if len(ids) < 5:
            continue
        for key, source in (("fmri", fmri), ("eegImaginaryCoherency", eeg["cohi"])):
            expected = direct([source[i] for i in ids])
            for name, ref in zip(("withinMse", "betweenMse", "contrast"), expected):
                delta.append(abs(ref-entry[key][name]))
    ensure(delta and np.isfinite(delta).all() and max(delta) < 1e-12, "Point estimates disagree")
    return {"atlas": atlas, "checkedGroupEstimates": len(delta), "maxAbsoluteDifference": max(delta)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("aggregate", type=Path)
    parser.add_argument("--match-atlases", action="store_true",
                        help="Verify subject and session correspondence across both full archives")
    args = parser.parse_args()
    ensure(args.aggregate.is_file() and args.aggregate.stat().st_size <= 2**20, "Invalid aggregate")
    root = private(args.root)
    result = verify(root, json.loads(args.aggregate.read_bytes()))
    if args.match_atlases:
        result["matchedSessions"] = matching_sessions(root)
    print(json.dumps(result, allow_nan=False))
