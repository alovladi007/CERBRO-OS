"""Inspect the frozen 100-fit design on CPU without loading Torch or any held-out data."""
import argparse
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
from zipfile import ZipFile

import numpy as np

from physionet_fetch import PIN, ensure, private

PROTOCOL = "58a79213e8192b7b19ccac95bfa0114fdd422f4c"
SOURCES = ("eeg_encoder.py", "eeg_transfer.py", "physionet_imagery.py", "physionet_baseline.py",
           "physionet_fetch.py")
WINDOWS = ("pre","post")
TENSORS = {"0.weight":(8,1,1,41), "2.weight":(16,1,10,1), "7.weight":(16,1,1,15),
           "8.weight":(16,16,1,1), "14.weight":(1,224), "14.bias":(1,)}
for layer, width in ((1,8), (3,16), (9,16)):
    for key in ("weight", "bias", "running_mean", "running_var"):
        TENSORS[f"{layer}.{key}"] = (width,)
    TENSORS[f"{layer}.num_batches_tracked"] = ()


def identity():
    return dict(protocol=PROTOCOL, torch="2.8.0+cpu", threads=1, source=PIN,
                hashes={name:sha256(Path(__file__).with_name(name).read_bytes()).hexdigest() for name in SOURCES})


def check(path, window, seed, reference):
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 1000000, "Invalid fit file")
    with path.open("rb") as f:
        with ZipFile(f) as z:
            fields = sorted(k+".npy" for k in [*TENSORS, "metadata"])
            ensure(sorted(z.namelist()) == fields and sum(i.file_size for i in z.infolist()) < 1000000,
                   "Unexpected fit contents")
        f.seek(0)
        with np.load(f, allow_pickle=False) as z:
            info = json.loads(str(z["metadata"]))
            ensure(info["identity"] == reference and info["seed"] == seed and info["window"] == window,
                   "Method, seed or window mismatch")
            ensure(type(info["epoch"]) is int and 1 <= info["epoch"] <= 40 and
                   type(info["validation"]) in (int, float) and isfinite(info["validation"]) and
                   info["validation"] >= 0, "Invalid validation result")
            h = sha256()
            for k in sorted(TENSORS):
                a = z[k]
                dtype = "<i8" if k.endswith(".num_batches_tracked") else "<f4"
                ensure(a.dtype.str == dtype and a.shape == TENSORS[k] and np.isfinite(a).all(),
                       "Invalid fit tensor")
                if k.endswith("running_var") or dtype == "<i8":
                    ensure(np.all(a >= 0), "Invalid running statistic")
                h.update(k.encode())
                h.update(a.tobytes())
            ensure(h.hexdigest() == info["digest"], "Checkpoint content changed")
            return h.digest()


def audit(root):
    root = private(root)
    reference = identity()
    counts = dict.fromkeys(WINDOWS, 0)
    seen = set()
    paired = []
    for fold in range(5):
        pairs = 0
        for seed in range(6100+10*fold,6110+10*fold):
            complete = True
            for window in WINDOWS:
                path = root/f"{window}-{seed}.npz"
                if not path.exists() and not path.is_symlink():
                    complete = False
                    continue
                digest = check(path,window,seed,reference)
                ensure(digest not in seen, "Repeated fitted state")
                seen.add(digest)
                counts[window] += 1
            pairs += int(complete)
        paired.append(pairs)
    return dict(schema="cerbro-fit-audit-v1", protocol=PROTOCOL, verified=counts,
                pairedByFold=paired, expected=100, complete=len(seen)==100)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    result = audit(parser.parse_args().root)
    print(json.dumps(result,sort_keys=True,indent=2))
    raise SystemExit(0 if result["complete"] else 1)
