"""Frozen CC0 mouse-only evaluation. Separate online acquisition and offline scoring."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
import os

import h5py
import numpy as np

from dandi_public import (ROOT, MOUSE, check_access, get_json, load_lock, require,
                          bounded, blob_url, checked, data_root, uuid, verified_bytes)
from mouse_forecast import evaluate, summarize, trim_padding, sweep_stats

VERSION = "0.250917.2023"
ENDPOINT = f"dandisets/001261/versions/{VERSION}/"
LOCK = ROOT / "scripts/dandi-holdout.lock.json"
LOCK_HASH = "2397d026a4538478c0832f4e9132a310513d6b11081d032a7c0df69144f70cde"
MODEL_HASH = "8924ff64326df9bdca3aeacb5147e9d3e6265709ed6450c6935c583a5bbdc4ee"
MONKEY = "http://purl.obolibrary.org/obo/NCBITaxon_9544"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def models():
    source = (ROOT / "web/lib/mouse-model.mjs").read_bytes()
    raw = source.split(b"export const report = ", 1)[1].rstrip().removesuffix(b";")
    require(digest(raw) == MODEL_HASH)
    data = json.loads(raw)
    return {"original": np.array(data["weights"]).T,
            "pooled": np.array(data["exploratoryPooled"]["weights"]).T}


def training_index(directory):
    subjects, payloads, sweeps = set(), set(), set()
    for n, release in load_lock().items():
        for a in release["assets"]:
            raw = verified_bytes(directory/n/(a["asset"] + ".nwb"), a)
            payloads.add(a["sha256"])
            with h5py.File(BytesIO(raw), "r") as h:
                subjects.add(h["general/subject/subject_id"][()].decode().strip().casefold())
                for series in h["acquisition"].values():
                    sweeps.add(digest(trim_padding(series["data"][:]).astype("<f8").tobytes()))
    require(len(subjects) == 32 and len(sweeps) == 905)
    return subjects, payloads, sweeps


def classify(asset, known):
    check_access(asset)
    people = asset["wasAttributedTo"]
    require(len(people) == 1)
    species = people[0]["species"]["identifier"]
    require(species in (MOUSE, MONKEY))
    sid = people[0]["identifier"].strip().casefold()
    require(sid)
    if species == MONKEY:
        return "otherSpecies", sid
    return ("overlap" if sid in known else "holdout"), sid


def manifest(index, read=get_json):
    known, payloads, _ = index
    meta = read(ENDPOINT)
    check_access(meta)
    require(meta["license"] == ["spdx:CC0-1.0"] and meta["id"] == "DANDI:001261/" + VERSION
            and meta["doi"] == "10.48324/dandi.001261/" + VERSION)
    listing = read(ENDPOINT + "assets/?page_size=200")
    require(listing["count"] == len(listing["results"]) == 152 and not listing["next"])
    def review(row):
        aid = uuid(row["asset_id"])
        a = read("assets/" + aid + "/")
        require(a["identifier"] == aid and a["path"] == row["path"] and row["size"] == a["contentSize"])
        reason, sid = classify(a, known)
        if reason != "holdout":
            return reason, sid, None
        sha = a["digest"]["dandi:sha2-256"]
        require(re.fullmatch("[a-f0-9]{64}", sha) and sha not in payloads
                and row["path"].endswith("_icephys.nwb") and 0 < row["size"] <= 32 * 2**20
                and blob_url(row["blob"]) in a["contentUrl"])
        return reason, sid, dict(asset=aid, blob=row["blob"], sha256=sha,
                                 bytes=row["size"], subjectHash=digest(sid.encode()))
    with ThreadPoolExecutor(max_workers=5) as pool:
        rows = list(pool.map(review, sorted(listing["results"], key=lambda x:x["asset_id"])))
    selected = [a for _, _, a in rows if a]
    require(len({a["sha256"] for a in selected}) == len(selected) > 0)
    require(sum(a["bytes"] for a in selected) <= 1024**3)
    return dict(doi=meta["doi"], license="CC0-1.0", assets=selected,
                filesByStatus=dict(Counter(reason for reason, _, _ in rows)),
                idsByStatus=dict(Counter(reason for reason, _ in {(r, s) for r,s,_ in rows})))


def fetch(folder, entries):
    require(not folder.is_symlink())
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    def download(a):
        target = folder / (a["asset"] + ".nwb")
        if target.exists():
            verified_bytes(target, a)
            return
        data = checked(bounded(blob_url(a["blob"]), a["bytes"]), a)
        with NamedTemporaryFile(dir=folder, delete=False) as tmp:
            tmp.write(data)
        try:
            os.link(tmp.name, target)
        finally:
            Path(tmp.name).unlink()
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(download, entries))


def verify_direct(raw, rate, frozen, stat, count):
    """Cross-check matrix scoring against explicit predictions for each window."""
    a = raw.astype(float)
    if rate == 20000:
        a = a[:len(a)//2*2].reshape(-1, 2).mean(1)
    t = np.arange(39, len(a)-20, 5)
    require(len(t) == count)
    base = a[t, None]
    history = a[t[:, None]+np.arange(-39, 0)] - base
    truth = a[t[:, None]+np.array([5, 20])]
    for w in frozen.values():
        direct = np.stack([np.mean((truth-prediction)**2, axis=0)/np.var(a)
                           for prediction in (base + history@w, base)])
        require(np.allclose(direct, evaluate(stat, w), rtol=1e-8, atol=1e-12))


def score(folder, locked, index):
    frozen = models()
    known, payloads, seen = index
    by_id = defaultdict(list)
    owners = {}
    omitted = Counter()
    files = sweeps = windows = samples = 0
    for entry in locked["assets"]:
        require(entry["sha256"] not in payloads)
        path = folder / (entry["asset"] + ".nwb")
        data = verified_bytes(path, entry)
        used = False
        with h5py.File(BytesIO(data), "r") as h:
            subject = h["general/subject/subject_id"][()].decode().strip().casefold()
            require(subject not in known and digest(subject.encode()) == entry["subjectHash"]
                    and h["general/subject/species"][()] == b"Mus musculus")
            for series in h["acquisition"].values():
                if series.attrs["neurodata_type"] != "CurrentClampSeries":
                    omitted["otherSeries"] += 1
                    continue
                d = series["data"]
                rate = float(series["starting_time"].attrs["rate"])
                require(d.attrs["unit"] == "volts" and d.ndim == 1 and d.size <= 200000)
                if rate not in (10000, 20000):
                    omitted["rate"] += 1
                    continue
                raw = trim_padding(d[:])
                if len(raw) < 60 * (rate / 10000) or not np.ptp(raw):
                    omitted["shortOrConstant"] += 1
                    continue
                fingerprint = digest(raw.astype("<f8").tobytes())
                require(fingerprint not in seen)
                if fingerprint in owners:
                    require(owners[fingerprint] == subject)
                    omitted["duplicateWithinSubject"] += 1
                    continue
                owners[fingerprint] = subject
                stat, size = sweep_stats(raw, rate)
                verify_direct(raw, rate, frozen, stat, size)
                by_id[subject].append(stat)
                windows += size
                sweeps += 1
                samples += len(raw)
                used = True
        files += int(used)
    require(len(by_id) >= 5)
    groups = [np.mean(by_id[k], axis=0) for k in sorted(by_id)]
    results = {name: summarize(np.stack([evaluate(g, w) for g in groups]), True)
               for name, w in frozen.items()}
    return dict(schema="cerbro-frozen-evaluation-v1", modelSha256=MODEL_HASH,
                manifestSha256=LOCK_HASH, doi=locked["doi"], license=locked["license"],
                filesByStatus=locked["filesByStatus"], idsByStatus=locked["idsByStatus"],
                files=files, omittedFiles=len(locked["assets"])-files,
                excludedSweeps=dict(omitted), subjects=len(groups), sweeps=sweeps,
                samples=samples, windows=windows, results=results,
                scope="Held-out mouse IDs, shared investigators, no parameter updates")


def load_manifest():
    data = LOCK.read_bytes()
    require(digest(data) == LOCK_HASH)
    return json.loads(data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("fetch", "score"))
    parser.add_argument("training_root")
    parser.add_argument("holdout_root")
    args = parser.parse_args()
    index = training_index(data_root(args.training_root))
    folder = data_root(args.holdout_root) / "001261"
    locked = load_manifest()
    if args.action == "fetch":
        require(manifest(index) == locked)
        fetch(folder, locked["assets"])
    else:
        evidence = score(folder, locked, index)
        print("export const holdout = " + json.dumps(evidence, sort_keys=True, allow_nan=False, indent=2) + ";")
