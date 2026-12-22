"""Aggregate event-order controls on the frozen NEMAR Dreyer conversion."""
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
import sys
from tarfile import open as open_tar
from urllib.request import build_opener

import numpy as np

from graz_fetch import NoRedirect
from physionet_fetch import ensure, private

PLAN = "4e84dc7e4d2d2c2e6cec143d881717180566b160"
REVISION = "a8004c37af6c723f40d398bbf5b26b2ceaa83a4c"
PIN = "9cae37ec776500be4c4902714d3cd9be56818403088c9331cf0c41c7f0f70b05"
DOWNLOAD = "https://codeload.github.com/nemarDatasets/nm000250/tar.gz/"+REVISION
MATCH = re.compile(r"sub-(\d+)/ses-0/eeg/sub-\1_ses-0_task-imagery_acq-R([1-6])(acquisition|online)_run-(\d+)_events.tsv")
RULES = ("deficit", "switch", "left", "position")
COLUMNS = ["onset", "duration", "trial_type", "value", "sample"]
SEED, DRAWS = 20261220, 10000


def fetch():
    """Read bounded metadata in memory. Never extract an archive or follow member links."""
    with build_opener(NoRedirect).open(DOWNLOAD, timeout=60) as response:
        data = response.read(10000001)
        ensure(len(data) <= 10000000, "Unexpected metadata snapshot size")
    tables = {}
    with open_tar(fileobj=io.BytesIO(data), mode="r|gz") as archive:
        for index, member in enumerate(archive):
            ensure(index < 6000 and member.size < 2000000, "Archive limits exceeded")
            path = member.name.partition("/")[2]
            if not path.endswith("_events.tsv"):
                continue
            ensure(member.isfile() and 0 < member.size <= 5000 and path not in tables and
                   MATCH.fullmatch(path), "Invalid event member")
            tables[path] = archive.extractfile(member).read().decode("utf-8")
    return tables


def local(root):
    root = private(root)
    tables = {}
    for path in root.glob("sub-*/ses-0/eeg/*_events.tsv"):
        name = path.relative_to(root).as_posix()
        ensure(path.resolve() == path and path.is_file() and path.stat().st_size <= 5000 and
               MATCH.fullmatch(name) and len(tables) < 519, "Unexpected event table")
        tables[name] = path.read_bytes().decode("utf-8")
    return tables


def labels(text):
    rows = csv.DictReader(io.StringIO(text.removeprefix("\ufeff")), delimiter="\t")
    ensure(rows.fieldnames == COLUMNS, "Unexpected event columns")
    y = []
    end = previous = -1
    for row in rows:
        start, sample = float(row["onset"]), int(row["sample"])
        ensure(None not in row and math.isfinite(start) and start >= max(0, end) and sample > previous
               and float(row["duration"]) == 5, "Invalid event clock")
        ensure((row["trial_type"], row["value"]) in (("left_hand","1"), ("right_hand","2")),
               "Invalid cue mapping")
        y.append(int(row["value"])-1)
        end, previous = start+5, sample
    ensure(len(y) in (32, 40) and set(y) == {0, 1}, "Unexpected run length or support")
    return y


def verified(tables):
    payload = json.dumps(tables, sort_keys=True, separators=(",", ":")).encode()
    ensure(len(tables) == 519 and sha256(payload).hexdigest() == PIN, "Event inventory changed")
    unique = {}
    for name, content in sorted(tables.items()):
        match = MATCH.fullmatch(name)
        ensure(match is not None, "Invalid BIDS path")
        person, run = int(match[1]), int(match[2])
        ensure(match[3] == ("acquisition" if run <= 2 else "online") and int(match[4]) == run-1 and
               (person, run) not in unique, "Duplicate or mislabeled event table")
        unique[person,run] = labels(content)
    ensure({i for i,_ in unique} == set(range(1,88)) and
           Counter(map(len,unique.values())) == {32:1,40:518} and
           Counter(k for _,k in unique) == {1:87,2:87,3:87,4:87,5:86,6:85}, "Study drift")
    return [(i-1,k,y) for (i,k),y in sorted(unique.items()) if i <= 81]


