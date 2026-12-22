"""Resumable public EEGMMIDB 1.0.0 baseline and unilateral imagery acquisition. Never handles credentials."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import os
from pathlib import Path
import re
import argparse
from time import sleep
from urllib.request import HTTPRedirectHandler, build_opener

BASE = "https://physionet.org/files/eegmmidb/1.0.0/"
INDEX = "SHA256SUMS.txt"
PIN = "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208"
LIMIT = 5_000_000
IMAGERY = tuple(f"S{i:03}R{r:02}.edf" for i in range(1, 110) for r in (4, 8, 12))
NAMES = tuple(f"S{i:03}R{r:02}.edf" for i in range(1, 110) for r in (1, 2))


def ensure(ok, message):
    if not ok:
        raise ValueError(message)


def inventory(raw, *, imagery=False):
    names = IMAGERY if imagery else NAMES
    ensure(sha256(raw).hexdigest() == PIN, "Release checksum index changed")
    entries = {}
    for line in raw.decode("ascii").splitlines():
        digest, rel = line.split(maxsplit=1)
        name = rel.split("/")[-1]
        if name in names:
            ensure(rel == name[:4]+"/"+name and name not in entries
                   and re.fullmatch("[a-f0-9]{64}", digest), "Unexpected index entry")
            entries[name] = digest
    ensure(set(entries) == set(names) and len(set(entries.values())) == len(names),
           "Missing or duplicate recording files")
    return entries


def private(root):
    root = root.resolve()
    ensure(not root.is_relative_to(Path(__file__).resolve().parents[1]), "Choose storage outside the source tree")
    ensure(root.is_dir() and root.stat().st_mode & 0o077 == 0, "Use a private directory with mode 0700")
    return root


def verified(path, expected):
    ensure(not path.is_symlink() and path.is_file() and path.stat().st_size <= LIMIT, "Unsafe input")
    raw = path.read_bytes()
    ensure(sha256(raw).hexdigest() == expected, "Unexpected file digest")
    return raw


class ReleaseRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = req.full_url.replace("https://physionet.org/files/", "https://physionet-open.s3.amazonaws.com/")
        if not req.full_url.startswith(BASE) or newurl.split("?", 1)[0] != target:
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def retrieve(root, name, digest):
    path = root/name
    if path.exists() or path.is_symlink():
        verified(path, digest)
        return
    url = BASE + (name if name == INDEX else name[:4]+"/"+name)
    for attempt in range(3):
        try:
            with build_opener(ReleaseRedirect()).open(url, timeout=75) as response:
                raw = response.read(LIMIT+1)
            ensure(0 < len(raw) <= LIMIT and sha256(raw).hexdigest() == digest, "Download verification failed")
            break
        except OSError:
            if attempt == 2:
                raise
            sleep(3*(attempt+1))
    with path.open("xb") as f:
        f.write(raw)


def acquire(root, *, imagery=False):
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    retrieve(root, INDEX, PIN)
    checks = inventory(verified(root/INDEX, PIN), imagery=imagery)
    failures = 0
    with ThreadPoolExecutor(max_workers=10) as pool:
        pending = [pool.submit(retrieve, root, name, checks[name]) for name in checks]
        for i, job in enumerate(pending, 1):
            if job.exception():
                failures += 1
            if i % 20 == 0:
                print(f"{i} checked, {failures} failed", flush=True)
    ensure(not failures, f"{failures} files failed. Inspect private directory and retry.")
    print(f"All {len(checks)} files match the pinned release.")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--imagery", action="store_true", help="Fetch runs 4, 8 and 12 instead of baselines")
    args = parser.parse_args()
    acquire(args.root, imagery=args.imagery)
