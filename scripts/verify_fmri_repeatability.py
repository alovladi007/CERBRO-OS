"""Privately compare aggregate session estimates with direct pairwise differences."""
import argparse
import itertools
import json
import math
from pathlib import Path

import numpy as np

from connectome_study import SITES, cohort
from connectome_fetch import ATLASES, manifest
from fmri_repeatability import PROTOCOL
from physionet_fetch import ensure, private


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
    groups, eeg, fmri, total = cohort(root, atlas, "full", keep_sessions=True)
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
    args = parser.parse_args()
    ensure(args.aggregate.is_file() and args.aggregate.stat().st_size <= 2**20, "Invalid aggregate")
    print(json.dumps(verify(private(args.root), json.loads(args.aggregate.read_bytes())), allow_nan=False))
