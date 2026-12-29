"""Acquire only four licensed retrospective annotation files from Zenodo record 4940267."""
import argparse
from hashlib import md5, sha256
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler

from physionet_fetch import ensure, private

BASE = "https://zenodo.org"
CSV = ("annotations_2017_A_fixed.csv", "annotations_2017_B.csv", "annotations_2017_C.csv")
MAT = "annotations_2017.mat"
PINS = {
    CSV[0]: (1636334, "c70e06649d7ddff33913c14dd1691670"),
    CSV[1]: (1636334, "91c586a7abe3a02b04731dccd2043866"),
    CSV[2]: (1636334, "02e37e87a4c0c96cc8f812a4a0c88ea7"),
    MAT: (12889, "f0009a921d9dacd135fff4fc2377d872"),
}


SHA256 = {
    CSV[0]: "5e4ad607041b5facd8aadfa5cc504e81d9d535239d1f563ce858846e7df2b6f0",
    CSV[1]: "444a0ad579fcaa69d1caa520a72510da9fcd31ff734d5cefbf6fb04e95977c44",
    CSV[2]: "f8e1075bb07aca99bc37aaa28dc0a8feffb66681384d1ccaa4a60c6934de87e1",
    MAT: "a82a2a31e8f03565cb065c373c56901aedf4931591bf12dd3a03dea04b511ac6",
}


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check(name, data):
    ensure(name in PINS and (len(data), md5(data, usedforsecurity=False).hexdigest()) == PINS[name],
           "Zenodo release digest mismatch")
    ensure(sha256(data).hexdigest() == SHA256[name], "Annotation SHA-256 mismatch")
    return SHA256[name]


def read(root, name):
    ensure(name in PINS, "Unexpected annotation file")
    path = private(root) / name
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size == PINS[name][0],
           "Invalid local file")
    data = path.read_bytes()
    check(name, data)
    return data


def fetch(name):
    ensure(name in PINS, "Unknown release file")
    for suffix in (f"api/records/4940267/files/{name}/content", f"records/4940267/files/{name}?download=1",
                   f"records/4940267/files/{name}"):
        try:
            with build_opener(DirectOnly()).open(f"{BASE}/{suffix}", timeout=45) as response:
                ensure(response.status == 200, "Incomplete annotation download")
                raw = response.read(PINS[name][0] + 1)
        except HTTPError as error:
            if error.code in (301, 302, 303, 307, 308, 404, 408, 500, 502, 503, 504):
                continue
            raise
        except OSError:
            continue
        check(name, raw)
        return raw
    return None


def acquire(root):
    root = Path(root)
    ensure(not root.is_symlink() and not root.resolve().is_relative_to(Path(__file__).resolve().parents[1]),
           "Choose a private directory outside the repository")
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    hashes = {}
    for name in PINS:
        path = root / name
        if not (path.exists() or path.is_symlink()):
            raw = fetch(name)
            if raw is None:
                hashes[name] = None
                continue
            with path.open("xb") as stream:
                stream.write(raw)
        hashes[name] = check(name, read(root, name))
    ensure(all(hashes.values()), "Incomplete release. All four verified annotation files are required.")
    return hashes


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    print(json.dumps(acquire(parser.parse_args().directory), indent=2))
