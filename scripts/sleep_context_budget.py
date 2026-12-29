"""One offline candidate for the prespecified sleep-context benchmark.

Before releasing any numbers, obtain byte-identical candidate files from
two fresh serial invocations. Use Linux CPython 3.12 in the locked encoder
environment. Run from the repository root with fresh private output paths.

    set -euC
    umask 077
    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
    export NUMEXPR_NUM_THREADS=1 BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 MALLOC_ARENA_MAX=1
    for trial in 1 2
    do
        "$PYTHON" -I -B scripts/sleep_context_budget.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/candidate-$trial.json"
    done
    cmp "$PRIVATE/candidate-1.json" "$PRIVATE/candidate-2.json"

The inputs are authorized existing private caches. The CLI reports a
single candidate and checks peak RSS. Publication still requires the
separate process comparison and a review of the group-only result.
"""
from hashlib import sha256
import itertools
import json
import os
from pathlib import Path
import sys
from typing import NamedTuple

THREADS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS",
           "NUMEXPR_NUM_THREADS", "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
if __name__ == "__main__":
    for variable in THREADS:
        os.environ[variable] = "1"
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np

import sleep_review_budget as old
from sleep_review_budget import ensure, linear, mix, private, transfer

PROTOCOL = "c6a9324fd499d761ee98706117b7853379da62c0"
PARENT_SHA = "de1651c39febfd74f22adb4ee8b4415219f73ecae68db9f415baf9efe96fd6e1"
PLAN = "docs/SLEEP-CONTEXT-BUDGET-PLAN.md"
PARENT = "web/lib/sleep-review-budget-evidence.mjs"
PINS = {
    PLAN: "da37a93eac57c73b9eaba27b08dd7f085c8bdbceab02bb5a868809c5e532bd6e",
    PARENT: "5b98d505f02b5f794c25c5a00bce94d66907e33ac7f566a8d77f7a20a3f28e40",
    "scripts/sleep_review_budget.py": "69193d637916d788a2a7d90023e6484bb2aef30cd38c72e2a734c73bab55c904",
    "scripts/eeg_continue.py": "d1af6d3d81807a982c7d3e4904e533e60523c915b6307572301d27fcd9827f2d",
    "scripts/sleep-epochs.sha256": "0c14705018de0d2835821ec0bb47a15155ccc01be83333b4ef056d851ef8585a",
    "web/lib/sleep-evidence.mjs": "4856cbc7f53272cfb1d4c0e4848873052e80ca3c1145ac7e969a19041a1a990d",
}
DRAWS, SEED = 10000, 822
LIMIT_KIB = 260 * 1024
POLICIES = ("rank", "packed", "matched", "expanded")


def encode(report):
    return (json.dumps(report, sort_keys=True, indent=2, allow_nan=False) + "\n").encode()


def references():
    for name, digest in PINS.items():
        path = mix.ROOT / name
        ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 1_000_000 and
               sha256(path.read_bytes()).hexdigest() == digest, "Context input pin mismatch")
    study, prior = old.references()
    data = (mix.ROOT / PARENT).read_text(encoding="utf-8").strip()
    reference = json.loads(data.removeprefix("export const reviewBudget = ").removesuffix(";"))
    ensure(sha256(encode(reference)).hexdigest() == PARENT_SHA and reference["protocol"] == old.PROTOCOL
           and reference["index"] == study["index"] and reference["features"] == study["sourceFeatures"]
           and reference["bootstrap"] == dict(draws=old.DRAWS, seed=old.SEED, unit="participant"),
           "Parent commitment mismatch")
    return study, prior, reference, sha256(Path(__file__).read_bytes()).hexdigest()


def positions(progress, length):
    ensure(type(length) is int and 1 <= length <= 2880 and progress.ndim == 1
           and 0 < len(progress) <= length and progress.dtype.kind == "f" and np.isfinite(progress).all()
           and ((progress >= 0) & (progress < 1)).all(), "Invalid recording grid")
    scaled = progress * length
    grid = tuple(map(int, np.floor(scaled)))
    ensure(grid == tuple(round(float(p)*length - .5) for p in progress)
           and np.allclose(scaled, np.array(grid) + .5, atol=1e-9, rtol=0)
           and all(i < j for i, j in zip(grid, grid[1:])), "Unordered or invalid positions")
    return grid


