"""Bounded GigaDB 100295 intake. Retain only the 14 needed channels in private storage."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import tempfile
from time import sleep
from urllib.request import build_opener

import numpy as np
from scipy.io import loadmat

from graz_fetch import NoRedirect
from physionet_fetch import ensure, private

BASE = "https://s3.ap-northeast-1.wasabisys.com/gigadb-datasets/live/pub/10.5524/100001_101000/100295/mat_data/"
LOCK = Path(__file__).with_name("cho-2017.lock.json")
NAMES = [f"s{i:02d}.mat" for i in range(1, 53)]
# C3 FC3 CP3 C1 C5 C4 FC4 CP4 C2 C6, then all four EMG electrodes.
CHANNELS = [12, 9, 17, 11, 13, 49, 44, 54, 48, 50, 64, 65, 66, 67]


def hashes(data):
    h = hashlib.sha256()
    for key, value in sorted(data.items()):
        a = np.ascontiguousarray(value)
        ensure(a.dtype.kind in "fiub", "Non-numeric input")
        h.update(f"{key}|{a.dtype.str}|{a.shape}|".encode())
        h.update(a.tobytes())
    return h.hexdigest()


def reduce_mat(raw):
    eeg = loadmat(io.BytesIO(raw), simplify_cells=True)["eeg"]
    n = eeg["n_imagery_trials"]
    ensure(eeg["srate"] == 512 and list(eeg["frame"]) == [-2000, 5000] and n in (100, 120),
           "Unexpected block timing")
    event = eeg["imagery_event"]
    ensure(event.shape == (3584*n,) and np.isin(event, [0, 1]).all(), "Event shape")
    marker = np.flatnonzero(event)
    ensure(len(marker) == n and abs(marker[0]-1024) <= 1 and (np.diff(marker) == 3584).all(),
           "Event alignment")
    result = dict(marker=marker.astype("<i8"))
    for side, label in enumerate(("left", "right")):
        signal = eeg["imagery_"+label]
        ensure(signal.shape == (68, 3584*n) and signal.dtype.kind == "f", "Sensor dimensions")
        result[label] = signal[CHANNELS]
        flags = eeg["bad_trial_indices"]
        for key in ("voltage", "mi"):
            values = np.atleast_1d(flags["bad_trial_idx_"+key][side])
            ensure(values.ndim == 1 and np.isin(values, np.arange(1, n+1)).all(), "Invalid rejection index")
            result[label+"_"+key] = values.astype("<i8") - 1
    return result


def manifest():
    lock = json.loads(LOCK.read_bytes())
    ensure(sorted(lock) == NAMES and len({v["etag"] for v in lock.values()}) == 52, "Inventory mismatch")
    return lock


def fetch(name, meta):
    ensure(name in NAMES and 0 < meta["size"] <= 250_000_000, "Unrecognized object")
    for attempt in range(3):
        try:
            with build_opener(NoRedirect()).open(BASE + name, timeout=180) as response:
                ensure(response.headers.get("ETag", "").strip('"') == meta["etag"], "Object version changed")
                data = response.read(meta["size"] + 1)
            ensure(len(data) == meta["size"], "Incomplete MAT file")
            return data
        except OSError:
            if attempt == 2:
                raise
            sleep(5*(attempt+1))


def reduce_checked(raw, meta):
    sha = hashlib.sha256(raw).hexdigest()
    ensure(len(raw) == meta["size"] and meta.get("sha256") == sha, "Source fingerprint mismatch")
    reduced = reduce_mat(raw)
    ensure(meta.get("reduced") == hashes(reduced), "Reduced data drift")
    return reduced


def write_cache(root, name, reduced):
    target = root / (name + ".npz")
    with tempfile.NamedTemporaryFile(dir=root, delete=False) as tmp:
        np.savez(tmp, **reduced)
    try:
        os.link(tmp.name, target)
    finally:
        os.unlink(tmp.name)


def read_cache(root, name, meta):
    path = root / (name + ".npz")
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 100_000_000, "Invalid cache")
    with np.load(path, allow_pickle=False) as cache:
        reduced = dict(cache)
    ensure(hashes(reduced) == meta["reduced"], "Cache checksum mismatch")
    return reduced


def acquire(root):
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    for i, (name, meta) in enumerate(manifest().items(), 1):
        ensure("sha256" in meta and "reduced" in meta, "Unpinned release")
        if not (root / (name+".npz")).exists():
            write_cache(root, name, reduce_checked(fetch(name, meta), meta))
        read_cache(root, name, meta)
        print(f"{i} of 52 verified", flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    acquire(parser.parse_args().root)
