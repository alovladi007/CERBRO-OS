"""Offline audit of the private research cache. Emits only fixed aggregate fields."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np

import cho_fetch
import connectome_fetch
import graz_fetch
from packed_imagery import recording
import physionet_fetch as phys
from physionet_fetch import ensure, private
import sleep_cassette as sleep


def imagery(root):
    checks = phys.inventory(phys.verified(root / phys.INDEX, phys.PIN), imagery=True)
    n = compressed = 0
    for name, digest in checks.items():
        path = root / name
        n += len(recording(path, digest))
        compressed += int(not path.exists())
    return dict(recordings=len(checks), restored=compressed, verifiedBytes=n, indexSha256=phys.PIN)


def graz(root):
    manifest = graz_fetch.manifest()
    for name in manifest:
        graz_fetch.verified(root, name).close()
    return dict(recordings=len(manifest), manifestSha256=sha256(graz_fetch.LOCK.read_bytes()).hexdigest())


def cho(root):
    count = values = 0
    for name, meta in cho_fetch.manifest().items():
        arrays = cho_fetch.read_cache(root, name, meta)
        count += 2*len(arrays["marker"])
        values += arrays["left"].size + arrays["right"].size
        del arrays
    return dict(reducedFiles=len(cho_fetch.NAMES), beforeScreening=count, channelValues=values,
                manifestSha256=sha256(cho_fetch.LOCK.read_bytes()).hexdigest())


def connectome(root):
    manifest = connectome_fetch.manifest()
    checked = 0
    for name, meta in manifest.items():
        path = root / name
        ensure(not path.is_symlink(), "Symlink in archive cache")
        if not path.exists():
            continue
        ensure(path.is_file() and path.stat().st_size == meta["bytes"], "Archive length changed")
        with path.open("rb") as f:
            h = sha256()
            for chunk in iter(lambda: f.read(1024*1024), b""):
                h.update(chunk)
        ensure(h.hexdigest() == meta["sha256"], "Archive content changed")
        checked += 1
    return dict(archives=checked, expected=len(manifest), complete=checked == len(manifest),
                manifestSha256=sha256(connectome_fetch.LOCK.read_bytes()).hexdigest())


def sleep_features(root):
    index = root / "index"
    ensure(index.is_file() and not index.is_symlink() and index.stat().st_size < 100000, "Invalid index")
    pairs = sleep.inventory(index.read_bytes())
    h = sha256()
    audit = np.zeros(4, dtype=np.int64)
    stages = np.zeros(5, dtype=np.int64)
    for spec in pairs.values():
        path = sleep.cache_path(root, spec)
        ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 2_000_000, "Unsafe cache")
        with np.load(path, allow_pickle=False) as z:
            row = dict(z)
        n = len(row["y"])
        ensure(row["x"].shape == (n, 3, 12) and np.isfinite(row["x"]).all()
               and row["y"].shape == (n,) and np.isin(row["y"], np.arange(5)).all()
               and row["audit"].shape == (4,) and (row["audit"] >= 0).all()
               and row["audit"][0]-row["audit"][1:].sum() == n, "Inconsistent feature rows")
        for k in ("x", "y", "progress", "window", "audit"):
            a = np.ascontiguousarray(row[k])
            h.update(f"{k}|{a.shape}|{a.dtype.str}|".encode())
            h.update(a.tobytes())
        stages += np.bincount(row["y"].astype(int), minlength=5)
        audit += row["audit"].astype(np.int64)
    ensure(h.hexdigest() == Path(__file__).with_name("sleep-epochs.sha256").read_text().strip(),
           "Ordered feature digest changed")
    return dict(nights=len(pairs), participants=len({key[:5] for key in pairs}), retained=int(stages.sum()),
                featuresSha256=h.hexdigest(), indexSha256=sleep.INDEX,
                stages=dict(zip(("W", "1", "2", "3+4", "R"), stages.tolist())),
                screening=dict(zip(("total", "unknown", "movement", "amplitude"), audit.tolist())))


STUDIES = dict(phys=imagery, bnci=graz, cho=cho, sleep=sleep_features, connect=connectome)


def audit(selected):
    results = {}
    for key, path in selected.items():
        try:
            ensure(not path.is_symlink(), "Use a real private directory")
            summary = STUDIES[key](private(path))
            results[key] = {"status": "verified" if summary.get("complete", True) else "partial", **summary}
        except Exception:
            # Library exceptions may contain paths, identifiers and fragments of input data.
            results[key] = {"status": "failed"}
        print(key, results[key]["status"], file=sys.stderr, flush=True)
    return dict(schema="cerbro-cache-audit-v1", studies=results,
                complete=bool(results) and all(r["status"] == "verified" for r in results.values()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for study in STUDIES:
        parser.add_argument("--"+study, type=Path)
    selected = {k: v for k, v in vars(parser.parse_args()).items() if v is not None}
    if not selected:
        parser.error("Specify one or more study directories")
    result = audit(selected)
    print(json.dumps(result, sort_keys=True, indent=2, allow_nan=False))
    sys.exit(0 if result["complete"] else 1)