def weight_map(length, ranked, cap):
    ensure(type(length) is int and 1 <= length <= 2880 and type(cap) is int and 0 <= cap <= length
           and len(ranked) == len(set(ranked)) and all(type(p) is int and 0 < p < length-1 for p in ranked),
           "Invalid focal candidates")
    return {p: len(ranked)-i for i, p in enumerate(ranked)}


def pack(length, ranked, cap):
    """Backward capacity DP. The low state bit records a focus one tick back."""
    weights = weight_map(length, ranked, cap)
    # Encode (weight, count, -cost) exactly. Each lower-order bound is < base.
    # Even the maximum value for 2,880 epochs is safely within signed int64.
    base = length + 1
    after = np.zeros((4, cap+1), dtype=np.int64)
    here = np.empty_like(after)
    take = np.zeros((length, 4, cap+1), dtype=bool)
    for pos in range(length-1, -1, -1):
        for state, cost in enumerate((3, 1, 2, 1)):
            shift = (state & 1) << 1
            here[state] = after[shift]
            if pos in weights and cost <= cap:
                gain = weights[pos]*base*base + base - cost
                possible = after[shift+1, :-cost] + gain
                skip = here[state, cost:]
                # Equal objective and cardinality: the earlier focus wins.
                take[pos, state, cost:] = possible >= skip
                np.maximum(skip, possible, out=skip)
        here, after = after, here
    result = []
    state, left = 0, cap
    for pos in range(length):
        choose = int(take[pos, state, left])
        if choose:
            result.append(pos)
            left -= (3, 1, 2, 1)[state]
        state = ((state & 1) << 1) + choose
    value = sum(weights[p] for p in result)
    spent = cap-left
    ensure(0 <= spent <= cap and (value*base+len(result))*base-spent == after[0, cap],
           "Traceback mismatch")
    check_endpoints(length, weights, cap, value, len(result), spent)
    return tuple(result)


def check_endpoints(length, weights, cap, value, count, spent):
    """Forward optimum with a fixed final focus, independent of the bit-state DP."""
    base = cap+1  # one unit per focus at minimum
    far = np.zeros(base, dtype=np.int64)
    absent = np.full(base, -(1 << 58), dtype=np.int64)
    last = second = third = absent
    for pos in range(length):
        # far also admits starting a new queue with no earlier focus.
        np.maximum(far, third, out=far)
        ending = absent
        if pos in weights:
            ending = absent.copy()
            for cost, previous in enumerate((last, second, far), 1):
                possible = previous[:-cost] + (weights[pos]*base+1)*base-cost
                np.maximum(ending[cost:], possible, out=ending[cost:])
        last, second, third = ending, last, second
    optimum = max(v[-1] for v in (far, third, second, last))
    ensure(optimum == (value*base+count)*base-spent, "Independent optimum mismatch")


class Choice(NamedTuple):
    foci: frozenset
    shown: frozenset
    episodes: int
    weight: int


class Frozen(NamedTuple):
    grid: tuple
    support: frozenset
    prior: frozenset
    choices: tuple


def measure(foci, weights, retained):
    selected = frozenset(foci)
    shown = frozenset(i+d for i in selected for d in (-1, 0, 1))
    ensure(len(selected) == len(foci) and selected <= weights.keys() and shown <= retained,
           "Display crossed a gap")
    episodes = sum(i-1 not in shown for i in shown)
    # Traverse the focal positions by original time, merging overlapping or adjacent triples.
    cost = starts = 0
    prev = -4
    for i in sorted(selected):
        starts += int(i > prev+3)
        cost += min(3, i-prev)
        prev = i
    ensure((starts, cost) == (episodes, len(shown)), "Display accounting mismatch")
    return Choice(selected, shown, episodes, sum(weights[p] for p in selected))


