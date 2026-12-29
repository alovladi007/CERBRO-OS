"""Offline family-blocked quality audit of pre-aligned pediatric EEG. Research only, POSIX."""
import argparse
from collections import defaultdict
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import platform
import re
import stat
import sys

for variable in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                 "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[variable] = "1"

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
POLICY = "cerebro-pediatric-eeg-policy-v1"
MANIFEST = "cerebro-pediatric-eeg-manifest-v1"
REPORT = "cerebro-pediatric-eeg-quality-v1"
BANDS = ((0, 71, "0-5"), (72, 143, "6-11"), (144, 215, "12-17"))
UNRESOLVED = "age-unresolved"
MIN_FAMILIES = 10
MAX_SIGNAL_BYTES = 2 * 1024**3
MISSING = -32768
STATES = ("absent", "insufficientChannels", "failedQuality", "passed")
EMPTY = (0, 0, 0, 0)


class Refused(ValueError):
    pass


def check(ok, reason="invalid-input"):
    if not ok:
        raise Refused(reason)


def exact(record, keys):
    check(type(record) is dict and set(record) == set(keys))


def integer(value, lower, upper):
    check(type(value) is int and lower <= value <= upper)
    return value


def token(value):
    check(isinstance(value, str) and re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}", value))
    normalized = value.lower()
    check(normalized.strip("0_-") and normalized.replace("-", "").replace("_", "") not in {
        "unknown", "unavailable", "missing", "na", "null", "none", "unlinked", "unspecified",
    }, "incomplete-linkage")
    return normalized


def digest(value):
    check(type(value) is str and re.fullmatch("[0-9a-f]{64}", value) and value != "0"*64)
    return value


def decode(raw):
    def unique(pairs):
        obj = dict(pairs)
        check(len(obj) == len(pairs))
        return obj

    def forbidden(_):
        raise Refused("invalid-input")

    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_float=forbidden, parse_constant=forbidden)


def policy(record):
    exact(record, ("schema", "sampleRateHz", "channels", "quorum", "nanovoltsPerCount",
                   "minimumSpanUv", "maximumSpanUv", "maximumStepUv"))
    check(record["schema"] == POLICY)
    integer(record["sampleRateHz"], 16, 1024)
    integer(record["channels"], 1, 64)
    integer(record["quorum"], 1, record["channels"])
    gain = integer(record["nanovoltsPerCount"], 1, 1_000_000)
    low = integer(record["minimumSpanUv"], 1, 1_000_000)
    high = integer(record["maximumSpanUv"], low, 1_000_000)
    step = integer(record["maximumStepUv"], 1, 1_000_000)
    # Reject a rule for which no quantized, rail-free channel can ever qualify.
    minimum_counts = (low*1000 + gain-1)//gain
    check(minimum_counts <= min(65532, high*1000//gain, (record["sampleRateHz"]-1)*(step*1000//gain)),
          "impossible-thresholds")
    return record


def stable(info):
    check(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid() and info.st_nlink == 1 and
          stat.S_IMODE(info.st_mode) == 0o600, "unsafe-storage")
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


@contextmanager
def private_file(folder, name, limit, snapshots):
    check(name in {"policy.json", "manifest.json"} or re.fullmatch("[0-9a-f]{64}\\.i16", name))
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder)
    with os.fdopen(fd, "rb") as handle:
        before = stable(os.fstat(fd))
        check(0 < before[2] <= limit, "invalid-length")
        yield handle, before[2]
        check(before == stable(os.fstat(fd)) == stable(os.stat(name, dir_fd=folder, follow_symlinks=False)),
              "source-changed")
        snapshots[name] = before


def control(folder, name, expected, limit, snapshots):
    with private_file(folder, name, limit, snapshots) as (handle, size):
        raw = handle.read(size+1)
        check(len(raw) == size and sha256(raw).hexdigest() == digest(expected), "digest-mismatch")
        return decode(raw)


