"""Count sensitivity to the all-visits metadata screen. No signal payloads or subject output."""
import itertools
import json
from pathlib import Path
import sys

from bids_brainvision_inventory import inspect, TASKS, SESSIONS, check

LIB = Path(__file__).resolve().parents[1]/"web/lib"


def retention(records, tasks):
    people = sorted({person for person, _, _ in records})
    check(len(tasks) == len(set(tasks)) == 2 and set(tasks) <= set(TASKS))
    visits = []
    joint = set(people)
    direct = 0
    for person in people:
        rows = [records[person, visit, task] for visit in SESSIONS for task in tasks]
        direct += all(not r["mismatch"] and not r["irregular"] for r in rows)
    for visit in SESSIONS:
        clean = []
        for task in tasks:
            clean.append({person for person in people
                          if not (records[person, visit, task]["mismatch"] or
                                  records[person, visit, task]["irregular"])})
        eligible = clean[0] & clean[1]
        joint &= eligible
        visits.append(dict(both=len(eligible), retained=len(joint)))
    check(len(joint) == direct)
    return visits


def review(root):
    summary, records = inspect(root)
    canonical = (LIB/"brainvision-inventory.mjs").read_text().split("export const inventory = ")[1]
    check(json.loads(json.dumps(summary)) == json.loads(canonical.strip().removesuffix(";")))
    rows = []
    for pair, expected in zip(itertools.combinations(TASKS, 2), summary["contrasts"], strict=True):
        visits = retention(records, pair)
        check(pair == expected["tasks"] and visits[-1]["retained"] == expected["candidatePeople"])
        rows.append(dict(tasks=pair, visits=visits))
    return dict(schema="cerbro-visit-screen-v1", commit=summary["commit"], contrasts=rows)


if __name__ == "__main__":
    try:
        print(json.dumps(review(Path(sys.argv[1])), indent=2))
    except Exception:
        sys.exit("No output. Verify the pinned metadata checkout and original inventory.")