def queues(grid, length, scores):
    """No ratings, reference-derived window masks, person or other model inputs."""
    n = len(grid)
    ensure(type(length) is int and 0 < n <= length <= 2880 and
           all(type(p) is int and 0 <= p < length for p in grid) and tuple(sorted(set(grid))) == grid and
           scores.shape == (n, 5) and scores.dtype == np.float64 and np.isfinite(scores).all(),
           "Invalid blinded inputs")
    top = np.partition(scores, -2, axis=1)
    margins = top[:, -1] - top[:, -2]
    ensure(np.isfinite(margins).all(), "Invalid margin")
    order = tuple(grid[j] for j in np.lexsort((grid, margins)))
    scalar = []
    for i, row in zip(grid, scores.tolist(), strict=True):
        a, b = sorted(row, reverse=True)[:2]
        scalar.append((a-b, i))
    ensure(order == tuple(p for _, p in sorted(scalar)), "Ranking mismatch")
    retained = frozenset(grid)
    ranked = tuple(i for i in order if i-1 in retained and i+1 in retained)
    cap = n//10
    weights = weight_map(length, ranked, cap)
    accepted, opened = [], set()
    for p in ranked:
        extra = {p-1, p, p+1} - opened
        if len(opened)+len(extra) <= cap:
            accepted.append(p)
            opened.update(extra)
    packed = pack(length, ranked, cap)
    prior = frozenset(order[:cap])
    supported = frozenset(ranked)
    options = tuple(measure(q, weights, retained) for q in
                    (accepted, packed, ranked[:len(packed)], prior & supported))
    first, optimal, matched, _ = options
    ensure(first.shown == opened and len(first.shown) <= cap and len(optimal.shown) <= cap
           and optimal.weight >= first.weight and len(matched.foci) == len(optimal.foci)
           and all(len(opened | {p-1, p, p+1}) > cap for p in supported - first.foci),
           "Budget accounting mismatch")
    return Frozen(grid, supported, prior, options)


def select(grid, length, scores_a, scores_b):
    ensure(scores_a.shape == scores_b.shape == (len(grid), 5)
           and np.allclose(scores_a, scores_b, atol=1e-8, rtol=0) and
           np.array_equal(scores_a.argmax(axis=1), scores_b.argmax(axis=1)), "Score disagreement")
    first = queues(grid, length, scores_a)
    ensure(first == queues(grid, length, scores_b), "Different solver queues or priorities")
    return first


def count(frozen, labels, predictions):
    """Only frozen queues see the outcome, and displayed context alone earns no credit."""
    n = len(frozen.grid)
    ensure(labels.shape == predictions.shape == (n,) and all(v.dtype.kind in "iu" and
           np.isin(v, range(5)).all() for v in (labels, predictions)), "Invalid scoring labels")
    cap = n//10
    wrong = {frozen.grid[i] for i in np.flatnonzero(labels != predictions)}
    unsupported = wrong - frozen.support
    failed = frozen.prior - frozen.support
    result = dict(epochs=n, supported=len(frozen.support), unsupported=n-len(frozen.support),
                  budget=cap, errors=len(wrong), supportedErrors=len(wrong)-len(unsupported),
                  unsupportedErrors=len(unsupported), priorUnsupported=len(failed),
                  priorUnsupportedErrors=len(failed & wrong))
    policies = {}
    for name, pick in zip(POLICIES, frozen.choices, strict=True):
        selected, shown = len(pick.foci), len(pick.shown)
        found = len(wrong & pick.foci)
        missed = len((wrong & frozen.support)-pick.foci)
        context = len(pick.shown-pick.foci)
        ensure(found+missed+len(unsupported) == len(wrong) and selected+context == shown
               and (name not in POLICIES[:2] or shown <= cap), "Invalid outcome partition")
        policies[name] = dict(selected=selected, displayed=shown, context=context,
                              displaySeconds=30*shown, episodes=pick.episodes,
                              unused=max(cap-shown, 0), excess=max(shown-cap, 0),
                              nightsOver=int(shown > cap), emptyNights=int(not selected),
                              found=found, missedSupported=missed, missedUnsupported=len(unsupported))
    return dict(**result, policies=policies)


def _sum(records):
    return {k: sum(r[k] for r in records) for k in records[0] if k != "policies"}


