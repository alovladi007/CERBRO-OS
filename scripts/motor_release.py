"""Acquire or reduce EEGMMIDB 1.0.0 one recording at a time. Keep reductions private."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import gzip
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import numpy as np
import eeg_transfer as eeg
import physionet_fetch as source
from physionet_fetch import ensure, private

TASKS = {
    "unilateral": {"execution": (3, 7, 11), "imagery": (4, 8, 12)},
    "bilateral": {"execution": (5, 9, 13), "imagery": (6, 10, 14)}
}
NAMES = tuple(f"{p}R{r:02}.edf" for p in eeg.baseline.SUBJECTS for r in range(1, 15))


def release(root):
    raw = source.verified(private(root) / source.INDEX, source.PIN)
    checks = {}
    for line in raw.decode("ascii").splitlines():
        digest, path = line.split()
        if path.endswith(".edf"):
            name = path.split("/")[-1]
            ensure(path == name[:4]+"/"+name and name not in checks, "Unexpected release layout")
            checks[name] = digest
    ensure(set(checks) == set(NAMES) and len(set(checks.values())) == len(NAMES), "Release inventory mismatch")
    return checks


def samples(data):
    """Count signal values from actual EDF headers, excluding the annotations channel."""
    n = int(data[252:256])
    size, records = int(data[184:192]), int(data[236:244])
    ensure(n == 65 and size == (n+1)*256 and records > 0 and
           data[1280:1296].strip() == b"EDF Annotations", "Unexpected channel layout")
    lengths = [int(data[i:i+8]) for i in range(256+216*n, 256+224*n, 8)]
    ensure(min(lengths) > 0 and len(data) == size+2*records*sum(lengths), "EDF size mismatch")
    return records * sum(lengths[:-1])


def extract(data, run):
    audit = Counter(files=1, bytes=len(data), samples=samples(data))
    if run in (1, 2):
        return dict(audit=audit, rows=[])
    parsed = eeg.mi.read(data)
    if parsed is None:
        audit["invalidRuns"] = 1
        return dict(audit=audit, rows=[])
    local, events = parsed
    x = eeg.electrodes(data)
    ensure(np.array_equal(eeg.local(x), local), "Montage mismatch")
    starts = [at for at, _, code in events if code != "T0"]
    rows = eeg.mi.trials(local, events, run, audit)
    for row in rows:
        at = starts[row["sequence"][1]-1]
        for key, field, begin in (("pre", "earlySpatial", at-360), ("post", "spatial", at+120)):
            contrast, cov = eeg.features(x[:, begin:begin+320])
            ensure(np.allclose(contrast, row[key], atol=1e-9, rtol=0), "Band power mismatch")
            row[key] = contrast.tolist()
            row[field] = cov.tolist()
    ensure(len(rows)+audit["amplitude"]+audit["timing"] == audit["cues"], "Unaccounted cue")
    return dict(audit=audit, rows=rows)


def version():
    files = [Path(__file__), Path(eeg.__file__), Path(eeg.mi.__file__), Path(eeg.baseline.__file__)]
    return sha256(b"".join(p.read_bytes() for p in files)).hexdigest()


def store(root, name, digest, data):
    ensure(name in NAMES and sha256(data).hexdigest() == digest, "Recording changed")
    result = extract(data, int(name[5:7]))
    body = json.dumps(dict(source=digest, version=version(), **result), sort_keys=True,
                      allow_nan=False, separators=(",", ":")).encode()
    path = root / (name+".json.gz")
    with path.open("xb") as f:
        f.write(gzip.compress(sha256(body).digest()+body, compresslevel=1, mtime=0))
    load(root, name, digest)


def load(root, name, digest):
    path = root / (name+".json.gz")
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size <= 1_000_000, "Missing or unsafe reduction")
    with gzip.open(path) as f:
        raw = f.read(1_000_001)
    ensure(len(raw) <= 1_000_000 and raw[:32] == sha256(raw[32:]).digest(), "Corrupt reduction")
    item = json.loads(raw[32:])
    ensure(item["source"] == digest and item["version"] == version(), "Reduction source or method changed")
    return item


def stage(root, local=None, workers=4):
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    if local:
        local = private(local)
        raw = source.verified(local/source.INDEX, source.PIN)
        if not (root/source.INDEX).exists():
            with (root/source.INDEX).open("xb") as f:
                f.write(raw)
    else:
        source.retrieve(root, source.INDEX, source.PIN)
    checks = release(root)

    def one(name):
        if (root/(name+".json.gz")).exists():
            load(root, name, checks[name])
            return
        with TemporaryDirectory(dir=root) as folder:
            base = local or Path(folder)
            if not local:
                source.retrieve(base, name, checks[name])
            store(root, name, checks[name], source.verified(base/name, checks[name]))

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for i, _ in enumerate(pool.map(one, NAMES), 1):
            if i % 25 == 0 or i == len(NAMES):
                print(f"{i}/{len(NAMES)} reductions checked", file=sys.stderr, flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--local", type=Path, help="Use a complete private directory of flat EDFs offline")
    parser.add_argument("--workers", type=int, choices=range(1, 9), default=4)
    args = parser.parse_args()
    stage(args.cache, args.local, args.workers)