@dataclass
class Person:
    family: str
    ages: tuple | None
    slots: int
    first: tuple = EMPTY
    later: tuple = EMPTY
    supplied: int = 0

    @property
    def band(self):
        if self.ages is not None:
            for low, high, name in BANDS:
                if low <= self.ages[0] <= self.ages[1] <= high:
                    return name
        return UNRESOLVED

    def possible(self, lo, hi):
        return self.ages is None or (self.ages[0] <= hi and self.ages[1] >= lo)

    @property
    def counts(self):
        return combine(self.first, self.later)

    @property
    def fraction(self):
        return passed(self.counts)


def prepare(data, policy_sha, rule):
    exact(data, ("schema", "policySha256", "development", "heldOut", "recordings"))
    check(data["schema"] == MANIFEST and data["policySha256"] == digest(policy_sha), "policy-mismatch")
    for field, limit in (("development", 2000), ("heldOut", 2000), ("recordings", 5000)):
        check(type(data[field]) is list and 0 < len(data[field]) <= limit)
    development, families, used = set(), set(), set()
    for row in data["development"]:
        exact(row, ("person", "family", "signals"))
        person = token(row["person"])
        check(person not in development, "duplicate-person")
        development.add(person)
        families.add(token(row["family"]))
        check(type(row["signals"]) is list and len(row["signals"]) <= 200)
        for value in row["signals"]:
            check(digest(value) not in used, "duplicate-signal")
            used.add(value)
    cohort = {}
    for row in data["heldOut"]:
        exact(row, ("person", "family", "ageMonths", "plannedRecordings"))
        person, family = token(row["person"]), token(row["family"])
        check(person not in development and family not in families, "partition-overlap")
        check(person not in cohort, "duplicate-person")
        age = row["ageMonths"]
        if age is not None:
            check(type(age) is list and len(age) == 2)
            lo = integer(age[0], 0, 215)
            age = (lo, integer(age[1], lo, 215))
        cohort[person] = Person(family, age, integer(row["plannedRecordings"], 1, 200))
    check(sum(p.slots for p in cohort.values()) == len(data["recordings"]), "incomplete-schedule")
    keys, slots, schedule = set(), set(), []
    size = 0
    for row in data["recordings"]:
        exact(row, ("key", "person", "index", "plannedSeconds", "signalSha256"))
        key, person = token(row["key"]), token(row["person"])
        check(key not in keys and person in cohort, "invalid-recording-link")
        keys.add(key)
        index = integer(row["index"], 0, cohort[person].slots-1)
        check((person, index) not in slots, "incomplete-schedule")
        slots.add((person, index))
        seconds = integer(row["plannedSeconds"], 1, 86400)
        signal = row["signalSha256"]
        if signal is not None:
            check(digest(signal) not in used, "duplicate-signal")
            used.add(signal)
            size += 2 * seconds * rule["sampleRateHz"] * rule["channels"]
        schedule.append((person, index, seconds, signal))
    check(size <= MAX_SIGNAL_BYTES, "signal-budget")
    return cohort, schedule


def classify(raw, seconds, rule):
    """Disjoint state per planned second. Signed counts are promoted before subtraction."""
    x = np.frombuffer(raw, dtype="<i2").reshape(seconds, rule["sampleRateHz"], rule["channels"]).astype(np.int32)
    recorded = np.any(x != MISSING, axis=(1, 2))
    low, high = x.min(axis=1), x.max(axis=1)
    complete = low > MISSING
    gain = rule["nanovoltsPerCount"]
    span = (high-low).astype(np.int64)*gain
    step = np.max(np.abs(np.diff(x, axis=1)), axis=1).astype(np.int64)*gain
    good = (complete & (low > -32767) & (high < 32767) &
            (span >= rule["minimumSpanUv"]*1000) & (span <= rule["maximumSpanUv"]*1000) &
            (step <= rule["maximumStepUv"]*1000))
    assessable = complete.sum(axis=1) >= rule["quorum"]
    accepted = good.sum(axis=1) >= rule["quorum"]
    counts = tuple(int(np.count_nonzero(mask)) for mask in (
        ~recorded, recorded & ~assessable, assessable & ~accepted, accepted))
    check(sum(counts) == seconds)
    return counts