def summarize(cohort):
    ensure(len(cohort) == 22 and all(len(pair) == 2 for pair in cohort), "Incomplete participant pairs")
    nights = [r for pair in cohort for r in pair]
    for night in nights:
        n, cap = night["epochs"], night["budget"]
        ensure(all(type(v) is int and v >= 0 for k, v in night.items() if k != "policies")
               and 1 <= n <= 2880 and n//10 == cap and night["supported"]+night["unsupported"] == n
               and night["priorUnsupported"] <= min(cap, night["unsupported"])
               and 0 <= night["supportedErrors"] <= night["supported"]
               and 0 <= night["unsupportedErrors"] <= night["unsupported"]
               and night["supportedErrors"]+night["unsupportedErrors"] == night["errors"]
               and 0 <= night["priorUnsupportedErrors"] <= min(night["priorUnsupported"], night["unsupportedErrors"]),
               "Invalid support")
        items = night["policies"]
        ensure(set(items) == set(POLICIES) and items["packed"]["selected"] == items["matched"]["selected"]
               and items["expanded"]["selected"] + night["priorUnsupported"] == cap,
               "Inconsistent comparison counts")
        for name, a in items.items():
            shown, selected = a["displayed"], a["selected"]
            ensure(all(type(i) is int and i >= 0 for i in a.values()) and
                   a["found"] <= selected <= night["supported"] and a["found"] + a["missedSupported"]
                   == night["supportedErrors"] and a["missedUnsupported"] == night["unsupportedErrors"]
                   and a["context"]+selected == shown <= min(n, 3*selected)
                   and int(shown > 0) <= a["episodes"] <= selected and a["context"] >= 2*a["episodes"]
                   and a["displaySeconds"] == 30*shown and a["emptyNights"] == int(selected == 0)
                   and a["unused"] == max(0, cap-shown) and a["excess"] == max(0, shown-cap)
                   and a["nightsOver"] == int(shown > cap) and (name not in POLICIES[:2] or shown <= cap),
                   "Invalid night workload")
    counts = _sum(nights)
    counts.update(nightsWithoutSupport=sum(r["supported"] == 0 for r in nights),
                  nightsWithoutErrors=sum(r["errors"] == 0 for r in nights))
    errors = np.array([sum(n["errors"] for n in pair) for pair in cohort])
    ensure((errors > 0).all(), "Undefined participant coverage")
    pooled, means, found = {}, {}, {}
    for name in POLICIES:
        cell = _sum([r["policies"][name] for r in nights])
        cell.update(coverage=cell["found"]/counts["errors"],
                    **{"yield": cell["found"]/cell["selected"] if cell["selected"] else None})
        pooled[name] = cell
        def paired(key):
            return np.array([sum(r["policies"][name][key] for r in pair) for pair in cohort])
        found[name] = paired("found")
        k = paired("selected")
        valid = k > 0
        means[name] = {"coverage": float((found[name]/errors).mean()),
                       "yield": float((found[name][valid]/k[valid]).mean()) if valid.any() else None,
                       "yieldDefined": int(valid.sum()), "yieldUndefined": int((~valid).sum())}

    gain = found["packed"]-found["rank"]
    difference = gain/errors
    draws = np.random.default_rng(SEED).integers(0, 22, size=(DRAWS, 22), dtype=np.int64)
    estimates = difference[draws].mean(axis=1)
    cells = (draws + 22*np.arange(DRAWS)[:, None]).ravel()
    weights = np.bincount(cells, minlength=DRAWS*22).reshape(DRAWS, 22)
    ensure(np.allclose(estimates, weights @ difference / 22, atol=1e-14, rtol=0), "Bootstrap mismatch")
    primary = dict(differencePoints=float(100*difference.mean()),
                   intervalPoints=(100*np.quantile(estimates, [.025, .975], method="linear")).tolist(),
                   improved=int((gain > 0).sum()), worsened=int((gain < 0).sum()), tied=int((gain == 0).sum()))
    concentration = (found["packed"]-found["matched"])/errors
    allocation = (found["matched"]-found["rank"])/errors
    ensure(np.allclose(concentration+allocation, difference, atol=1e-14, rtol=0), "Decomposition mismatch")
    bridge = dict(packedMinusMatchedPoints=float(100*concentration.mean()),
                  matchedMinusRankPoints=float(100*allocation.mean()))
    return dict(counts=counts, policies=pooled, means=means, primary=primary, decomposition=bridge)


