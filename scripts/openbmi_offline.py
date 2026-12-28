"""Read only locally supplied OpenBMI original MAT files. No downloader."""

import hashlib
from collections import Counter
from pathlib import Path

import numpy as np
from eeg_interventions import CHANNELS, qc, require
from scipy.io import loadmat


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def names():
    return [f"sess{s:02d}_subj{p:02d}_EEG_MI.mat" for p in range(1, 55) for s in (1, 2)]


def files(root):
    root = Path(root)
    found = {}
    for path in root.rglob("*_EEG_MI.mat"):
        require(
            path.is_file()
            and not path.is_symlink()
            and path.resolve().is_relative_to(root.resolve())
            and 0 < path.stat().st_size <= 2**31,
            "unexpected symlink or file",
        )
        require(path.name not in found, "duplicate MAT basename")
        found[path.name] = path
    require(set(found) == set(names()), "requires exactly 108 original MI session files")
    return found


def lock(root):
    found = files(root)
    return {
        name: {"size": found[name].stat().st_size, "sha256": digest(found[name])} for name in names()
    }


def strings(a):
    return [str(np.asarray(c).squeeze().item()).strip() for c in np.ravel(a)]


def extract(block, audit):
    """Offline training-phase recordings ONLY, unfiltered continuous data in µV.
    Existing MOABB reader uses the marker as a direct sample index, and converts
    EEG stored in µV to volts. Here we retain µV. Confirm against source notes."""
    require(float(block["fs"]) == 1000, "unexpected OpenBMI rate")
    chan = [c.upper() for c in strings(block["chan"])]
    require(
        len(chan) == 62 and len(set(chan)) == 62 and set(CHANNELS) <= set(chan), "unsupported montage"
    )
    x = np.asarray(block["x"])
    require(x.ndim == 2 and x.shape[1] == 62 and x.dtype.kind in "fiu", "unsupported continuous EEG")
    classes = np.asarray(block["class"], dtype=object)
    require(classes.shape == (2, 2), "unsupported class mapping")
    mapping = {
        str(np.asarray(c).squeeze().item()).lower().strip(): float(np.asarray(v).squeeze().item())
        for v, c in classes
    }
    require(mapping == {"left": 2, "right": 1}, "class mapping differs from documented OpenBMI coding")
    t = np.asarray(block["t"]).ravel()
    y = np.asarray(block["y_dec"]).ravel()
    require(
        t.shape == y.shape == (100,)
        and np.isfinite(t).all()
        and np.all(t == np.round(t))
        and Counter(y) == {1: 50, 2: 50},
        "unexpected event inventory",
    )
    require((t >= 0).all() and (t < len(x)).all(), "event outside recording")
    t = t.astype(int)
    require(np.all(np.diff(t) >= 7000), "unexpected cue timing")
    picks = [chan.index(c) for c in CHANNELS]
    rows = []
    for at, side in zip(t, y, strict=True):
        audit["hand"] += 1
        if at - 2250 < 0 or at + 2750 > len(x):
            audit["timing"] += 1
            continue
        pre = x[at - 2250 : at - 250, picks].T.astype(float)
        post = x[at + 750 : at + 2750, picks].T.astype(float)
        if not (np.isfinite(pre).all() and np.isfinite(post).all()):
            audit["nonfinite"] += 1
            continue
        if not qc(pre, post):
            audit["amplitude"] += 1
            continue
        rows.append(dict(label=-1 if side == 2 else 1, before=pre, after=post))
    return rows


def groups(root, expected, audit):
    found = files(root)
    require(set(expected) == set(found), "fresh file manifest mismatch")
    require(len({m["sha256"] for m in expected.values()}) == 108, "duplicate file payload")
    for p in range(1, 55):
        person = []
        eligible = True
        for s in (1, 2):
            name = f"sess{s:02d}_subj{p:02d}_EEG_MI.mat"
            file = found[name]
            meta = expected[name]
            require(
                file.stat().st_size == meta["size"] and digest(file) == meta["sha256"],
                "fresh input changed",
            )
            block = loadmat(file, variable_names=["EEG_MI_train"], simplify_cells=True)["EEG_MI_train"]
            require(digest(file) == meta["sha256"], "input changed while reading")
            rows = extract(block, audit)
            if min(sum(r["label"] == i for r in rows) for i in (-1, 1)) < 20:
                eligible = False
            person += rows
            del block, rows
        if eligible:
            yield person
        else:
            audit["participants_excluded"] += 1
            audit["trials_excluded_eligibility"] += len(person)
