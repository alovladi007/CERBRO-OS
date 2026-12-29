"""Audit ds004148 task position and participant selection from published Git metadata only."""
import argparse
from collections import Counter
import csv
import io
import json
from pathlib import Path
import subprocess
import sys

from bids_brainvision_inventory import COMMIT, SESSIONS, TASKS, check, inspect
from bids_release_gate import digest_bytes, safe_git

LIB = Path(__file__).resolve().parents[1] / "web/lib"
FOLLOWUP = "f3ce98fa8e907b2498ebd359a1ea12f911a0964c"
CODES = {"eyesclosed": "EC", "eyesopen": "EO", "mathematic": "Subtraction",
         "memory": "Memory", "music": "Music"}
SOURCES = {
    "participants.tsv": "fefc3a5b0c4a28d3cb5370bb1d0ac9be2565ad70dbe8f94c82ff619460b01521",
    "participants.json": "8f4428f6eec77e1ce08b20cc858331433b029cc71761324d15996daddbefb451",
}
POSITIONS = range(1, 6)


def participants(tsv, dictionary, people):
    """An exact one-to-one join. Keep only age, sex and task positions in memory."""
    fields = {(session, task): f"{CODES[task]}_order_{session}"
              for session in SESSIONS for task in TASKS}
    check(dictionary["sex"]["Levels"] == {"f": "female", "m": "male"})
    check(dictionary["age"]["Units"] == "years old")
    levels = {str(k) for k in POSITIONS}
    check(all(set(dictionary[col]["Levels"]) == levels for col in fields.values()))
    reader = csv.DictReader(io.StringIO(tsv.decode("utf-8-sig")), delimiter="\t", strict=True)
    check(reader.fieldnames and len(set(reader.fieldnames)) == len(reader.fieldnames))
    result = {}
    for row in reader:
        person = row["participant_id"]
        check(None not in row and None not in row.values() and person in people and person not in result)
        check(row["sex"] in ("f", "m") and row["age"].isdigit() and 18 <= int(row["age"]) <= 100)
        order = {key: row[name] for key, name in fields.items()}
        for session in SESSIONS:
            check({order[session, task] for task in TASKS} == levels)
        result[person] = dict(age=int(row["age"]), female=row["sex"] == "f",
                              order={k: int(v) for k, v in order.items()})
    check(set(result) == people)
    return result


def position_control(rows, tasks, source):
    """Only other participants vote on each held-out session 3 position."""
    check(source in (SESSIONS[0], SESSIONS[-1]))
    check(len(rows) >= 2 and len(set(tasks)) == len(tasks) == 2)
    correct = ties = 0
    for i, row in enumerate(rows):
        votes = Counter((r["order"][source, task], task)
                        for j, r in enumerate(rows) if j != i for task in tasks)
        for task, other in (tasks, tasks[::-1]):
            rank = row["order"][SESSIONS[-1], task]
            difference = votes[rank, task] - votes[rank, other]
            correct += difference > 0
            ties += difference == 0
    return dict(correct=correct, ties=ties, trials=2 * len(rows))


def distribution(rows, task, sessions=SESSIONS):
    counts = Counter(r["order"][s, task] for r in rows for s in sessions)
    return [counts[k] for k in POSITIONS]


def demographics(rows):
    # Only the primary comparison gets this marginal summary. Never publish crossed strata.
    female = sum(r["female"] for r in rows)
    check(min(female, len(rows) - female) >= 5)
    return dict(people=len(rows), female=female, meanAgeYears=round(sum(r["age"] for r in rows) / len(rows), 2))


def compare_versions(root):
    """Compare Git modes, paths and object IDs without checking out data or invoking diff drivers."""
    check(safe_git(root, "rev-parse", "refs/tags/1.0.1^{commit}").decode().strip() == FOLLOWUP)
    changed = safe_git(root, "diff-tree", "--no-renames", "--no-ext-diff", "--no-textconv",
                       "--name-only", "-r", "-z", COMMIT, FOLLOWUP).split(b"\0")
    check(changed == [b"CHANGES", b"dataset_description.json", b""])
    old, new = (json.loads(safe_git(root, "cat-file", "blob", rev + ":dataset_description.json"))
                for rev in (COMMIT, FOLLOWUP))
    check(set(old) == set(new) and old["License"] == new["License"] == "CC0")
    keys = sorted(k for k in old if old[k] != new[k])
    check(keys == ["Acknowledgements", "Authors", "DatasetDOI"])
    return dict(version="1.0.1", commit=FOLLOWUP, changedFiles=["CHANGES", "dataset_description.json"],
                changedDescriptionKeys=keys)


def audit(root):
    summary, records = inspect(root)
    inventory = (LIB / "brainvision-inventory.mjs").read_text().split("export const inventory = ")[1]
    check(json.loads(json.dumps(summary)) == json.loads(inventory.strip().removesuffix(";")))
    versions = compare_versions(root)
    files = {name: safe_git(root, "cat-file", "blob", f"{COMMIT}:{name}") for name in SOURCES}
    check(all(digest_bytes(files[name]) == sha for name, sha in SOURCES.items()))
    people = participants(files["participants.tsv"], json.loads(files["participants.json"]),
                          {key[0] for key in records})
    all_positions = {task: [distribution(people.values(), task, [s]) for s in SESSIONS]
                     for task in TASKS}
    check(all(sum(v) == len(people) for session_rows in all_positions.values() for v in session_rows))
    pairs = []
    for pair in summary["contrasts"]:
        tasks = pair["tasks"]
        kept, excluded = [], []
        for person, row in people.items():
            selected = [records[person, visit, task] for visit in SESSIONS for task in tasks]
            flagged = any(r["mismatch"] or r["irregular"] for r in selected)
            (excluded if flagged else kept).append(row)
        check(len(kept) == pair["candidatePeople"])
        positions = [distribution(kept, task) for task in tasks]
        item = dict(tasks=tasks, people=len(kept), positions=positions, controls={
            "session1": position_control(kept, tasks, SESSIONS[0]),
            "session3": position_control(kept, tasks, SESSIONS[-1]),
        })
        if tasks == ("eyesclosed", "eyesopen"):
            item["selection"] = dict(retained=demographics(kept), excluded=demographics(excluded))
        pairs.append(item)
    return dict(schema="cerbro-brainvision-order-v1", accession=summary["accession"],
                version=summary["version"], commit=COMMIT, sourceSha256=SOURCES,
                scope="metadata-only", decision="hold", people=len(people), sessions=len(SESSIONS),
                comparisonRelease=versions, fullPositions=all_positions, contrasts=pairs)


def module(report):
    return ("// Wang et al. · OpenNeuro ds004148 v1.0.0 (CC0). Generated by scripts/brainvision_order.py.\n"
            "export const orderAudit = " + json.dumps(report, ensure_ascii=True, indent=2) + ";\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--module", action="store_true", help="Write the browser module to stdout")
    args = parser.parse_args()
    try:
        result = audit(args.snapshot)
        print(module(result) if args.module else json.dumps(result, indent=2) + "\n", end="")
    except (ValueError, KeyError, IndexError, TypeError, csv.Error, OSError, subprocess.SubprocessError):
        sys.exit("No audit. Verify both ds004148 tags, participant dictionary, metadata and inventory.")