def combine(a, b):
    return tuple(x+y for x, y in zip(a, b))


def recording(folder, signal, seconds, rule, snapshots):
    if signal is None:
        return seconds, 0, 0, 0
    width = 2*rule["sampleRateHz"]*rule["channels"]
    batch = (512*1024)//width
    result, hasher = EMPTY, sha256()
    with private_file(folder, digest(signal)+".i16", seconds*width, snapshots) as (handle, length):
        check(length == seconds*width, "invalid-length")
        for offset in range(0, seconds, batch):
            portion = min(batch, seconds-offset)
            raw = handle.read(portion*width)
            check(len(raw) == portion*width, "invalid-length")
            hasher.update(raw)
            result = combine(result, classify(raw, portion, rule))
        check(not handle.read(1) and hasher.hexdigest() == signal, "digest-mismatch")
    return result


def passed(counts):
    return counts[-1]/sum(counts)


def by_family(members):
    groups = defaultdict(list)
    for p in members:
        groups[p.family].append(p)
    return groups


def mean(values):
    return math.fsum(values)/len(values)


def balanced(groups, measure):
    return mean([mean([measure(p) for p in members]) for members in groups.values()])


def rounded(value):
    return round(value, 3)


def outward(lo, hi):
    return [math.floor(lo*1000)/1000, math.ceil(hi*1000)/1000]


def interval(value, families, delta=False):
    # Four fixed bands times two family-level estimands, each with two tails.
    radius = math.sqrt(math.log(2*8/.05)/(2*families))*(2 if delta else 1)
    return outward(max(-1 if delta else 0, value-radius), min(1, value+radius))


def extremum(fixed, optional, maximum):
    """For every possible number included, the optimal subset is a sorted prefix."""
    choose = max if maximum else min
    best = mean(fixed)
    total, n = math.fsum(fixed), len(fixed)
    for value in sorted(optional, reverse=maximum):
        total += value
        n += 1
        best = choose(best, total/n)
    return best


def sensitivity(groups, candidates):
    """Optimize membership first within each family and then across optional families."""
    if len(candidates) < MIN_FAMILIES:
        return None
    limits = []
    for maximum in (False, True):
        choose = max if maximum else min
        definite, optional = [], []
        for family, members in groups.items():
            definite.append(extremum([p.fraction for p in members],
                                      [p.fraction for p in candidates.get(family, ())], maximum))
        for family, members in candidates.items():
            if family not in groups:
                optional.append(choose(p.fraction for p in members))
        limits.append(extremum(definite, optional, maximum))
    return outward(*limits)


def coverage(groups, members):
    # Suppress the whole breakdown if a positive state could isolate a small group.
    for j in range(4):
        support = sum(any(p.counts[j] > 0 for p in family) for family in groups.values())
        if 0 < support < MIN_FAMILIES:
            return None
    totals = [sum(p.counts[j] for p in members) for j in range(4)]
    planned, recorded, assessable = sum(totals), sum(totals[1:]), sum(totals[2:])
    return dict(pooledSeconds=dict(planned=planned, recorded=recorded, assessable=assessable, passed=totals[3]),
                pooledPassOfAssessable=rounded(totals[3]/assessable) if assessable else None,
                familyFractionsOfPlanned={name:rounded(balanced(groups, lambda p: p.counts[j]/sum(p.counts)))
                                          for j, name in enumerate(STATES)})


def appointments(groups, members):
    # A supplied file can contain gaps or even no usable channels.
    for predicate in (lambda p: p.supplied > 0, lambda p: p.slots > p.supplied,
                      lambda p: p.slots > 1, lambda p: p.slots == 1):
        support = sum(any(predicate(p) for p in family) for family in groups.values())
        if 0 < support < MIN_FAMILIES:
            return None
    planned = sum(p.slots for p in members)
    supplied = sum(p.supplied for p in members)
    return dict(planned=planned, supplied=supplied, noFile=planned-supplied)