def generated_controls():
    """Exhaustively check all tiny grids, budgets and priority directions."""
    evaluations = 0
    for length in range(1, 9):
        for mask in range(1 << length):
            retained = {i for i in range(length) if mask >> i & 1}
            candidates = sorted(p for p in retained if {p-1, p+1} <= retained)
            for ranked in (candidates, candidates[::-1]):
                alternatives = []
                for k in range(len(ranked)+1):
                    for subset in itertools.combinations(candidates, k):
                        cost = len({i for p in subset for i in range(p-1, p+2)})
                        weight = sum(len(ranked)-ranked.index(p) for p in subset)
                        alternatives.append((-weight, -k, cost, subset))
                for cap in range(length+1):
                    expected = min(a for a in alternatives if a[2] <= cap)[3]
                    ensure(pack(length, ranked, cap) == expected, "Enumerated optimum mismatch")
                    evaluations += 1
    # A nonfit, a later fit, then a free focus inside a full display.
    scores = np.zeros((50, 5))
    scores[:, 0] = 20
    scores[[5, 20, 7, 6], 0] = [1, 2, 3, 4]
    sample = queues(tuple(range(50)), 50, scores)
    ensure(sample.choices[0].foci == {5, 6, 7} and sample.choices[0].shown == set(range(4, 9)),
           "Greedy admission mismatch")
    ties = queues(tuple(range(40)), 40, np.zeros((40, 5)))
    ensure(ties.choices[0].foci == ties.choices[1].foci == {1, 2} and ties.prior == {0, 1, 2, 3},
           "Tie ordering mismatch")
    ensure(pack(9, [2, 6, 7, 3], 4) == (2, 3), "Earliest optimum lost a tie")
    grid = tuple(i for i in range(51) if i != 6)
    recovered = positions((np.array(grid)+.5)/51, 51)
    broken = select(recovered, 51, scores, scores.copy())
    ensure(not ({5, 6, 7} & broken.support) and all(6 not in row.shown for row in broken.choices)
           and queues(tuple(range(50)), 50, scores) == sample, "Context crossed recordings or a gap")
    try:
        positions(np.array([.05, .05]), 10)
    except ValueError:
        pass
    else:
        raise ValueError("Accepted ambiguous grid")
    return evaluations


def replay(training, target, study, prior, reference):
    training, target = private(training), private(target)
    index = training / "index"
    ensure(not training.is_relative_to(target) and not target.is_relative_to(training)
           and index.is_file() and not index.is_symlink() and index.stat().st_size < 100000,
           "Separate restricted caches required")
    pairs = transfer.inventory(index.read_bytes())
    people = sorted({key[:5] for key in pairs})
    ensure(len(people) == 22 and len(pairs) == 44, "Unexpected target scope")
    gram, qr = linear.train_statistics(linear.nights(training, linear.paired.published()))
    ensure(gram[:, :, -1, -1].sum() == 408916, "Unexpected training scope")
    models = {k: linear.fit(gram, qr, -1, cols) for k, cols in linear.GROUPS.items()}
    totals = {k: np.zeros((5, 5), dtype=np.int64) for k in models}
    joint = np.zeros((3, 5, 4), dtype=np.int64)
    matrices = np.zeros((3, 2, 5, 5), dtype=np.int64)
    ordered = np.zeros((5, 5, 4), dtype=np.int64)
    audit = np.zeros(4, dtype=np.int64)
    trailing = 0
    tables = np.zeros((22, 2, 5, 4, 3, 2), dtype=np.int64)
    previous = np.zeros((22, 2, 5, 3, 2, 4), dtype=np.int64)
    cohort = [[] for _ in people]
    for key, pair in sorted(pairs.items()):
        person = people.index(key[:5])
        j = len(cohort[person])
        (_, x, labels, _, checks, tail), = transfer.rows(target, {key: pair})
        ensure(j < 2 and 10 <= len(x) == checks[0]-checks[1:].sum(), "Invalid night accounting")
        length = int(checks[0])
        grid = positions(x[:, -1], length)
        design = np.column_stack([x[:, linear.GROUPS["combined"]], np.ones(len(x))])
        scores = tuple(design @ w for w in models["combined"])
        frozen = select(grid, length, *scores)
        # Only after all policies have been frozen, reconstruct the previous
        # comparison and allow reference labels into any scoring operations.
        preds = {k: linear.predict(x[:, cols], models[k]) for k, cols in linear.GROUPS.items()}
        combined = preds["combined"]
        picks = old.selections(x, models, preds)
        ensure(frozen.prior == {grid[i] for i in np.flatnonzero(picks[:, 0])},
               "Parent margin selections changed")
        cohort[person].append(count(frozen, labels, combined))
        row = old.count(labels, combined, x[:, -1], length, picks)
        previous[person, j] = row
        table, correct, confusion, transitions = mix.night(labels, x[:, -1], length, preds["eeg"], combined)
        ensure(np.array_equal(table.sum(axis=1), row.sum(axis=-1)), "Incorrect reference grid")
        tables[person, j] = table
        for k, pred in preds.items():
            np.add.at(totals[k], (labels, pred), 1)
        audit += checks
        trailing += tail
        joint += correct
        matrices += confusion
        ordered += transitions
        del x, labels, scores, design, frozen, combined, preds, picks, grid
        budget_check()

    ensure(all(len(pair) == 2 for pair in cohort) and trailing == study["trailingSeconds"] == 430 and
           dict(zip(("epochs", "unknown", "movement", "amplitude"), audit.tolist())) == study["audit"]
           and audit.tolist() == [45446, 2672, 83, 2856] and previous.sum() == 39835,
           "Incomplete external cohort")
    ensure(np.all(tables.sum(axis=(2, 3, 5))[:, :, :2] > 0), "Missing change or stable group in one night")
    mix.reconcile(study, prior, tables, totals, joint, matrices, ordered)
    # Preserve the pinned header verbatim. Replace all derived counts,
    # stratifications, means, uniform expectations and bootstrap estimates.
    previous_result = old.summarize(previous)
    ensure(set(previous_result) == {"total", "byStage", "byPosition", "means", "comparisons"} and
           sha256(encode({**reference, **previous_result})).hexdigest() == PARENT_SHA,
           "Prior aggregate replay changed")
    result = summarize(cohort)
    totals = result["counts"]
    expanded = result["policies"]["expanded"]
    ensure(totals["budget"] == 3963 and totals["errors"] == 9650 and totals["epochs"] == 39835 and
           totals["priorUnsupportedErrors"] + expanded["found"] == reference["total"]["margin"]["found"],
           "Prior queue reconciliation failed")
    return result


