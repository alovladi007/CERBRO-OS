"""Read separate visits without changing the frozen, person-averaged study."""
from hashlib import sha256
import io
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat

import connectome_fetch as release
from connectome_study import BANDS, METHODS, SITES, many, vector
from physionet_fetch import ensure


def validate_sessions(sessions):
    names = [s["sess_name"] for s in sessions]
    # The pinned release uses empty MATLAB arrays for the single acquisition at three sites.
    # These records contribute to coverage only. Never infer identities for repeated sessions.
    if len(names) == 1 and isinstance(names[0], np.ndarray) and names[0].size == 0:
        return
    ensure(len(names) > 0 and all(isinstance(v, str) and v.strip() for v in names)
           and len({v.strip() for v in names}) == len(names), "Unexpected session labels")


def session_cohort(root, atlas, duration):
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
                y.append(np.stack(fmri))
                for method in methods:
                    x[method].append(np.stack(eeg[method]))
    ensure(len(seen) == (121 if duration == "full" else 72), "Session count mismatch")
    return np.array(groups), x, y, len(seen)
