"""Resumable download wrapper for the unchanged Zenodo 3905103 v1 study."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from http.client import IncompleteRead
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.error import HTTPError
from urllib.request import Request, build_opener

from graz_fetch import NoRedirect
from physionet_fetch import ensure, private

from connectome_fetch import BASE, checked, manifest, verified


def _part(url, start, stop, total):
    expected = f"bytes {start}-{stop-1}/{total}"
    api = "https://zenodo.org/api/records/3905103/files/" + url.removeprefix(BASE) + "/content"
    for attempt, target in enumerate((api, url, url+"?download=1")):
        request = Request(target, headers={"Range": f"bytes={start}-{stop-1}", "Accept-Encoding": "identity"})
        try:
            with build_opener(NoRedirect()).open(request, timeout=180) as response:
                ensure(response.status == 206 and response.getheader("Content-Range") == expected and
                       response.getheader("Content-Encoding", "identity") == "identity",
                       "Unexpected range or encoding")
                payload = response.read(stop-start+1)
                ensure(len(payload) == stop-start, "Short or oversized interval")
                return payload
        except HTTPError as exc:
            if exc.code not in {502, 503, 504} or attempt == 2:
                raise
        except (OSError, IncompleteRead):
            if attempt == 2:
                raise
        sleep(2**(attempt+1))


def _publish(root, name, data):
    with NamedTemporaryFile(dir=root) as temp:
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
        os.link(temp.name, root/name)


def ranged(name, *, chunk=2**20, directory=None):
    """Resume exact byte ranges in a private directory. Only return a verified archive."""
    meta = manifest()[name]
    total = meta["bytes"]
    offsets = range(0, total, chunk)
    cache = None
    if directory is not None:
        cache = private(directory) / ("." + meta["sha256"] + ".parts")
        cache.mkdir(mode=0o700, exist_ok=True)
        ensure(not cache.is_symlink() and cache.is_dir() and not cache.stat().st_mode & 0o077,
               "Unsafe download cache")

    def read_part(start):
        stop = min(start+chunk, total)
        part = f"{start}-{stop}"
        if cache is not None:
            path = cache / part
            if path.exists() or path.is_symlink():
                ensure(path.is_file() and not path.is_symlink() and path.stat().st_nlink == 1
                       and path.stat().st_size == stop-start, "Invalid partial file")
                return path.read_bytes()
        data = _part(BASE + name, start, stop, total)
        if cache is not None:
            _publish(cache, part, data)
        return data

    with ThreadPoolExecutor(max_workers=3) as workers:
        raw = checked(b"".join(workers.map(read_part, offsets)), meta)
    if cache is not None:
        for start in offsets:
            (cache/f"{start}-{min(start+chunk, total)}").unlink()
        cache.rmdir()
    return raw


def acquire(root, *, ranges=False, full_only=False):
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    files = {k: v for k, v in manifest().items() if not full_only or "_truncTo" not in k}
    for i, (name, meta) in enumerate(files.items(), 1):
        path = root / name
        if not path.exists() and not path.is_symlink():
            if ranges and meta["bytes"] > 2*2**20:
                raw = ranged(name, directory=root)
            else:
                with build_opener(NoRedirect()).open(BASE + name + "?download=1", timeout=240) as r:
                    raw = checked(r.read(meta["bytes"] + 1), meta)
            _publish(root, name, raw)
        verified(root, name)
        print(f"{i} of {len(files)} verified", flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--ranges", action="store_true", help="Use pinned, bounded byte ranges")
    parser.add_argument("--full-only", action="store_true", help="Omit five-minute subsets")
    args = parser.parse_args()
    acquire(args.root, ranges=args.ranges, full_only=args.full_only)
