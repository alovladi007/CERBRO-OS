"""Verify interrupted CPU fits and optionally assemble a new private recovery directory."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import numpy as np

import eeg_fit_audit as fits
import eeg_training_cache as cache
from physionet_fetch import ensure, private


def checksum(arrays):
    h = sha256()
    for key, a in sorted(arrays.items()):
        h.update(f"{key}|{a.shape}|{a.dtype.str}|".encode())
        h.update(a.tobytes())
    return h.hexdigest()


def tags(arrays):
    resume = sha256(Path(__file__).with_name("eeg_encoder_resume.py").read_bytes()).hexdigest()
    return {window: dict(identity=fits.identity(), epochs=40, window=window, resume=resume,
                         data=checksum(dict(x=arrays[window], y=arrays["y"], ids=arrays["ids"])))
            for window in fits.WINDOWS}


def layout():
    fields = {"epoch": ("<i8", ()), "chosen": ("<i8", ()), "best": ("<f8", ()),
              "rng": ("|u1", (5056,)), "checksum": ("<U64", ())}
    for key, shape in fits.TENSORS.items():
        for prefix in ("best.", "now."):
            fields[prefix+key] = ("<i8" if key.endswith("tracked") else "<f4", shape)
    # AdamW uses parameter registration order, excluding batch normalization buffers.
    params = sorted((k for k in fits.TENSORS if k.endswith((".weight", ".bias"))),
                    key=lambda k: (int(k.split(".")[0]), k.endswith(".bias")))
    for i, key in enumerate(params):
        fields[f"opt.{i}.step"] = ("<f4", ())
        for name in ("exp_avg", "exp_avg_sq"):
            fields[f"opt.{i}.{name}"] = ("<f4", fits.TENSORS[key])
    return fields


def partial(raw, tag):
    expected = json.dumps(tag, sort_keys=True)
    fields = dict(layout(), tag=(np.array(expected).dtype.str, ()))
    with ZipFile(BytesIO(raw)) as z:
        ensure(sorted(z.namelist()) == sorted(k+".npy" for k in fields)
               and sum(i.file_size for i in z.infolist()) < 1000000, "Invalid epoch archive")
    with np.load(BytesIO(raw), allow_pickle=False) as z:
        data = dict(z)
    for key, (dtype, shape) in fields.items():
        a = data[key]
        ensure(a.shape == shape and a.dtype.str == dtype and
               (a.dtype.kind == "U" or np.isfinite(a).all()), "Invalid epoch tensor")
        if key.endswith(("running_var", "exp_avg_sq")):
            ensure(np.all(a >= 0), "Negative variance")
    digest = str(data.pop("checksum"))
    ensure(checksum(data) == digest and str(data["tag"]) == expected, "Epoch identity or content mismatch")
    epoch, chosen = int(data["epoch"]), int(data["chosen"])
    ensure(1 <= chosen <= epoch <= 40 and data["best"] >= 0, "Invalid epoch selection")
    # Every frozen training fold has 34 batches, including the short final batch.
    for key, value in data.items():
        if key.endswith(("num_batches_tracked", ".step")):
            ensure(value == 34 * (chosen if key.startswith("best.") else epoch),
                   "Epoch and update counts disagree")
        if chosen == epoch and key.startswith("now."):
            ensure(np.array_equal(value, data["best."+key[4:]]), "Best state mismatch")
    return epoch, digest


def read(path):
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 1000000,
           "Unsafe recovery source")
    return path.read_bytes()


def collect(roots, training_cache, output=None):
    roots = [private(root) for root in roots]
    ensure(roots, "No input directories")
    report = fits.audit(*roots)
    references = tags(cache.load(training_cache))
    files, resumed = {}, 0
    for seed in range(6100, 6150):
        for window in fits.WINDOWS:
            name = f"{window}-{seed}.npz"
            complete = [root/name for root in roots if (root/name).exists()]
            if complete:
                files[name] = read(complete[0])
                continue
            name = f"{window}-{seed}.epoch.npz"
            candidates = {}
            for root in roots:
                path = root/name
                if not path.exists() and not path.is_symlink():
                    continue
                raw = read(path)
                epoch, digest = partial(raw, dict(references[window], seed=seed))
                ensure(epoch not in candidates or candidates[epoch][0] == digest,
                       "Conflicting states for the same epoch")
                candidates[epoch] = (digest, raw)
            if candidates:
                latest = max(candidates)
                files[name] = candidates[latest][1]
                resumed += latest
    count = sum(report["verified"].values())
    pending = sum(name.endswith(".epoch.npz") for name in files)
    ensure(len(files) == count+pending and fits.audit(*roots) == report, "Inventory changed, retry")
    if output is not None:
        parent = private(output.parent)
        ensure(not output.exists() and not output.is_symlink(), "Choose a new recovery directory")
        with TemporaryDirectory(dir=parent) as tmp:
            stage = Path(tmp)/"fits"
            stage.mkdir(mode=0o700)
            for name, raw in files.items():
                (stage/name).write_bytes(raw)
            ensure(fits.audit(stage) == report, "Staged inventory mismatch")
            ensure(not output.exists() and not output.is_symlink(), "Recovery target already exists")
            stage.rename(output)
    return dict(schema="cerbro-recovery-v1", completed=report, partialFits=pending,
                savedEpochs=resumed, remainingEpochs=(100-count)*40-resumed,
                absentFits=100-count-pending)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training_cache", type=Path)
    parser.add_argument("roots", nargs="+", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    summary = collect(args.roots, args.training_cache, args.output)
    print(json.dumps(summary, allow_nan=False, sort_keys=True, indent=2))
    raise SystemExit(0 if summary["completed"]["complete"] else 1)
