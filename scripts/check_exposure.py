"""Offline comparison of independently pinned participant and recording inventories."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys

from physionet_fetch import ensure, private

LIMIT = 64*1024*1024
TOKEN = re.compile(r"[0-9a-f]{64}")
FIELDS = {"schema","namespace","coverage","role","records"}


def unique(items):
    out = {}
    for k,v in items:
        ensure(k not in out, "Ambiguous field")
        out[k] = v
    return out


def inventory(path, expected, role):
    """Pins must come from an independent record. Never print identifiers or digests."""
    private(path.parent)
    ensure(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= LIMIT,
           "Unsafe inventory")
    with path.open("rb") as f:
        raw = f.read(LIMIT+1)
    ensure(len(raw)<=LIMIT and TOKEN.fullmatch(expected) and sha256(raw).hexdigest() == expected,
           "Unpinned input")
    obj = json.loads(raw.decode("utf8"), object_pairs_hook=unique)
    ensure(isinstance(obj,dict) and set(obj)==FIELDS and obj["schema"]=="cerbro-exposure-v1" and
           obj["role"] == role and obj["coverage"] in ("complete","partial") and
           isinstance(obj["namespace"],str) and TOKEN.fullmatch(obj["namespace"]) and
           isinstance(obj["records"],list) and 0 < len(obj["records"]) <= 300000,
           "Malformed manifest")
    ensure(role=="pretraining" or obj["coverage"]=="complete", "Incomplete local partition")
    people,recordings = set(),set()
    for row in obj["records"]:
        ensure(isinstance(row,dict) and set(row)=={"person","recording"} and
               all(isinstance(v,str) and TOKEN.fullmatch(v) and len(set(v))>1 for v in row.values()),
               "Invalid inventory row")
        ensure(row["recording"] not in recordings and row["recording"]!=row["person"],
               "Duplicate recording or token misuse")
        people.add(row["person"])
        recordings.add(row["recording"])
    return obj["namespace"], obj["coverage"], people, recordings


def overlap(a,b):
    people = "unknown" if a[0]!=b[0] else ("present" if not a[2].isdisjoint(b[2]) else "noneListed")
    recordings = "present" if not a[3].isdisjoint(b[3]) else "noneListed"
    if "present" in (people,recordings):
        status = "overlap"
    elif people=="unknown" or "partial" in (a[1],b[1]):
        status = "unresolved"
    else:
        status = "noListedOverlap"
    return dict(status=status,people=people,recordings=recordings)


def run(training, evaluation, pretraining=None):
    a = inventory(*training,"training")
    b = inventory(*evaluation,"evaluation")
    result = dict(schema="cerbro-exposure-report-v1",probe=overlap(a,b),
                  pretraining=dict(status="unresolved",people="unknown",recordings="unknown"))
    if pretraining is not None:
        result["pretraining"] = overlap(inventory(*pretraining,"pretraining"),b)
    result["requiresReview"] = any(result[k]["status"]!="noListedOverlap" for k in ("probe","pretraining"))
    return result


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("training","evaluation","pretraining"):
        parser.add_argument("--"+key,nargs=2,metavar=("MANIFEST","EXPECTED_SHA256"),required=key!="pretraining")
    args = parser.parse_args()
    try:
        result = run(*[(Path(v[0]),v[1]) if v else None for v in
                       (args.training,args.evaluation,args.pretraining)])
        print(json.dumps(result,allow_nan=False,sort_keys=True))
        sys.exit(1 if result["requiresReview"] else 0)
    except Exception:
        print("Inventory check failed. No source fields exported.", file=sys.stderr)
        sys.exit(2)
