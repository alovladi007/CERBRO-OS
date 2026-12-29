"""Recover short Sleep-EDF transfers without changing the frozen feature extractor."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np

from eeg_continue import lease
from physionet_fetch import private, ensure
import physionet_ranges as ranges
import sleep_cassette as source
import sleep_telemetry as transfer
import sleep_batches as batches

BASE = ranges.BASE + "sleep-edfx/1.0.0/"


def get(name, digest):
    return ranges.read_verified(BASE + name, digest,
                                60_000_000 if name.endswith("-PSG.edf") else 2_000_000,
                                timeout=200)


def publish(path, write):
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            write(tmp)
            tmp.flush()
            os.fsync(tmp.fileno())
            os.link(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def prepare(root, role, limit=153, workers=2):
    root = private(root)
    ensure(role in ("cassette", "telemetry") and 0 <= limit <= 153 and workers in (1, 2), "Invalid request")
    with lease(root):
        path = root / "index"
        if not path.exists():
            ensure(limit and not path.is_symlink(), "Missing checksum index")
            raw = get("SHA256SUMS.txt", source.INDEX)
            transfer.inventory(raw)
            publish(path, lambda fp: fp.write(raw))
        ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 100000, "Invalid index")
        raw = path.read_bytes()
        pairs = source.inventory(raw) if role == "cassette" else transfer.inventory(raw)

        def present(spec):
            if role == "cassette":
                p = source.cache_path(root, spec)
                ensure(not p.is_symlink(), "Invalid feature path")
                if not p.exists():
                    return False
                ensure(p.is_file() and 0 < p.stat().st_size < 2_000_000, "Invalid feature file")
                return True
            ok = True
            for _, d in spec.values():
                if (root / d).exists() or (root / d).is_symlink():
                    transfer.read(root, d)
                else:
                    ok = False
            return ok

        def process(spec):
            if role == "cassette":
                hyp = get(*spec["Hypnogram"])
                data = source.extract(get(*spec["PSG"]), hyp)
                publish(source.cache_path(root, spec), lambda fp: np.savez(fp, **data))
            else:
                for name, d in spec.values():
                    if (root / d).exists() or (root / d).is_symlink():
                        transfer.read(root, d)
                        continue
                    values = get(name, d)
                    publish(root / d, lambda fp: fp.write(values))

        missing = [pair for pair in pairs.values() if not present(pair)]
        with ThreadPoolExecutor(max_workers=workers) as pool:
            list(pool.map(process, missing[:limit]))
        n = sum(present(pair) for pair in pairs.values())
        complete = n == len(pairs)
        if complete and role == "cassette":
            files = batches.files_and_lengths(root)
            ensure(len(files) == 153 and sum(f[2] for f in files) == 408916, "Feature counts changed")
        return dict(study=role, cachedNights=n, requiredNights=len(pairs),
                    cacheVerified=complete, featureDigestVerified=complete and role == "cassette")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=["cassette", "telemetry"])
    parser.add_argument("root", type=Path)
    parser.add_argument("--nights", type=int, default=0, help="Maximum new nights, zero for offline checks")
    parser.add_argument("--workers", type=int, choices=[1, 2], default=2)
    args = parser.parse_args()
    try:
        result = prepare(args.root, args.role, args.nights, args.workers)
    except Exception as exc:
        raise SystemExit(f"No verification. Check private cache and source availability ({type(exc).__name__}).")
    print(json.dumps(result))
    raise SystemExit(0 if result["cacheVerified"] else 1)
