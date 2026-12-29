"""Replay the Cork continuity study from verified local hourly summaries, without fetching waveforms."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import sys

if __name__ == "__main__":
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "BLIS_NUM_THREADS",
                "VECLIB_MAXIMUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import numpy as np
import cork_source as source
from cork_source import require

ARCHIVE_SHA = "6e92f7436bbca9a203a8d8c30e207fd210c3ee19a43374688ac49b08e0d8949f"
PRIVATE_SHA = "f203674b0df47f338bb15973b9568f7620e1e0e17267b87941f58b3035fd75f9"
SEED, DRAWS, MIN_DRAWS = 53169, 10_000, 9_500
METRICS = ("observed", "shuffled", "observedMinusShuffled", "level")
QUALITY = ("rail", "flatInput", "flatLead", "rejected", "invalidMinutes", "ties", "minutes")
EXCLUDED = "insufficientPeople"
NULL_PAIRS = 59*(12/60)*(11/59)


def check_hour(r):
    integers = ("person", "epoch", "grade", "hz", *QUALITY, "adjacent", "shuffled")
    require(type(r) is dict and set(r) == {*integers, "explicitTiming", "sha256", "rmsMedian"}
            and type(r["sha256"]) is str and re.fullmatch("[0-9a-f]{64}", r["sha256"])
            and type(r["explicitTiming"]) is bool and all(type(r[k]) is int and r[k] >= 0 for k in integers),
            "Invalid hourly summary")
    require(r["person"] <= 99 and 1 <= r["epoch"] <= 5 and 1 <= r["grade"] <= 4 and r["hz"] in source.REFERENCE,
            "Invalid recording metadata")
    flags = [r[k] for k in ("rail", "flatInput", "flatLead")]
    bad, excluded, usable = r["invalidMinutes"], r["rejected"], r["minutes"]
    require(max(flags) <= excluded <= sum(flags) and bad <= excluded <= 60*bad and bad+r["ties"]+usable == 60
            and max(r["adjacent"], r["shuffled"]) <= 11*usable, "Inconsistent signal coverage")
    level = r["rmsMedian"]
    require((not usable and level is None) or (usable and type(level) in (float, int)
            and math.isfinite(level) and level >= 0), "Invalid RMS level")


def verify(rows):
    require(type(rows) is list and len(rows) == 169, "Incomplete release")
    for r in rows:
        check_hour(r)
    people = sorted({r["person"] for r in rows})
    require(len(people) == 53 and len({r["sha256"] for r in rows}) == len(rows)
            and len({(r["person"], r["epoch"]) for r in rows}) == len(rows), "Non-unique waveforms")
    for key in people:
        require(len({r["hz"] for r in rows if r["person"] == key}) == 1, "Within-person acquisition change")
    require(len({r["hz"] for r in rows}) == 2, "Missing acquisition group")
    return people


def read(path):
    source.private(path.parent)
    require(not path.is_symlink() and path.is_file() and not path.stat().st_mode & 0o077
            and 1 <= path.stat().st_size <= 262144, "Unsafe summary path")
    data = path.read_bytes()
    require(sha256(data).hexdigest() == PRIVATE_SHA, "Summary commitment changed")
    cache = json.loads(data)
    require(set(cache) == {"protocol", "archive", "files", "hours"} and cache["protocol"] == source.PROTOCOL
            and cache["archive"] == ARCHIVE_SHA and cache["files"] == source.TABLES, "Source commitment changed")
    return cache["hours"]


def support(rows):
    return dict(people=len({r["person"] for r in rows}), hours=len(rows), minutes=sum(r["minutes"] for r in rows))


def coverage(rows, eligible):
    q = {key: sum(row[key] for row in rows) for key in QUALITY}
    groups = {str(hz): support([r for r in rows if r["hz"] == hz]) for hz in source.REFERENCE}
    require(sum(g["people"] for g in groups.values()) == 53 and sum(g["hours"] for g in groups.values()) == 169,
            "Acquisition denominators do not reconcile")
    return dict(all=support(rows), eligible=support(eligible), rates=groups, quality=q,
                explicitTiming=sum(row["explicitTiming"] for row in rows), seconds=3600*len(rows),
                availableSeconds=3600*len(rows)-q["rejected"], selectedInputs=8, derivations=6,
                inputMeasurements=3600*8*sum(row["hz"] for row in rows),
                usableBipolarSeconds=6*60*q["minutes"], eligibleBipolarSeconds=6*60*support(eligible)["minutes"])


def metrics(row):
    n = row["minutes"]
    require(n >= 45, "Do not estimate from an ineligible hour")
    obs, shuffled = row["adjacent"]/n, row["shuffled"]/n
    return (obs-NULL_PAIRS, shuffled-NULL_PAIRS, obs-shuffled, row["rmsMedian"])


def person_means(rows, people):
    by_person = defaultdict(list)
    for r in rows:
        by_person[r["person"]].append(metrics(r))
    matrix = np.full((len(people), len(METRICS)), np.nan)
    for i, key in enumerate(people):
        values = by_person.get(key, [])
        if values:
            matrix[i] = np.mean(values, axis=0)
            require(np.isfinite(matrix[i]).all(), "Invalid estimate")
    require(np.isfinite(matrix[:, 0]).sum() == support(rows)["people"], "Unaccounted contributor")
    for j in range(len(METRICS)):
        # Each hour's weight is inverse group size times inverse hours for this person in this group.
        n = len(by_person)
        if n:
            alternative = math.fsum(metrics(r)[j]/(n*len(by_person[r["person"]])) for r in rows)
            require(math.isclose(alternative, np.nanmean(matrix[:, j]), rel_tol=1e-12, abs_tol=1e-12),
                    "Participant weighting check failed")
    return matrix


class Bootstrap:
    def __init__(self, n):
        self.indices = np.random.default_rng(SEED).integers(0, n, size=(DRAWS, n))
        self.weights = np.zeros((DRAWS, n), dtype=np.int64)
        np.add.at(self.weights, (np.arange(DRAWS)[:, None], self.indices), 1)
        require((self.weights.sum(axis=1) == n).all(), "Bootstrap weights do not sum to cohort size")

    def means(self, x):
        require(x.ndim == 1 and x.size == self.indices.shape[1] and not np.isinf(x).any()
                and np.isfinite(x).any(), "Invalid bootstrap support")
        observed = np.isfinite(x)
        filled = np.where(observed, x, 0.)
        count = observed[self.indices].sum(axis=1)
        total = filled[self.indices].sum(axis=1)
        require(np.array_equal(count, self.weights @ observed.astype(np.int64))
                and np.allclose(total, self.weights @ filled, atol=1e-11, rtol=1e-12),
                "Index and multiplicity resamples disagree")
        return float(np.nanmean(x)), np.divide(total, count, out=np.full(DRAWS, np.nan), where=count > 0)


def estimate(point, bootstrap):
    values = bootstrap[np.isfinite(bootstrap)]
    interval = None
    if values.size >= MIN_DRAWS:
        interval = np.quantile(values, [.025, .975], method="linear").tolist()
    return dict(value=point, bootstrap95=interval, undefinedDraws=DRAWS-int(values.size))


def comparison(rows, people, bootstrap, *, minimum, paired=False, controls=False):
    left = [r for r in rows if r["grade"] == 1]
    right = [r for r in rows if r["grade"] in (2, 3)]
    a, b = ({r["person"] for r in subset} for subset in (left, right))
    if paired:
        left = [r for r in left if r["person"] in a & b]
        right = [r for r in right if r["person"] in a & b]
        a = b = a & b
    frame = dict(grade1=support(left), grades23=support(right), both=len(a & b), either=len(a | b))
    if min(len(a), len(b)) < minimum:
        return dict(status=EXCLUDED, support=frame)
    one, two = person_means(left, people), person_means(right, people)
    effects = {}
    for j, metric in enumerate(METRICS if controls else METRICS[:1]):
        base, base_draws = bootstrap.means(one[:, j])
        target, target_draws = bootstrap.means(two[:, j])
        delta, delta_draws = target-base, target_draws-base_draws
        if paired:
            direct, direct_draws = bootstrap.means(two[:, j]-one[:, j])
            require(math.isclose(delta, direct, abs_tol=1e-12)
                    and np.allclose(delta_draws, direct_draws, atol=1e-12, equal_nan=True),
                    "Paired bootstrap mismatch")
        effects[metric] = dict(grade1=estimate(base, base_draws), grades23=estimate(target, target_draws),
                               difference=estimate(delta, delta_draws))
    return dict(status="reported", support=frame, measures=effects)


def summarize(rows):
    people = verify(rows)
    eligible = [r for r in rows if r["minutes"] >= 45]
    first = {key: min(r["epoch"] for r in rows if r["person"] == key) for key in people}
    bootstrap = Bootstrap(len(people))
    primary = comparison(eligible, people, bootstrap, minimum=10, controls=True)
    result = dict(coverage=coverage(rows, eligible), primary=primary)
    if primary["status"] == EXCLUDED:
        return result
    sensitivity = {"paired": comparison(eligible, people, bootstrap, minimum=5, paired=True)}
    for name, subset in (
        ("first", [r for r in eligible if r["epoch"] == first[r["person"]]]),
        ("complete", [r for r in eligible if r["minutes"] == 60]),
        ("hz200", [r for r in eligible if r["hz"] == 200]),
        ("hz256", [r for r in eligible if r["hz"] == 256]),
    ):
        sensitivity[name] = comparison(subset, people, bootstrap, minimum=5)
    group = [r for r in eligible if r["grade"] == 4]
    inactive = dict(status=EXCLUDED, support=support(group))
    if inactive["support"]["people"] >= 5:
        inactive.update(status="reported", observed=estimate(*bootstrap.means(person_means(group, people)[:, 0])))
    return dict(**result, sensitivity=sensitivity, grade4=inactive)


def run(path):
    return dict(schema="cerebro-cork-continuity-v1", protocol=source.PROTOCOL,
                source="John M. O’Toole, Sean R. Mathieson, Fabio Magarelli, William P. Marnane, "
                       "Gordon Lightbody and Geraldine B. Boylan. Neonatal EEG Graded for Severity of "
                       "Background Abnormalities. Zenodo.",
                version="2.0", doi="10.5281/zenodo.7477575", license="CC BY 4.0",
                descriptor="10.1038/s41597-023-02002-8",
                files={**source.TABLES, source.ZIP: ARCHIVE_SHA},
                method=dict(windowSeconds=1, blockSeconds=60, quietSeconds=12, randomExpectation=2.2,
                            hz=[1, 30], minMinutes=45, minPrimary=10, minSecondary=5, shuffleSeed=71053,
                            bootstrapSeed=SEED, bootstrapDraws=DRAWS, minDraws=MIN_DRAWS,
                            difference="grades 2–3 minus grade 1, equal person weights within group"),
                limits="Selected hours at one neonatal unit. Consensus grades include several attributes. "
                       "No time-level labels, clinical inference or independent reference for suppression.",
                **summarize(read(path)))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("summaries", type=Path)
    try:
        print(json.dumps(run(parser.parse_args().summaries), allow_nan=False, sort_keys=True, indent=2))
    except Exception:
        sys.exit("No report. Verify input commitments, recording coverage, weighting and protocol.")
