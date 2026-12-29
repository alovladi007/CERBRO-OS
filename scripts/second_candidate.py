"""Offline metadata diagnostic for ds007558. Never opens an EDF target or creates an approval."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
from hashlib import sha256
import io
import json
import math
import os
from pathlib import Path
import re
import subprocess

from bids_release_gate import MODALITY, git_blob_digest, safe_git
from physionet_fetch import private

ACCESSION = "ds007558"
VERSION = "1.0.0"
DOI = "10.18112/openneuro.ds007558.v1.0.0"
COMMIT = "4690824536a9af0c777764097c2ea287c631fbda"
TREE = "8a1f7658e77b4383e4161951aab3e38f457cba7d2609cda96608cab50a49a4bc"
DESCRIPTION = "d20a8f057f157d1a3f00fe35bf97b52fde8e208313b29628a618cc61e7f06d28"
METADATA = "1f3383a7ed38a12f5379d75411852b9fe9b33be14b53c2a0248e38eb42c12598"
DECLARED_KEYS = "25fef3c77c34eeae04184eef8713bc39f9e68dca5c5de8bd2939621f40eb7d62"
PATH = re.compile(r"(sub-[a-zA-Z0-9]+)/ses-(pre|post)/eeg/\1_ses-\2_task-rest_eeg\.edf")
ANNEX = re.compile(r"\.\./\.\./\.\./\.git/annex/objects/[\w-]+/[\w-]+/"
                   r"(SHA256E-s([1-9][0-9]*)--([0-9a-f]{64})\.edf)/\1")
TOP = {".datalad/config", ".gitattributes", "CHANGES", "README.md",
       "dataset_description.json", "participants.tsv"}
EYES = {"65": {"Ojos cerrados", "eyes_closed"}, "66": {"Ojos abiertos", "eyes_open"}}
EVENT_HEADER = ["onset", "duration", "trial_type", "value", "sample"]


def require(condition):
    if not condition:
        raise ValueError("Unexpected candidate metadata")


def pointer(raw):
    match = ANNEX.fullmatch(raw.decode("ascii"))
    require(match is not None)
    return int(match[2]), match[3]


def metadata(root):
    """Pin the Git tree before accessing any objects. Never read the checkout or resolve links."""
    require(safe_git(root, "rev-parse", "--verify", f"refs/tags/{VERSION}^{{commit}}").strip() ==
            safe_git(root, "rev-parse", "--verify", "HEAD").strip() == COMMIT.encode())
    tree = safe_git(root, "ls-tree", "-rz", "--full-tree", COMMIT)
    require(sha256(tree).hexdigest() == TREE)
    entries = {}
    for line in safe_git(root, "ls-tree", "-rlz", "--full-tree", COMMIT).split(b"\0"):
        if not line:
            continue
        fields, path = line.decode("ascii").split("\t")
        mode, kind, oid, size = fields.split()
        require(kind == "blob" and path not in entries and re.fullmatch(r"[0-9a-f]{40}", oid))
        if path.endswith(".edf"):
            require(PATH.fullmatch(path) and mode == "120000" and 0 < int(size) <= 256)
        else:
            require(mode == "100644" and 0 <= int(size) <= 131072 and
                    (path in TOP or path.endswith((".tsv", ".json"))))
        entries[path] = (oid, int(size))
    require(len(entries) == 853 and sum(n for _, n in entries.values()) == 1910299)
    ids = sorted({oid for oid, _ in entries.values()})
    batch = subprocess.run(
        ["git", "-c", "protocol.allow=never", "-C", os.fspath(root), "cat-file", "--batch"],
        input="".join(oid + "\n" for oid in ids).encode(), capture_output=True, check=True, timeout=30,
        env={"GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1", "GIT_TERMINAL_PROMPT": "0",
             "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull})
    stream = io.BytesIO(batch.stdout)
    objects = {}
    for oid in ids:
        key, kind, size = stream.readline().decode("ascii").split()
        require(key == oid and kind == "blob" and 0 <= int(size) <= 131072)
        raw = stream.read(int(size))
        require(git_blob_digest(raw) == oid and stream.read(1) == b"\n")
        objects[oid] = raw
    require(not stream.read(1))
    data = {path: objects[oid] for path, (oid, _) in entries.items()}
    require(all(len(data[path]) == n for path, (_, n) in entries.items()))
    fingerprint = sha256()
    for path in sorted(data):
        fingerprint.update(path.encode() + b"\0" + sha256(data[path]).digest())
    require(fingerprint.hexdigest() == METADATA)
    return data


def rows(raw, fields=None):
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")), delimiter="\t")
    require(reader.fieldnames and len(set(reader.fieldnames)) == len(reader.fieldnames))
    if fields:
        require(reader.fieldnames == fields)
    records = list(reader)
    require(records and all(None not in r and None not in r.values() for r in records))
    return records


def participants(raw):
    # Use only the BIDS code. Do not interpret source linkage columns as personal identities.
    header, *lines = raw.decode("utf-8-sig").splitlines()
    require(header.split("\t")[0] == "participant_id")
    labels = [line.split("\t", 1)[0] for line in lines if line.strip()]
    require(len(set(labels)) == len(labels) and all(re.fullmatch(r"sub-[a-zA-Z0-9]+", x) for x in labels))
    return set(labels)


def capacity(size, channels, hz, duration):
    """Upper bound at equal sampling rates, assuming no EDF+ channels or overhead beyond EDF."""
    require(type(channels) is int and channels > 0 and type(hz) is int and hz > 0 and
            type(size) is int and type(duration) in (int, float) and math.isfinite(duration) and duration > 0)
    samples = round(duration * hz)
    require(samples > 0 and abs(samples - duration * hz) < 1e-6)
    header = 256 * (1 + channels)
    available = (size - header) // (channels * 2)
    require(available > 0)
    return samples, available, header + samples * channels * 2 - size


def count_events(raw, hz, nominal, available):
    markers = Counter()
    seen = set()
    previous = -1
    last_eye = None
    for row in rows(raw, EVENT_HEADER):
        code, label = row["value"], row["trial_type"]
        onset = float(row["onset"])
        require(row["sample"].isdigit() and code.isdigit() and label and math.isfinite(onset))
        sample = int(row["sample"])
        require(previous <= sample < nominal and abs(onset * hz - sample) < 1e-6)
        require(float(row["duration"]) == 0)
        markers["rows"] += 1
        markers["outsideCapacity"] += sample >= available
        markers["extraRowsAtSameSample"] += sample == previous
        previous = sample
        if code in EYES:
            require(label in EYES[code])
            seen.add(code)
            markers["closed" if code == "65" else "open"] += 1
            if last_eye == code:
                markers["successiveSameEyeFiles"] = 1
            last_eye = code
        elif code == "2":
            require(label == "discontinuity")
            markers["discontinuities"] += 1
            markers["discontinuityFiles"] = 1
        elif code == "5":
            require("phot" in label.lower() and "stim" in label.lower())
            markers["photic"] += 1
            markers["photicFiles"] = 1
        else:
            markers["other"] += 1
    markers["bothEyeCodesFiles"] = int(seen == EYES.keys())
    markers["sameSampleFiles"] = int(markers["extraRowsAtSameSample"] > 0)
    return markers

def coverage(visits):
    summary = Counter()
    for person in visits.values():
        require(person and set(person) <= {"pre", "post"})
        if len(person) == 1:
            summary[next(iter(person)) + "Only"] += 1
            continue
        summary["both"] += 1
        (a, task_a), (b, task_b) = person["pre"], person["post"]
        summary["pairsDifferentChannels"] += a != b
        summary["pairsTaskNameDiffersFromRest"] += task_a != "rest" or task_b != "rest"
    return dict(summary)


def summarize(data):
    description = data["dataset_description.json"]
    require(sha256(description).hexdigest() == DESCRIPTION)
    meta = json.loads(description)
    require(meta["Name"] and meta["BIDSVersion"] == "1.8.0" and meta["License"] == "CC0" and
            meta["DatasetType"] == "raw" and meta["DatasetDOI"] == "doi:" + DOI)
    labels = participants(data["participants.tsv"])
    used = set(TOP)
    visits = defaultdict(dict)
    counts, events, channels = Counter(), Counter(), Counter()
    pointers, deficits, missing = {}, [], []
    common = None
    for path in sorted(p for p in data if p.endswith(MODALITY["eeg"])):
        match = PATH.fullmatch(path)
        require(match is not None)
        label, visit = match.groups()
        require(label in labels and visit not in visits[label])
        size, key = pointer(data[path])
        require(key not in pointers)
        pointers[key] = size
        base = f"{label}_ses-{visit}"
        session = f"{label}/ses-{visit}/"
        coords = session + "eeg/" + base
        stem = coords + "_task-rest"
        scans = session + base + "_scans.tsv"
        expected = {coords + "_coordsystem.json", coords + "_electrodes.tsv",
                    stem + "_eeg.json", stem + "_channels.tsv", stem + "_events.tsv", path}
        listed = rows(data[scans], ["filename"])
        require(len(listed) == len(expected) and {session + r["filename"] for r in listed} == expected)
        used.update(expected | {scans})

        info = json.loads(data[stem + "_eeg.json"])
        hz = info["SamplingFrequency"]
        require(hz == 200 and info["EEGReference"] == "common" and info["RecordingType"] == "continuous")
        table = rows(data[stem + "_channels.tsv"])
        electrodes = rows(data[coords + "_electrodes.tsv"])
        spatial = json.loads(data[coords + "_coordsystem.json"])
        require(spatial["EEGCoordinateSystem"] == "MNI305" and spatial["EEGCoordinateUnits"] == "mm")
        names = tuple(c["name"] for c in table)
        require(names == tuple(e["name"] for e in electrodes) and len(set(names)) == len(names))
        require(all(c["units"] == "uV" and c["sampling_frequency"] == str(hz) for c in table))
        kinds = Counter(c["type"] for c in table)
        require(set(kinds) <= {"EEG", "ECG"} and kinds["EEG"] == info["EEGChannelCount"] and
                kinds["ECG"] == info["ECGChannelCount"])
        require(all(info[k+"ChannelCount"] == 0 for k in ("EOG", "EMG", "Misc", "Trigger")))
        eeg = {c["name"] for c in table if c["type"] == "EEG"}
        common = eeg if common is None else common & eeg
        channels[(kinds["EEG"], kinds["ECG"])] += 1
        counts["filesMissingSomeCoordinates"] += any(e["x"] == "n/a" for e in electrodes)
        visits[label][visit] = (names, info["TaskName"])
        counts[visit] += 1
        counts["taskNameDiffersFromRest"] += info["TaskName"] != "rest"
        nominal, available, short = capacity(size, len(table), hz, info["RecordingDuration"])
        deficits.append(short)
        missing.append((nominal - available) / hz)
        counts["belowSignalBytesAlone"] += size < 2 * nominal * len(table)
        counts["wholeSecondCapacity"] += (size - 256*(1+len(table))) % (2*len(table)*hz) == 0
        counts["declaredSamples"] += nominal
        counts["declaredSeconds"] = counts["declaredSamples"] / hz
        events.update(count_events(data[stem + "_events.tsv"], hz, nominal, available))

    require(set(visits) == labels and used == data.keys() and len(pointers) == 121)
    require(sha256("\n".join(sorted(pointers)).encode()).hexdigest() == DECLARED_KEYS)
    require(len(labels) == 67 and sum(len(x) for x in visits.values()) == len(pointers))
    metadata_bytes = sum(len(raw) for p, raw in data.items() if not p.endswith(".edf"))
    return {
        "schema": "cerebro-second-candidate-v1", "accession": ACCESSION, "version": VERSION, "commit": COMMIT,
        "doi": DOI, "bidsVersion": meta["BIDSVersion"], "declaredLicense": meta["License"],
        "scope": "git-metadata-only", "decision": "hold",
        "gates": {"authorization": "not-assessed", "bidsValidator": "not-run", "payload": "unverified",
                  "format": "EDF", "annexKeyType": "SHA256E", "wholeReleaseWithin16Files": len(pointers) <= 16,
                  "partition": "not-assigned"},
        "descriptionSha256": DESCRIPTION, "gitTreeListingSha256": TREE, "metadataAndPointersSha256": METADATA,
        "declaredEdfKeySetSha256": DECLARED_KEYS,
        "inventory": {"trackedEntries": len(used), "metadataBytes": metadata_bytes,
                      "distinctEdfKeys": len(pointers), "declaredEdfBytes": sum(pointers.values()),
                      "largestEdfBytes": max(pointers.values()), "smallestEdfBytes": min(pointers.values()),
                      "logicalBytes": sum(pointers.values()) + metadata_bytes},
        "participants": {"distinctBidsCodes": len(labels), **coverage(visits)},
        "records": dict(counts), "channels": [{"eeg": k[0], "ecg": k[1], "files": n}
                                              for k, n in sorted(channels.items())],
        "commonEegNames": len(common), "events": dict(events),
        "nominalContinuousEdf": {"belowMinimumFiles": sum(n > 0 for n in deficits),
                                "shortfallMinBytes": min(deficits), "shortfallMaxBytes": max(deficits),
                                "durationGapMinSeconds": min(missing), "durationGapMaxSeconds": max(missing)}
    }


def inspect(root):
    return summarize(metadata(private(root)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(inspect(args.snapshot), allow_nan=False, indent=2, sort_keys=True))
    except (ValueError, TypeError, KeyError, OSError, ArithmeticError, csv.Error, subprocess.SubprocessError):
        parser.exit(1, "Candidate metadata check failed. No release decision issued.\n")
