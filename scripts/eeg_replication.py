"""Offline evaluation on a reviewed external set of EMN-2-compatible Pz summaries."""
from datetime import date
import csv
import io
import json
from pathlib import Path
import re
import sys

import numpy as np

from human_eeg import (SOURCE, PROTOCOL, FEATURES, TIMES, DIGEST, table, summary_pairs,
                       ridge_map, summarize, digest, require)

CLEARANCES = ("independentInvestigators", "participantsDisjoint", "protocolMatched",
              "privacyCleared", "processingCleared", "publicReleaseVerified")


def authorize(review):
    require(isinstance(review, dict) and all(review.get(k) is True for k in CLEARANCES))
    require(review.get("protocolCommit") == PROTOCOL and review.get("license") == "CC0-1.0")
    for k in ("reviewer", "laboratory", "version", "doi", "reviewedOn", "expiresOn", "sha256"):
        require(isinstance(review.get(k), str) and review[k].strip() == review[k] and review[k])
    require(date.fromisoformat(review["reviewedOn"]) <= date.today() <= date.fromisoformat(review["expiresOn"]))
    require(re.fullmatch(r"10\.\d{4,9}/[A-Za-z0-9._/-]+", review["doi"]))
    require(not review["doi"].lower().startswith(SOURCE.lower()))
    require(re.fullmatch("[0-9a-f]{64}", review["sha256"]) and review["sha256"] != DIGEST)


def external(blob, review, train):
    authorize(review)
    require(digest(blob) == review["sha256"])
    rows = csv.DictReader(io.StringIO(blob.decode("utf-8-sig")), strict=True)
    require(rows.fieldnames == ["id", "Time", "channel", *FEATURES])
    pairs = {}
    seen = {tuple(v) for v in train.reshape(-1, len(FEATURES))}
    for row in rows:
        require(None not in row and all(row.values()) and row["channel"] == "PZ")
        key, time = row["id"].strip(), row["Time"]
        require(key and time in TIMES and time not in pairs.setdefault(key, {}))
        values = tuple(float(row[k]) for k in FEATURES)
        require(np.isfinite(values).all() and values not in seen)
        seen.add(values)
        pairs[key][time] = values
    require(10 <= len(pairs) <= 1000 and all(len(pair) == 2 for pair in pairs.values()))
    test = np.array([[pair[t] for t in TIMES] for pair in pairs.values()])
    scores = ridge_map(train, test).sum(axis=-1)
    require(np.isfinite(scores).all())
    return dict(scope="external-research-private", protocolCommit=PROTOCOL, labels=TIMES,
                study=review["doi"], version=review["version"], sha256=review["sha256"],
                discoverySha256=DIGEST, trainingParticipants=len(train), primary=summarize(scores > 0))


def run(discovery, other, review):
    require(review.stat().st_size <= 16384)
    record = json.loads(review.read_bytes())
    authorize(record)
    require(discovery.stat().st_size == 26952 and other.stat().st_size <= 4194304)
    training = summary_pairs(table(discovery.read_bytes()))
    require(len(training) == 35)
    return external(other.read_bytes(), record, np.array(list(training.values())))


if __name__ == "__main__":
    try:
        print(json.dumps(run(*map(Path, sys.argv[1:])), allow_nan=False, sort_keys=True))
    except Exception:
        sys.exit("Check review, discovery CSV and external data in the private environment.")
