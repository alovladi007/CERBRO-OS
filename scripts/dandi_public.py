"""Pin and fetch two published, open CC0 mouse current-clamp releases only."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from urllib.request import build_opener, HTTPRedirectHandler

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / "scripts" / "dandi-mouse.lock.json"
API = "https://api.dandiarchive.org/api/"
MOUSE = "http://purl.obolibrary.org/obo/NCBITaxon_10090"
# Accession -> snapshot, role, files, byte budget, number of reported subjects.
RELEASES = {
    "001544": ("0.260827.1410", "development", 44, 274229304, 21),
    "000292": ("0.220708.1652", "external", 11, 13764872, 11),
}


class Direct(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("Redirect refused")


def bounded(url, size):
    with build_opener(Direct).open(url, timeout=60) as response:
        data = response.read(size + 1)
        if len(data) > size:
            raise ValueError("Size limit exceeded")
        return data


def get_json(endpoint):
    return json.loads(bounded(API + endpoint, 2**20))


def require(condition):
    if not condition:
        raise ValueError("Unexpected public release, permissions, species or content")


def check_access(meta):
    access = meta["access"]
    require(len(access) == 1 and access[0]["status"] == "dandi:OpenAccess"
            and not access[0].get("embargoedUntil"))


def check_release(n, meta):
    version, _, count, size, subjects = RELEASES[n]
    check_access(meta)
    info = meta["assetsSummary"]
    require(meta["id"] == f"DANDI:{n}/{version}" and meta["license"] == ["spdx:CC0-1.0"]
            and meta["doi"] == f"10.48324/dandi.{n}/{version}"
            and [s["identifier"] for s in info["species"]] == [MOUSE]
            and (info["numberOfFiles"], info["numberOfBytes"], info["numberOfSubjects"])
            == (count, size, subjects))


def uuid(value):
    require(re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", value))
    return value


def manifest(n, read=get_json):
    version, role, count, size, _ = RELEASES[n]
    endpoint = f"dandisets/{n}/versions/{version}/"
    meta = read(endpoint)
    check_release(n, meta)
    listing = read(endpoint + "assets/")
    require(not listing["next"] and len(listing["results"]) == listing["count"] == count)

    def inspect_row(row):
        aid = uuid(row["asset_id"])
        asset = read(f"assets/{aid}/")
        check_access(asset)
        require(asset["identifier"] == aid and asset["path"] == row["path"]
                and row["path"].endswith("_icephys.nwb")
                and 0 < asset["contentSize"] == row["size"] <= 32 * 2**20
                and [x["species"]["identifier"] for x in asset["wasAttributedTo"]] == [MOUSE])
        digest = asset["digest"]["dandi:sha2-256"]
        require(re.fullmatch("[a-f0-9]{64}", digest))
        blob = uuid(row["blob"])
        require(blob_url(blob) in asset["contentUrl"])
        return dict(asset=aid, blob=blob, bytes=row["size"], sha256=digest)

    with ThreadPoolExecutor(max_workers=4) as pool:
        entries = list(pool.map(inspect_row, sorted(listing["results"], key=lambda r: r["asset_id"])))
    require(sum(a["bytes"] for a in entries) == size)
    for key in ("asset", "sha256", "blob"):
        require(len({a[key] for a in entries}) == count)
    return dict(doi=meta["doi"], role=role, license="CC0-1.0", assets=entries)


def blob_url(blob):
    uuid(blob)
    return f"https://dandiarchive.s3.amazonaws.com/blobs/{blob[:3]}/{blob[3:6]}/{blob}"


def checked(data, entry):
    require(len(data) == entry["bytes"] and hashlib.sha256(data).hexdigest() == entry["sha256"])
    return data


def load_lock():
    raw = LOCK.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == LOCK_SHA256)
    return json.loads(raw)


def data_root(path):
    root = Path(path).resolve()
    if root.is_relative_to(ROOT):
        raise ValueError("Keep NWB payloads outside the repository")
    return root


def fetch(root):
    root = data_root(root)
    locked = load_lock()
    # Resolve dataset membership, permissions and hashes again before downloading.
    require({n: manifest(n) for n in RELEASES} == locked)
    for n, dataset in locked.items():
        folder = root / n
        require(not folder.is_symlink())
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        def download_one(entry):
            target = folder / (entry["asset"] + ".nwb")
            if target.exists():
                verified_bytes(target, entry)
                return
            data = checked(bounded(blob_url(entry["blob"]), entry["bytes"]), entry)
            with NamedTemporaryFile(dir=folder, delete=False) as temp:
                temp.write(data)
            try:
                os.link(temp.name, target)
            finally:
                Path(temp.name).unlink()

        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(download_one, dataset["assets"]))


def verified_bytes(path, entry):
    require(not path.is_symlink() and path.is_file() and path.stat().st_size == entry["bytes"])
    return checked(path.read_bytes(), entry)


LOCK_SHA256 = "e45de59dfbbf9894d3c882dc535c397cd2d5eeea91d3a43b33d6aee9c715e8bb"

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    fetch(parser.parse_args().directory)
