"""Reconcile ds004148 JSON channel types, TSV montage and published annex sizes offline."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import sys

from bids_brainvision_inventory import COMMIT, TASKS, SESSIONS, blobs, check, git_entries, inspect
from bids_release_gate import safe_git

SCHEMA = "cerbro-brainvision-audit-v1"
SAMPLES = 300 * 500
CHANNELS = 61
EXPECTED = SAMPLES * CHANNELS * 4  # byte count required by the frozen IEEE_FLOAT_32 reader
OTHER = ("ECGChannelCount", "EMGChannelCount", "EOGChannelCount", "TriggerChannelCount")
LIB = Path(__file__).resolve().parents[1] / "web/lib"


def category(record, sidecar):
    """Only describe observed differences. Never repair or reclassify channels."""
    check(all(type(sidecar[key]) is int and sidecar[key] >= 0
              for key in ("EEGChannelCount", "MiscChannelCount", *OTHER)))
    check(sum(sidecar[key] for key in OTHER) == 0 and sidecar["EEGReference"] == "FCz")
    eeg, misc = sidecar["EEGChannelCount"], sidecar["MiscChannelCount"]
    check(record["count"] == eeg and (eeg, misc) in {(60, 1), (61, 0), (64, 0)})
    check(len(record["channels"]) == CHANNELS)
    check(record["mismatch"] == (eeg != CHANNELS))
    size_flag = record["signalBytes"] != EXPECTED
    # If the two tests ever differ, stop for manual review. Do not change the frozen cohort.
    check(size_flag == record["irregular"] and record["signalBytes"] > 0)
    return ("type" if eeg + misc == CHANNELS and misc else
            "total" if eeg + misc != CHANNELS else "match"), size_flag


def summarize(rows):
    """Count distinct affected people, including flags on different recordings."""
    people = defaultdict(set)
    counts = Counter()
    for person, kind, size_flag in rows:
        flags = people[person]
        counts[kind] += 1
        if kind != "match":
            flags.add("channels")
        if size_flag:
            flags.add("size")
            counts["size"] += 1
            counts["overlap"] += int(kind != "match")
    return dict(records=len(rows), typeOnlyDisagreement=counts["type"],
                totalDisagreement=counts["total"], sizeMismatch=counts["size"],
                bothFlags=counts["overlap"], people=dict(
                    channelOnly=sum(f == {"channels"} for f in people.values()),
                    sizeOnly=sum(f == {"size"} for f in people.values()),
                    both=sum(len(f) == 2 for f in people.values()),
                    noFlags=sum(not f for f in people.values())))


def audit(root):
    summary, records = inspect(root)
    original = (LIB / "brainvision-inventory.mjs").read_text().split("export const inventory = ")[1]
    check(json.loads(json.dumps(summary)) == json.loads(original.strip().removesuffix(";")))
    description = safe_git(root, "show", f"{COMMIT}:dataset_description.json")
    check(json.loads(description)["License"] == "CC0")
    entries = git_entries(root)
    raw = blobs(root, {p: entry for p, entry in entries.items() if p.endswith("_eeg.json")})
    montage = {tuple(r["channels"]) for r in records.values()}
    check(len(montage) == 1 and set(("O1", "Oz", "O2", "Pz")) <= set(next(iter(montage))))
    rows = []
    by_task = defaultdict(list)
    sizes = Counter()
    for (person, visit, task), record in records.items():
        sidecar = json.loads(raw[entries[record["stem"] + "_eeg.json"][1]])
        kind, size_flag = category(record, sidecar)
        row = (person, kind, size_flag)
        rows.append(row)
        by_task[task].append(row)
        if size_flag:
            sizes[task, visit, record["signalBytes"]] += 1

    def checked(rows, reference):
        result = summarize(rows)
        check(result["records"] == reference["recordings"])
        check(result["sizeMismatch"] == reference["irregularBytes"])
        check(result["typeOnlyDisagreement"] + result["totalDisagreement"] == reference["countMismatch"])
        check(sum(result["people"].values()) == summary["people"])
        if "candidatePeople" in reference:
            check(result["people"]["noFlags"] == reference["candidatePeople"])
        return result

    pairs = []
    for pair in summary["contrasts"]:
        a, b = pair["tasks"]
        pairs.append(dict(tasks=[a, b], **checked(by_task[a] + by_task[b], pair)))
    check(set(by_task) == set(TASKS) and all(len(v) == len(SESSIONS)*summary["people"] for v in by_task.values()))
    return dict(schema=SCHEMA, accession=summary["accession"], version=summary["version"],
                commit=COMMIT, descriptionSha256=hashlib.sha256(description).hexdigest(),
                scope="metadata-only", decision="hold", expectedSignalBytes=EXPECTED,
                channelOrders=len(montage), totals=checked(rows, summary), contrasts=pairs,
                sizeExceptions=[dict(task=t, session=s, bytes=b, records=n)
                                for (t, s, b), n in sorted(sizes.items())])


def module(report):
    return ("// Wang et al. · OpenNeuro ds004148 v1.0.0 (CC0). Generated by scripts/brainvision_audit.py.\n"
            "export const audit = " + json.dumps(report, indent=2) + ";\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--module", action="store_true", help="Emit the aggregate browser module")
    args = parser.parse_args()
    try:
        result = audit(args.snapshot)
        print(module(result) if args.module else json.dumps(result, indent=2) + "\n", end="")
    except (ValueError, KeyError, OSError, TypeError, IndexError):
        sys.exit("No report. Check the pinned release metadata and inventory.")