def environment():
    import scipy
    ensure(sys.platform == "linux" and sys.implementation.name == "cpython" and
           sys.version_info[:2] == (3, 12) and np.__version__ == "2.3.5" and scipy.__version__ == "1.17.0"
           and all(os.environ.get(k) == "1" for k in THREADS), "Use the single-threaded transfer environment")


def budget_check():
    import resource
    ensure(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss <= LIMIT_KIB, "Peak memory limit exceeded")


def run(training, target):
    environment()
    study, prior, reference, method = pins = references()
    controls = generated_controls()
    budget_check()
    result = replay(training, target, study, prior, reference)
    ensure(references() == pins, "Study definition changed")
    budget_check()
    return dict(schema="cerebro-sleep-context-budget-v1", protocol=PROTOCOL, planSha256=PINS[PLAN],
                codeSha256=method, parentProtocol=old.PROTOCOL, parentAggregateSha256=PARENT_SHA,
                index=study["index"], features=study["sourceFeatures"], attribution=study["attribution"],
                license=study["license"], doi=study["doi"], people=22, nights=44, audit=study["audit"],
                trailingSeconds=study["trailingSeconds"], epochSeconds=30, enumeratedCases=controls,
                bootstrap=dict(draws=DRAWS, seed=SEED, unit="participant"),
                limits="Secondary comparison on the same nights. Eligibility uses reference exclusions. "
                       "Displayed signal duration assumes shared context. Human review time, corrections "
                       "and clinical utility were not measured.", **result)


def offline(event, _args):
    if event in ("socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo", "subprocess.Popen"):
        raise PermissionError("Offline private replay only")


if __name__ == "__main__":
    os.umask(0o077)
    sys.addaudithook(offline)
    try:
        ensure(len(sys.argv) == 3 and sys.flags.isolated and sys.dont_write_bytecode,
               "Use python -I -B sleep_context_budget.py CASSETTE TELEMETRY")
        candidate = encode(run(Path(sys.argv[1]), Path(sys.argv[2])))
        budget_check()
        sys.stdout.buffer.write(candidate)
    except Exception:
        sys.exit("No report. Check private inputs, frozen methods, agreement, runtime and memory limit.")
