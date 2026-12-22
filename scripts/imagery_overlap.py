"""Verify same-trial motor imagery corrections with an independent ridge solve."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

import numpy as np

from packed_imagery import recording
from physionet_fetch import PIN, INDEX, inventory, ensure, private, verified

ROOT = Path(__file__).resolve().parents[1]
METHODS = {"timing": ["pre", "post"], "order": ["sequence", "post"],
           "personalization": ["frozen", "personal"]}
CELLS = ("bothCorrect", "corrected", "lost", "bothWrong")


def reference():
    source = (ROOT/"web/lib/motor-imagery-evidence.mjs").read_text(encoding="utf-8")
    ref = json.loads(source.split("export const evidence = ", 1)[1].strip().removesuffix(";"))
    ensure(ref["indexSha256"] == PIN and ref["files"] == 327, "Wrong release")
    for file, key in (("physionet_imagery.py", "scriptSha256"), ("physionet_controls.py", "controlsSha256")):
        ensure(sha256((ROOT/"scripts"/file).read_bytes()).hexdigest() == ref[key], "Source drift")
    return ref


def groups(root, ref, *, enrich=None):
    """Use the frozen MNE reader. Do not write expanded EDFs to the cache."""
    import physionet_imagery as study
    root = private(root)
    checks = inventory(verified(root/INDEX, PIN), imagery=True)
    ensure(study.PROTOCOL == ref["protocol"], "Imagery protocol changed")
    train, test, seen = [], [], set()
    audit = Counter(dict.fromkeys(ref["audit"], 0))
    for subject in study.SUBJECTS:
        rows = []
        for run in study.RUNS:
            name = f"{subject}R{run:02}.edf"
            raw = recording(root/name, checks[name])
            audit["bytes"] += len(raw)
            item = study.read(raw)
            if item is None:
                audit["invalidRuns"] += 1
                continue
            local, events = item
            key = sha256(local.tobytes()).digest()
            ensure(key not in seen, "Duplicate local signals")
            seen.add(key)
            accepted = study.trials(local, events, run, audit)
            if enrich is not None and accepted:
                enrich(raw, local, events, accepted)
            rows.extend(accepted)
        if study.eligible(rows):
            (train if subject in study.TRAIN else test).append(rows)
        else:
            audit["excluded"] += 1
            audit["excludedTrials"] += len(rows)
    ensure(dict(audit) == ref["audit"], "Different screening counts")
    ensure([len(train), len(test), sum(map(len, train)), sum(map(len, test))] ==
           [ref[k] for k in ("train", "test", "trainTrials", "testTrials")], "Different cohort")
    return train, test


def decoder(rows, key):
    """Augmented least squares with a separate unpenalized intercept."""
    x = np.array([r[key] for r in rows], dtype=float)
    y = np.array([r["label"] for r in rows], dtype=float)
    ensure(x.ndim == 2 and np.isfinite(x).all() and set(y) == {-1, 1}, "Invalid training rows")
    mean, sd = x.mean(axis=0), x.std(axis=0)
    sd[sd < 1e-10] = 1
    design = np.column_stack((np.ones(len(x)), (x-mean)/sd))
    penalty = np.column_stack((np.zeros(x.shape[1]), np.sqrt(10)*np.eye(x.shape[1])))
    beta = np.linalg.lstsq(np.vstack((design, penalty)), np.r_[y, np.zeros(x.shape[1])], rcond=None)[0]

    def predict(held):
        score = beta[0] + ((np.array([r[key] for r in held])-mean)/sd)@beta[1:]
        ensure(np.isfinite(score).all(), "Invalid score")
        return np.where(score >= 0, 1, -1)
    return predict


def summarize(train, test, *, clusters=None):
    pooled = [r for group in train for r in group]
    frozen = {key: decoder(pooled, key) for key in ("pre", "post", "sequence")}
    pairs = {name: np.zeros((2, 4), dtype=np.int64) for name in METHODS}
    changes = {key: dict(total=0, pre=0, post=0) for key in ("switch", "repeat")}
    scores = {key: [] for key in (*frozen, "personal", "frozen")}
    for person in test:
        y = np.array([r["label"] for r in person])
        prev = np.array([r["sequence"][0] for r in person])
        ensure(set(y) == {-1, 1} and np.isin(prev, [-1, 0, 1]).all(), "Invalid labels")
        ensure(all(r["run"] in (4, 8, 12) for r in person), "Invalid run")
        hit = {k: model(person) == y for k, model in frozen.items()}
        for name, mask in (("switch", y == -prev), ("repeat", y == prev)):
            changes[name]["total"] += int(mask.sum())
            for k in ("pre", "post"):
                changes[name][k] += int(hit[k][mask].sum())
        final = np.array([r["run"] == 12 for r in person])
        calibrate = decoder([r for r in person if r["run"] in (4, 8)], "post")
        hit["personal"] = calibrate([r for r in person if r["run"] == 12]) == y[final]
        hit["frozen"] = hit["post"][final]
        for name, (a, b) in METHODS.items():
            truth = y[final] if name == "personalization" else y
            # Failure of A contributes one bit, failure of B contributes two.
            code = (~hit[a]).astype(int) + 2*(~hit[b])
            if clusters is not None:
                clusters[name].append(np.bincount(code, minlength=4))
            for i, label in enumerate((-1, 1)):
                side = truth == label
                ensure(side.any(), "Missing side")
                pairs[name][i] += np.bincount(code[side], minlength=4)
        for key, values in hit.items():
            truth = y[final] if key in ("personal", "frozen") else y
            scores[key].append(float(np.mean([values[truth == side].mean() for side in (-1, 1)])))
    counts = {name: [dict(zip(CELLS, row, strict=True)) for row in table.tolist()]
              for name, table in pairs.items()}
    return counts, changes, scores


def checked_report(train, test, ref, *, clusters=None):
    pairs, changes, scores = summarize(train, test, clusters=clusters)
    ensure(changes == ref["exploratory"]["transitions"], "Transition disagreement")
    for name, (a, b) in METHODS.items():
        for i, row in enumerate(pairs[name]):
            for key, other in ((a, "lost"), (b, "corrected")):
                m = ref["models"][key]["confusion"][i]
                ensure(sum(row.values()) == sum(m) and row["bothCorrect"]+row[other] == m[i],
                       "Confusion mismatch")
    for name, values in scores.items():
        v, m = np.asarray(values), ref["models"][name]
        above, below = int((v > .5+1e-12).sum()), int((v < .5-1e-12).sum())
        ensure(len(v) == ref["test"] and abs(v.mean()-m["balancedAccuracy"]) < 1e-8 and
               (above, below, len(v)-above-below) == (m["above"], m["below"], m["tied"]),
               "Participant summary mismatch")
    return dict(schema="cerbro-imagery-pairs-v1", protocol=ref["protocol"], indexSha256=PIN,
                files=ref["files"], participants=ref["test"], attribution=ref["attribution"],
                doi=ref["doi"], license=ref["license"], sides=["left", "right"], contrasts=METHODS,
                scope=dict(timing=[4, 8, 12], order=[4, 8, 12], personalization=[12]),
                pairs=pairs, transitions=changes)


def check_export(path, report):
    private(path.parent)
    ensure(path.is_file() and not path.is_symlink() and 1 <= path.stat().st_size <= 16384,
           "Invalid aggregate report")
    def unique(items):
        ensure(len(dict(items)) == len(items), "Duplicate field")
        return dict(items)
    data = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)
    ensure(json.dumps(data, sort_keys=True, allow_nan=False) == json.dumps(report, sort_keys=True),
           "Replay reports disagree")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--compare", type=Path, help="Browser aggregate from the same release")
    args = parser.parse_args()
    try:
        evidence = reference()
        result = checked_report(*groups(args.root, evidence), evidence)
        if args.compare:
            check_export(args.compare, result)
        print(json.dumps(result, allow_nan=False, indent=2, sort_keys=True))
    except (ValueError, RuntimeError, OSError, ImportError, KeyError, IndexError):
        sys.exit("Replay stopped. Check local study dependencies, release files and comparison report.")
