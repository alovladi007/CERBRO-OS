"""Acquire just the 18 original BNCI 001-2014 MAT files for private local analysis."""
import argparse
from hashlib import sha256
import io
import json
import os
from pathlib import Path
from urllib.request import HTTPRedirectHandler, build_opener

from physionet_fetch import ensure, private

LOCK = Path(__file__).with_name("graz-2a.lock.json")
BASE = "https://lampx.tugraz.at/~bci/database/001-2014/"
NAMES = {f"A0{i}{day}.mat" for i in range(1, 10) for day in "TE"}
LIMIT = 52_000_000


def manifest():
    files = json.loads(LOCK.read_bytes())
    ensure(set(files) == NAMES and len(set(files.values())) == 18, "Unexpected Graz inventory")
    return files


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def verified(root, name):
    digest = manifest()[name]
    path = root / name
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size <= LIMIT, "Unsafe MAT file")
    data = path.read_bytes()
    ensure(sha256(data).hexdigest() == digest, "Graz digest mismatch")
    return io.BytesIO(data)


def acquire(root):
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    for i, (name, digest) in enumerate(manifest().items(), 1):
        path = root / name
        if not path.exists() and not path.is_symlink():
            with build_opener(NoRedirect()).open(BASE + name, timeout=180) as response:
                data = response.read(LIMIT + 1)
            ensure(len(data) <= LIMIT and sha256(data).hexdigest() == digest, "Unexpected download")
            with path.open("xb") as output:
                output.write(data)
        verified(root, name)
        print(f"{i} of 18 verified", flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    acquire(parser.parse_args().root)
