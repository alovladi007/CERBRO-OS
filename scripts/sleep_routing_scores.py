"""Aggregate-only scoring for the prespecified Sleep-EDF cross-night routing check.

Input is already summarized in pinned study order. No file access, channel labels,
stages, identifiers or per-person output. See docs/SLEEP-ROUTING-PLAN.md.
"""
from fractions import Fraction
import math
import random
from statistics import median

PEOPLE = 22
MARGINS = (0.05, 0, 0.2)
DRAWS, SEED = 10_000, 714522
KEEP, ABSTAIN, SWAP = 1, 0, -1


def _check(valid, reason):
    if not valid:
        raise ValueError(reason)


def _sequence(value, length=2):
    _check(type(value) in (tuple, list) and len(value) == length, "Invalid paired routing dimensions")
    return value


def _coordinate(value):
    _check((type(value) is float and math.isfinite(value)) or
           (type(value) is int and value.bit_length() <= 1024), "Invalid routing feature")
    # Preserve the supplied binary64 value exactly. Cancellation between large
    # costs must not flip a strict inequality or break the two-order symmetry.
    return Fraction(value)


def _inputs(groups):
    def night(raw):
        return tuple(tuple(_coordinate(v) for v in _sequence(lead)) for lead in _sequence(raw))

    return tuple(tuple(night(n) for n in _sequence(pair)) for pair in _sequence(groups, PEOPLE))


def _template(references, held):
    """Median of each coordinate, excluding the held person in every role."""
    peers = [night for index, night in enumerate(references) if index != held]
    _check(len(peers) == PEOPLE-1, "Incomplete routing reference")
    return tuple(tuple(median(night[lead][axis] for night in peers) for axis in (0, 1)) for lead in (0, 1))


def _gap(reference, target):
    """Exchange cost minus presented-order cost, verified using signed interval overlap."""
    a, b = reference
    x, y = target
    unchanged = sum(abs(a[j]-x[j])+abs(b[j]-y[j]) for j in (0, 1))
    exchanged = sum(abs(a[j]-y[j])+abs(b[j]-x[j]) for j in (0, 1))
    # In one dimension the saving for aligned order is twice the overlap
    # of [a,b] and [x,y]. Reversing exactly one interval flips the sign.
    signed = Fraction(0)
    for left, right, first, second in zip(a, b, x, y, strict=True):
        upper = min(max(left, right), max(first, second))
        lower = max(min(left, right), min(first, second))
        overlap = max(0, upper-lower)
        signed += overlap if (left <= right) == (first <= second) else -overlap
    gap = exchanged-unchanged
    _check(gap == 2*signed, "Routing costs disagree")
    return gap


def _challenge(reference, target):
    normal = _gap(reference, target)
    reversed_order = _gap(reference, target[::-1])
    _check(normal == -reversed_order, "Routing symmetry failed")
    return normal, reversed_order


def _decision(gap, threshold):
    if abs(gap) <= threshold:
        return ABSTAIN
    return KEEP if gap > 0 else SWAP


def _counts(challenges, margin):
    threshold = Fraction(margin)
    _check(len(challenges) == PEOPLE, "Incomplete routing challenges")
    decisions = [(_decision(a, threshold), _decision(b, threshold)) for a, b in challenges]
    _check(all((a, b) in ((KEEP, SWAP), (SWAP, KEEP), (ABSTAIN, ABSTAIN)) for a, b in decisions),
           "Routing decisions do not mirror")
    successes = tuple(int(a == KEEP and b == SWAP) for a, b in decisions)
    summary = dict(correct=sum(successes),
                   falseAlarms=sum(a == SWAP for a, _ in decisions),
                   missedSwaps=sum(b == KEEP for _, b in decisions),
                   abstainUnchanged=sum(a == ABSTAIN for a, _ in decisions),
                   abstainSwapped=sum(b == ABSTAIN for _, b in decisions))
    _check(summary["correct"]+summary["falseAlarms"]+summary["abstainUnchanged"] == PEOPLE and
           summary["correct"]+summary["missedSwaps"]+summary["abstainSwapped"] == PEOPLE and
           summary["falseAlarms"] == summary["missedSwaps"] and
           summary["abstainUnchanged"] == summary["abstainSwapped"], "Invalid routing counts")
    return summary, successes


def _points(total):
    _check(type(total) is int and -PEOPLE <= total <= PEOPLE, "Invalid paired difference")
    return round(100*total/PEOPLE, 9)


def _interval(differences):
    """Resample intact decisions in the original order, keeping both references fixed."""
    _check(len(differences) == PEOPLE and all(type(d) is int and d in (-1, 0, 1) for d in differences),
           "Invalid resampling units")
    sample = random.Random(SEED).randrange
    totals = sorted(sum(differences[sample(PEOPLE)] for _ in range(PEOPLE)) for _ in range(DRAWS))
    _check(len(totals) == 10_000, "Invalid resample count")
    # One-based order statistics 250 and 9,750. No interpolation or refitting.
    return [_points(totals[249]), _points(totals[9749])]


def _compare(direction, margin, personal, pooled):
    a, first = _counts(personal, margin)
    b, second = _counts(pooled, margin)
    pairs = tuple(zip(first, second, strict=True))
    both, only_a, only_b, neither = (pairs.count(key) for key in ((1, 1), (1, 0), (0, 1), (0, 0)))
    changes = tuple(u-v for u, v in pairs)
    _check(len(pairs) == both+only_a+only_b+neither == PEOPLE and
           both+only_a == a["correct"] and both+only_b == b["correct"] and
           sum(changes) == only_a-only_b == a["correct"]-b["correct"], "Invalid paired denominator")
    return dict(direction=direction, margin=margin, personal=a, pooled=b,
                paired=dict(bothCorrect=both, personalOnly=only_a, pooledOnly=only_b, neitherCorrect=neither),
                differencePoints=_points(sum(changes)),
                intervalPoints=_interval(changes) if direction == "1to2" and margin == 0.05 else None)


def score(groups):
    """Return six aggregate comparisons. Each of 22 pairs contains code 1 then code 2.

    Each night is a pair of ordered leads, each with two finite coordinate medians.
    Pair identity and order must be checked by the caller before discarding identifiers.
    """
    pairs = _inputs(groups)
    results = []
    for index, direction in enumerate(("1to2", "2to1")):
        references = tuple(pair[index] for pair in pairs)
        personal, pooled = [], []
        for held, pair in enumerate(pairs):
            target = pair[1-index]
            personal.append(_challenge(references[held], target))
            pooled.append(_challenge(_template(references, held), target))
        results.extend(_compare(direction, margin, personal, pooled) for margin in MARGINS)
    return results
