"""Resume a partial EEGMMIDB study using trusted local EDFs and pinned public release files."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import fcntl
import json
from hashlib import sha256
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from urllib.request import build_opener

import motor_release as mr
from packed_imagery import IMAGERY, recording
from physionet_fetch import private, ensure, verified, INDEX, PIN, LIMIT, ReleaseRedirect, retrieve


def fetch(name, digest, originals, offline=False):
    ensure(name in mr.NAMES, "Unrecognized recording")
    if originals:
        path = originals/name
        packed = path.with_suffix(".edf.z")
        if path.is_symlink() or path.exists() or (name in IMAGERY and (packed.exists() or packed.is_symlink())):
            return recording(path, digest)
    ensure(not offline, "Missing local file in offline mode")
    # Only the publisher's exact public mirror and release path are eligible.
    url = "https://physionet-open.s3.amazonaws.com/eegmmidb/1.0.0/"+name[:4]+"/"+name
    try:
        with build_opener(ReleaseRedirect()).open(url, timeout=60) as response:
            raw = response.read(LIMIT+1)
        if len(raw) <= LIMIT and sha256(raw).hexdigest() == digest:
            return raw
    except OSError:
        pass
    with TemporaryDirectory() as temp:
        root = Path(temp)
        retrieve(root, name, digest)
        return verified(root/name, digest)


def install(root, name, digest, raw):
    # A full disk or interruption cannot leave an incomplete final entry.
    with TemporaryDirectory(dir=root) as temp:
        mr.store(Path(temp), name, digest, raw)
        out = name+".json.gz"
        os.link(Path(temp)/out, root/out)


def resume(cache, originals=None, workers=4, offline=False, limit=None, status=False, imagery_only=False):
    ensure(limit is None or type(limit) is int and limit > 0, "Use a positive batch size")
    ensure(type(workers) is int and 1 <= workers <= 8, "Use 1 to 8 workers")
    cache.mkdir(mode=0o700, exist_ok=True)
    cache = private(cache)
    if originals:
        originals = private(originals)
        ensure(originals != cache, "Keep inputs and reductions separate")
    descriptor = os.open(cache, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if not (cache/INDEX).exists() and not (cache/INDEX).is_symlink():
            ensure(not status, "Missing release index")
            if originals and ((originals/INDEX).exists() or (originals/INDEX).is_symlink()):
                with TemporaryDirectory(dir=cache) as temp:
                    entry = Path(temp)/INDEX
                    entry.write_bytes(verified(originals/INDEX, PIN))
                    os.link(entry, cache/INDEX)
            else:
                ensure(not offline, "Missing release index")
                with TemporaryDirectory(dir=cache) as temp:
                    retrieve(Path(temp), INDEX, PIN)
                    os.link(Path(temp)/INDEX, cache/INDEX)
        checks = mr.release(cache)
        missing = []
        for name in mr.NAMES:
            path = cache/(name+".json.gz")
            if path.exists() or path.is_symlink():
                mr.load(cache, name, checks[name])
            else:
                missing.append(name)
        completed = len(checks)-len(missing)
        print(f"{completed} cached reductions verified", file=sys.stderr, flush=True)
        initial = completed
        if imagery_only:
            missing = [name for name in missing if name in IMAGERY]
        missing = [] if status else missing[:limit]
        failed = 0
        with ThreadPoolExecutor(max_workers=workers) as pool:
            # Bound outstanding raw bytes even if one request stalls.
            futures = {}
            for i, name in enumerate(missing):
                while len(futures) < workers and i+len(futures) < len(missing):
                    key = missing[i+len(futures)]
                    futures[key] = pool.submit(fetch, key, checks[key], originals, offline)
                job = futures.pop(name)
                try:
                    raw = job.result()
                except (OSError, ValueError):
                    failed += 1
                    continue
                install(cache, name, checks[name], raw)
                completed += 1
                if completed % 50 == 0:
                    print(f"{completed} checked, {failed} pending retry", file=sys.stderr, flush=True)
        ensure(not failed, f"{failed} missing or failed. Check local originals before resuming.")
        result = dict(verified=completed, created=completed-initial, remaining=len(checks)-completed,
                      complete=completed == len(checks))
        if imagery_only:
            result["imageryRemaining"] = sum(not (cache/(n+".json.gz")).is_file() for n in IMAGERY)
        return result
    finally:
        os.close(descriptor)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--originals", type=Path, help="Optional flat folder, including an incomplete release")
    parser.add_argument("--offline", action="store_true", help="Disallow network access")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--limit", type=int, help="Process at most this many missing files")
    parser.add_argument("--status", action="store_true", help="Revalidate existing reductions offline and report gaps")
    parser.add_argument("--imagery-only", action="store_true", help="Fill unilateral imagery gaps only")
    args = parser.parse_args()
    print(json.dumps(resume(args.cache, args.originals, args.workers, args.offline, args.limit, args.status, args.imagery_only)))
