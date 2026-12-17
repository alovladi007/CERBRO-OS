"""Retrieve the fixed public EMN-2 release to an empty private directory outside Git."""
import json
from pathlib import Path
import sys
from urllib.request import urlopen

from emn2_raw import manifest, verify, WIDE
from human_eeg import table, digest, DIGEST, require

API = "https://borealisdata.ca/api/"


def fetch(path, limit):
    with urlopen(API + path, timeout=180) as response:
        require(response.geturl().startswith("https://"))
        data = response.read(limit + 1)
        require(0 < len(data) <= limit)
        return data


def acquire(root):
    root = root.resolve()
    require(not root.is_relative_to(Path(__file__).resolve().parents[1]))
    root.mkdir(mode=0o700, exist_ok=False)
    meta = fetch("datasets/:persistentId/?persistentId=doi:10.5683/SP3/EM7LQJ", 1_000_000)
    version = json.loads(meta)["data"]["latestVersion"]
    require(version["datasetPersistentId"] == "doi:10.5683/SP3/EM7LQJ"
            and version["license"]["rightsIdentifier"] == "CC0-1.0"
            and version["versionState"] == "RELEASED"
            and (version["versionNumber"], version["versionMinorNumber"]) == (2, 0))
    indexed = {f["dataFile"]["id"]: f for f in version["files"]}
    (root / "meta.json").write_bytes(meta)
    for ident, name, sha, size in [(1173509, "spectra.csv", DIGEST, 26952),
                                   (1173556, "wide", WIDE, 110769)]:
        require(indexed[ident]["restricted"] is False)
        data = fetch(f"access/datafile/{ident}?format=original", size)
        require(digest(data) == sha)
        (root / name).write_bytes(data)
    files = manifest(json.loads(meta), table((root / "spectra.csv").read_bytes()))
    for d in files.values():
        ident = d["id"]
        data = fetch(f"access/datafile/{ident}", d["filesize"])
        (root / f"{ident}.raw").write_bytes(data)
    verify(root, files)
    print("Verified 80 recordings and two source tables.")


if __name__ == "__main__":
    acquire(Path(sys.argv[1]))
