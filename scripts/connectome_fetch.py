"""Pinned Zenodo 3905103 v1 intake for offline paired analysis."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
from urllib.request import build_opener

from graz_fetch import NoRedirect
from physionet_fetch import ensure, private

BASE = "https://zenodo.org/records/3905103/files/"
LOCK = Path(__file__).with_name("connectome.lock.json")
ATLASES = {"desikan": 68, "destrieux": 148}
DURATIONS = {"full": "", "short": "_truncTo5min"}
NAMES = {"atlas_labels.zip"} | {f"eeg-fmri_connectomes_{a}{suffix}.zip"
                                for a in ATLASES for suffix in DURATIONS.values()}


def manifest():
    files = json.loads(LOCK.read_bytes())
    ensure(set(files) == NAMES and all(0 < f["bytes"] <= 161_000_000 for f in files.values()),
           "Unexpected connectome archive list")
    return files


def checked(data, meta):
    ensure(len(data) == meta["bytes"] and sha256(data).hexdigest() == meta["sha256"],
           "Archive verification failed")
    return data


def verified(root, name):
    meta = manifest()[name]
    path = root / name
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size == meta["bytes"],
           "Missing or unsafe archive")
    return checked(path.read_bytes(), meta)


def acquire(root):
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    for i, (name, meta) in enumerate(manifest().items(), 1):
        path = root / name
        if not path.exists() and not path.is_symlink():
            with build_opener(NoRedirect()).open(BASE + name + "?download=1", timeout=240) as r:
                raw = checked(r.read(meta["bytes"] + 1), meta)
            with path.open("xb") as f:
                f.write(raw)
        verified(root, name)
        print(f"{i} of 5 verified", flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    acquire(parser.parse_args().root)