def paired(members):
    repeats = by_family(p for p in members if p.slots > 1)
    single = by_family(p for p in members if p.slots == 1)
    if len(repeats) < MIN_FAMILIES or 0 < len(single) < MIN_FAMILIES:
        return None
    delta = balanced(repeats, lambda p: passed(p.later)-passed(p.first))
    return dict(families=len(repeats), laterMinusFirst=rounded(delta),
                simultaneous95=interval(delta, len(repeats), delta=True))


def summarize(band, people, limits):
    members = [p for p in people if p.band == band]
    groups = by_family(members)
    if len(groups) < MIN_FAMILIES:
        return dict(band=band, withheld=True)
    value = balanced(groups, lambda p: p.fraction)
    candidates = by_family(p for p in people if p.band == UNRESOLVED and p.possible(*limits)) if limits else {}
    return dict(band=band, withheld=False, families=len(groups), people=len(members),
                familyPassOfPlanned=rounded(value), simultaneous95=interval(value, len(groups)),
                recordings=appointments(groups, members), timeBreakdown=coverage(groups, members),
                pairedChange=paired(members),
                possibleAgeBounds=sensitivity(groups, candidates))


def analyze(root, manifest_sha, policy_sha):
    """Read a pinned private bundle. Never return any identifier, private hash, absolute path or waveform."""
    digest(manifest_sha)
    digest(policy_sha)
    root = Path(root).absolute()
    check(os.name == "posix" and root.resolve(strict=True) == root and not root.is_relative_to(ROOT), "unsafe-storage")
    folder = os.open(root, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info = os.fstat(folder)
        check(info.st_uid == os.geteuid() and stat.S_IMODE(info.st_mode) == 0o700, "unsafe-storage")
        snapshots = {}
        rule = policy(control(folder, "policy.json", policy_sha, 16384, snapshots))
        data = control(folder, "manifest.json", manifest_sha, 1024**2, snapshots)
        cohort, schedule = prepare(data, policy_sha, rule)
        for person, index, seconds, signal in schedule:
            result = recording(folder, signal, seconds, rule, snapshots)
            participant = cohort[person]
            participant.supplied += int(signal is not None)
            if index == 0:
                participant.first = result
            else:
                participant.later = combine(participant.later, result)
        people = list(cohort.values())
        bands = [summarize(name, people, (lo,hi)) for lo,hi,name in BANDS]
        bands.append(summarize(UNRESOLVED, people, None))
        for name, before in snapshots.items():
            check(before == stable(os.stat(name, dir_fd=folder, follow_symlinks=False)), "source-changed")
        end = root.stat(follow_symlinks=False)
        check(os.path.samestat(info, end) and end.st_uid == info.st_uid and
              end.st_mode == info.st_mode and root.resolve(strict=True) == root, "source-changed")
    finally:
        os.close(folder)
    return dict(schema=REPORT, policy=rule, bands=bands,
                methodSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                software={"python":platform.python_version(), "numpy":np.__version__},
                weighting="Seconds within person, people within family and equal family weights per enrollment band.",
                uncertainty="95% simultaneous Hoeffding bounds across four bands and two estimands under independent families.",
                age="Possible age bounds vary unresolved memberships within the permitted months, separately per band.",
                privacy="Fewer than ten families withheld. Sparse breakdowns, paired comparisons and age bounds can be null.",
                limits="Local signal rules only. No inference of eligibility, permission, family identity, clinical utility or diagnosis.")


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise Refused("invalid-arguments")


def main(argv=None):
    cli = Parser(description=__doc__, allow_abbrev=False)
    cli.add_argument("directory")
    cli.add_argument("--manifest-sha256", required=True)
    cli.add_argument("--policy-sha256", required=True)
    try:
        args = cli.parse_args(argv)
        report = analyze(args.directory, args.manifest_sha256, args.policy_sha256)
        print(json.dumps(report, indent=2, sort_keys=True, allow_nan=False))
        return 0
    except (Exception, KeyboardInterrupt) as exc:
        reason = str(exc) if type(exc) is Refused else "unreadable-input"
        print(json.dumps(dict(status="refused", reason=reason), sort_keys=True))
        return 1


if __name__ == "__main__":
    sys.exit(main())
