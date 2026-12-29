"""Subject-blocked summaries and repeat-visit checks for the frozen Lausanne audit."""
from collections import Counter, defaultdict
import csv
from math import factorial
import pickletools
import re

import numpy as np

from aneurysm_source import STAGES, ensure, visit_order

SEEDS = {"primary": 394901, "replication": 394902, "voxelwise": 394903, "weak": 394904, "unknown": 394905}
MEASURES = ("ceiling", "dice", "gap", "jaccard", "clipped", "iStepMm", "jStepMm", "kStepMm")


def membership(raw):
    """Recognize the literal string-list grammar in the two published files. Never load a pickle."""
    ensure(len(raw) <= 8192, "Oversized membership object")
    ops = [(op.name, arg, pos) for op, arg, pos in pickletools.genops(raw)]
    names = [name for name, _, _ in ops]
    ensure(names[:4] == ["PROTO", "EMPTY_LIST", "BINPUT", "MARK"] and
           names[-2:] == ["APPENDS", "STOP"] and ops[-1][-1] == len(raw)-1 and
           ops[2][1] == 0 and len(ops) % 2 == 0, "Unexpected membership encoding")
    members = set()
    for i in range(4, len(ops)-2, 2):
        op, text, _ = ops[i]
        memo, index, _ = ops[i+1]
        ensure(op == "BINUNICODE" and memo in ("BINPUT", "LONG_BINPUT") and index == len(members)+1 and
               re.fullmatch(r"sub-\d+_ses-\d{8}", text), "Invalid assignment literal")
        visit = tuple(text.split("_"))
        ensure(visit not in members, "Duplicate assignment")
        members.add(visit)
    return members


def methods(assignments, visits):
    """An unverified assignment invalidates classification for everyone, even apparent partial matches."""
    unknown = {p: "unknown" for p, _ in visits}
    try:
        if len(assignments) != 2:
            return unknown
        voxel, weak = map(membership, assignments)
    except (ValueError, TypeError, IndexError, OverflowError, UnicodeError):
        return unknown
    a, b = {p for p, _ in voxel}, {p for p, _ in weak}
    if a & b or (len(a), len(b)) != (38, 246) or voxel | weak != set(visits):
        return unknown
    return {p: ("voxelwise" if p in a else "weak") for p in unknown}


def split(visits):
    ids = sorted({p for p, _ in visits}, key=visit_order)
    ensure(len(ids) == 156, "Wrong subject count")
    return {"primary": ids[52:], "replication": ids[:52]}


def metric_row(raw):
    rows = list(csv.reader(raw.decode("ascii").splitlines(), strict=True))
    ensure(len(rows) == 2 and rows[0] == ["neigh_corr", "mut_inf"] and len(rows[1]) == 2,
           "Unrecognized metric columns")
    pair = [float(value) for value in rows[1]]
    ensure(np.isfinite(pair).all(), "Nonfinite registration value")
    return pair


def assignment_tail(cost):
    """Exact count for all whole-vector permutations by assigned-column bit set and summed cost."""
    n = len(cost)
    ensure(2 <= n <= 10 and cost.shape == (n, n) and cost.dtype.kind in "iu" and np.all(cost >= 0),
           "Expected a small square integer cost matrix")
    actual = int(np.trace(cost))
    frontier = {0: Counter({0: 1})}
    for row in cost.tolist():
        following = defaultdict(Counter)
        for used, counts in frontier.items():
            for col, d in enumerate(row):
                bit = 1 << col
                if not used & bit:
                    nxt = following[used | bit]
                    for total, number in counts.items():
                        nxt[total+d] += number
        frontier = following
    totals = frontier[(1 << n)-1]
    ensure(sum(totals.values()) == factorial(n), "Permutation count mismatch")
    extreme = sum(number for score, number in totals.items() if score <= actual)
    return {"permutations": factorial(n), "noLarger": extreme, "fraction": extreme/factorial(n)}