def predict(rows):
    votes = np.zeros((6,40), dtype=int)
    for _,run,seq in rows:
        votes[run-1,:len(seq)] += 2*np.array(seq)-1
    results = []
    for person,run,seq in rows:
        y = np.array(seq)
        delta = 2*y-1
        deficit = np.r_[0,delta.cumsum()[:-1]] < 0
        switch = np.r_[0,1-y[:-1]]
        majority = votes[run-1,:len(y)]-delta > 0
        p = np.array([deficit,switch,np.zeros(len(seq)),majority],dtype=int)
        results.append([person,run,seq,p.tolist()])
    return results


def summarize(records):
    hist = np.zeros((81,4,2,2),dtype=np.int64)
    schedules = defaultdict(set)
    for person,_,seq,output in records:
        schedules[tuple(seq)].add(person)
        for j,rule in enumerate(output):
            np.add.at(hist[person,j],(seq,rule),1)
    support = hist.sum(axis=3)
    ensure(np.all(support>0), "Missing hand")
    h = np.diagonal(hist,axis1=2,axis2=3)
    personal = (h/support).mean(axis=2)
    rng = np.random.default_rng(SEED)
    draws = []
    for _ in range(DRAWS//250):
        ids = rng.integers(81,size=(250,81))
        recall = h[ids].sum(axis=1)/support[ids].sum(axis=1)
        draws.append(np.stack((recall.mean(axis=2),personal[ids].mean(axis=1)),axis=2))
    ci = np.quantile(np.vstack(draws),[.025,.975],axis=0)
    methods = {}
    for j,rule in enumerate(RULES):
        matrix = hist[:,j].sum(axis=0)
        methods[rule] = dict(confusion=matrix.tolist(),accuracy=float(matrix.trace()/matrix.sum()),
            balanced=float((h[:,j].sum(axis=0)/support[:,j].sum(axis=0)).mean()),
            equalPerson=float(personal[:,j].mean()),balanced95=ci[:,j,0].tolist(),
            equalPerson95=ci[:,j,1].tolist())
    return dict(runs=len(records),events=int(hist[:,0].sum()),
                sharedSchedules=sum(len(v)>1 for v in schedules.values()),rules=methods)


def analyze(tables):
    records = predict(verified(tables))
    subsets = dict(all=records,acquisition=[r for r in records if r[1]<=2],
                   feedback=[r for r in records if r[1]>2])
    scopes = {k:summarize(v) for k,v in subsets.items()}
    # Local process pipe only. Do not persist the event sequence or row predictions.
    packet = json.dumps(dict(records=records,scopes=scopes),allow_nan=False)
    result = subprocess.run(["node",str(Path(__file__).with_name("check_dreyer_cues.mjs"))],
                            input=packet, text=True, capture_output=True, timeout=90)
    ensure(result.returncode == 0 and result.stdout.strip() == "verified", "Independent check failed")
    return dict(schema="cerbro-dreyer-cues-v1",plan=PLAN,revision=REVISION,eventsSha256=PIN,
                doi="10.82901/nemar.nm000250",license="CC BY 4.0",identifiers=81,
                attribution="Dreyer et al. (2023), NEMAR nm000250, MOABB conversion. New cue analyses.",
                distributedRuns=519,distributedEvents=20752,bootstrap=dict(draws=DRAWS,seed=SEED),
                scopes=scopes)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--bids", type=Path)
    inputs.add_argument("--fetch", action="store_true", help="Read pinned public metadata in memory")
    args = parser.parse_args()
    try:
        print(json.dumps(analyze(fetch() if args.fetch else local(args.bids)),allow_nan=False,indent=2))
    except Exception:
        sys.exit("Cue audit stopped. Check the private BIDS events and pinned environment.")