def repeat_registration(pairs):
    """Each row contains a first/last pair, both registrations and both published metrics."""
    x = np.asarray(pairs, dtype=np.float64)
    ensure(x.shape == (10, 2, 2, 2) and np.isfinite(x).all(), "Ten complete registration pairs required")
    n = len(x)
    # Twice the one-based midrank equals 2 * strictly lower + tie size + 1.
    ranks = 2*(x[None, :] < x[:, None]).sum(axis=1) + (x[None, :] == x[:, None]).sum(axis=1) + 1
    ensure(np.all(ranks.sum(axis=0) == n*(n+1)), "Unexpected rank totals")
    cost = np.abs(ranks[:, 0, None]-ranks[None, :, 1]).sum(axis=3)

    def summarize(values, variables):
        scale = variables*2*(n-1)
        observed = int(np.trace(values))
        within = observed/(n*scale)
        between = (int(values.sum())-observed)/(n*(n-1)*scale)
        return {"within": within, "between": between, "betweenMinusWithin": between-within}

    all_cost = cost.sum(axis=2)
    return {"pairs": n, "offDiagonalPairs": n*(n-1),
            "stages": {stage: summarize(cost[:, :, i], 2) for i, stage in enumerate(STAGES)},
            "combined": summarize(all_cost, 4), "exactTail": assignment_tail(all_cost)}


def repeat_burden(repeats, volumes):
    ratios = []
    for p, (first, last) in repeats.items():
        a, b = volumes.get((p, first)), volumes.get((p, last))
        if a is not None and b is not None:
            ensure(np.isfinite([a, b]).all() and min(a, b) > 0, "Invalid visit volume")
            ratios.append(2*abs(a-b)/(a+b))
    return {"pairs": len(ratios),
            "medianAbsoluteRelativeChange": float(np.median(ratios)) if len(ratios) >= 10 else None}


def summarize(group, people, visits, scores):
    """Within-visit mean of masks, then mean visits per person, then equal person weights."""
    individuals = []
    counts = dict(expectedIdentifiers=len(people), identifiers=0, visits=0, masks=0)
    for person in people:
        keys = [key for key in visits if key[0] == person]
        ensure(keys, "Missing visit in a fixed group")
        if any(key not in scores for key in keys):
            continue
        size = sum(len(visits[key]) for key in keys)
        ensure(all(len(scores[key]) == len(visits[key]) for key in keys), "Partial visit summaries")
        individuals.append(np.mean([np.mean(scores[key], axis=0) for key in keys], axis=0))
        counts["visits"] += len(keys)
        counts["masks"] += size
    counts["identifiers"] = len(individuals)
    counts["directions"] = 6*counts["masks"]
    if len(individuals) < 10:
        return {**counts, "status": "withheld"}
    rows = np.asarray(individuals)
    ensure(rows.shape == (len(individuals), len(MEASURES)) and np.isfinite(rows).all() and
           np.allclose(rows[:, 0]-rows[:, 1], rows[:, 2], atol=1e-12, rtol=0), "Unexpected summary")
    rng = np.random.Generator(np.random.PCG64(SEEDS[group]))
    gaps = rows[:, 2]
    draws = np.concatenate([gaps[rng.integers(len(gaps), size=(500, len(gaps)))].mean(axis=1)
                            for _ in range(20)])
    return {**counts, "status": "measured",
            "means": dict(zip(MEASURES, rows.mean(axis=0).tolist())),
            "gap95": np.quantile(draws, [.025, .975], method="linear").tolist()}


def summaries(visits, scores, groups):
    ids = sorted({p for p, _ in visits}, key=visit_order)
    assignments = split(visits)
    for method in sorted({groups[p] for p in ids}):
        assignments[method] = [p for p in ids if groups[p] == method]
    return {key: summarize(key, members, visits, scores) for key, members in assignments.items()}
