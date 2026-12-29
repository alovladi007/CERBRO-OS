"""Aggregate the frozen CHB extension from validated receipts. Never read a waveform or file.

The caller owns release selection, source and software checks, validation of the
original 44 records and calibration lock, and publication review. Keep incremental
reports private, since differences between successive totals can reveal a file.
"""
from collections import Counter
from statistics import median

from chb_signal import np, validate
from chb_signal_source import Record, require


METHOD = "95bec1c6fc7fc979931d39e0f9184dfc3045d38ee8c4bcd62f0ffe6a26ad40e6"
PEOPLE = tuple(range(7, 22))
DRAWS, SEED = 10_000, 55291
FRAME = dict(people=15, files=473, positiveFiles=92, negativeFiles=381, events=128, summarySeconds=2_083_599)
METRICS = ("events", "matched", "missed", "alarms", "falseAlarms")


def inventory(records):
    positive = sum(bool(r.events) for r in records)
    return dict(people=len({r.person for r in records}), files=len(records), positiveFiles=positive,
                negativeFiles=len(records)-positive, events=sum(len(r.events) for r in records),
                summarySeconds=sum(r.seconds for r in records))


def checked(records, rows, prior):
    """Reject contamination and misalignment even when the receipt objects are individually valid."""
    require(isinstance(records, tuple) and len(records) == FRAME["files"] and
            isinstance(rows, dict) and isinstance(prior, frozenset) and len(prior) == 30,
            "Expected the complete evaluation frame and prior receipt set")
    require(all(isinstance(r, Record) and r.development is False and type(r.person) is int
                and r.person in PEOPLE and type(r.seconds) is int and 600 <= r.seconds <= 14400
                and bool(r.events) == bool(r.annotation) for r in records),
            "Invalid evaluation membership")
    digests = {r.digest for r in records}
    require(len(digests) == len(records) == len({r.path for r in records})
            and prior <= rows.keys() <= digests and inventory(records) == FRAME,
            "Duplicate, missing, unknown or changed recording")
    previous = tuple(r for r in records if r.digest in prior)
    require(Counter((r.person, bool(r.events)) for r in previous) ==
            Counter((p, positive) for p in PEOPLE for positive in (False, True))
            and sum(len(r.events) for r in previous) == 17 and sum(r.seconds for r in previous) == 154675,
            "Incomplete original pairs")
    key = rows[previous[0].digest]["key"]
    require(key["method"]["methodSha256"] == METHOD and key["lock"], "Unexpected detector or lock")
    for r in records:
        if r.digest in rows:
            expected = dict(method=key["method"], lock=key["lock"], edf=r.digest, annotation=r.annotation)
            validate(rows[r.digest], expected, r)


def observed(pairs):
    """Only counts and verified EDF denominators, including unscored time."""
    counts = {k: sum(row["metrics"][k] for _, row in pairs) for k in METRICS}
    seconds = sum(row["summary"]["seconds"] for _, row in pairs)
    return dict(files=len(pairs), seconds=seconds, **counts)


def exposure(pairs):
    summaries = [row["summary"] for _, row in pairs]
    fields = ("bytes", "samples", "seconds", "summarySeconds", "qualitySeconds", "readySeconds",
              "warmupSeconds", "unreadyAfterWarmup", "checkedChannelSeconds")
    result = {k: sum(s[k] for s in summaries) for k in fields}
    require(result["seconds"] == result["warmupSeconds"] + result["readySeconds"] + result["unreadyAfterWarmup"],
            "Readiness accounting changed")
    result.update(files=len(pairs), minimumChannels=min(s["channels"] for s in summaries),
                  maximumChannels=max(s["channels"] for s in summaries),
                  clockDiscrepancies=sum(s["clockShiftSeconds"] != 0 for s in summaries),
                  maximumClockShiftSeconds=max(abs(s["clockShiftSeconds"]) for s in summaries),
                  markerDifferences=sum(row["timing"]["markerDifferences"] for _, row in pairs),
                  maximumMarkerShiftSamples=max(row["timing"]["maximumMarkerShiftSamples"] for _, row in pairs))
    return result


def delays(pairs):
    """Signed detector start minus reference start among matched events. Never disclose individual times."""
    times = [t for _, row in pairs for t in row["metrics"]["latencies"]]
    return dict(matched=len(times), early=sum(t < 0 for t in times), simultaneous=times.count(0),
                late=sum(t > 0 for t in times), median=median(times) if times else None,
                mean=sum(times)/len(times) if times else None)


def participant_draws():
    """Use the original split order in every endpoint, even if input files arrive out of order."""
    n = len(PEOPLE)
    indices = np.random.default_rng(SEED).integers(0, n, size=(DRAWS, n))
    multiplicities = np.zeros((DRAWS, n), dtype=np.int64)
    np.add.at(multiplicities, (np.arange(DRAWS)[:, None], indices), 1)
    return indices, multiplicities


def interval(values, check):
    """Cross-check each draw and its percentile limits using participant multiplicities."""
    require(np.allclose(values, check, rtol=1e-12, atol=1e-12), "Participant resampling disagrees")
    limits = np.quantile(values, [.025, .975], method="linear")
    ordered = np.sort(check)
    for p, value in zip((.025, .975), limits):
        pos = p*(len(ordered)-1)
        lo = int(pos)
        other = ordered[lo] + (pos-lo)*(ordered[lo+1]-ordered[lo])
        require(np.isclose(value, other, rtol=1e-12, atol=1e-12), "Percentile disagreement")
    return limits.tolist()


def estimate(counts, scale, draws):
    """Pool numerator/denominator within each person first. Compare two population weightings."""
    totals = np.asarray(counts, dtype=np.int64)
    require(totals.shape == (len(PEOPLE), 2) and np.all(totals[:, 0] >= 0) and np.all(totals[:, 1] > 0),
            "Missing participant denominator")
    indices, multiplicities = draws
    numerator, denominator = totals.T
    person = scale*numerator/denominator
    direct = totals[indices].sum(axis=1)
    weighted = multiplicities @ totals
    require(np.array_equal(direct, weighted) and np.all(multiplicities.sum(axis=1) == len(PEOPLE)),
            "Participant counts disagree")
    return dict(pooled=float(scale*numerator.sum()/denominator.sum()),
                meanParticipant=float(person.mean()),
                pooledInterval95=interval(scale*direct[:, 0]/direct[:, 1],
                                          weighted[:, 0]/weighted[:, 1]*scale),
                meanParticipantInterval95=interval(person[indices].mean(axis=1),
                                                   (multiplicities @ person)/len(PEOPLE)))


def report(records, rows, prior):
    """Return one group aggregate. Omit each point estimate until its entire stratum is verified."""
    checked(records, rows, prior)
    pairs = [(r, rows[r.digest]) for r in records if r.digest in rows]
    verified = inventory([r for r, _ in pairs])
    missing = inventory([r for r in records if r.digest not in rows])
    negatives = [(r, row) for r, row in pairs if not r.events]
    counts = dict(all=observed(pairs), negative=observed(negatives),
                  prior=observed([(r, row) for r, row in pairs if r.digest in prior]),
                  additional=observed([(r, row) for r, row in pairs if r.digest not in prior]))
    require(counts["all"]["events"] == verified["events"] and
            verified["events"] + missing["events"] == FRAME["events"], "Event inventory changed")

    # An absent file contributes no outcome or EDF time. Summary clocks quantify only the target frame.
    endpoints = dict(sensitivity=None, falseAlarmsPerHour=None, negativeFalseAlarmsPerHour=None)
    bounds = delay = resampling = None
    if missing["positiveFiles"]:
        matched = counts["all"]["matched"]
        bounds = [matched/FRAME["events"], (matched + missing["events"])/FRAME["events"]]
    else:
        delay = delays(pairs)
    if not missing["positiveFiles"] or not missing["negativeFiles"]:
        draws = participant_draws()
        by_person = [observed([(r, row) for r, row in pairs if r.person == p]) for p in PEOPLE]
        if not missing["positiveFiles"]:
            endpoints["sensitivity"] = estimate([(v["matched"], v["events"]) for v in by_person], 1, draws)
        if not missing["negativeFiles"]:
            background = [observed([(r, row) for r, row in negatives if r.person == p]) for p in PEOPLE]
            endpoints["negativeFalseAlarmsPerHour"] = estimate(
                [(v["falseAlarms"], v["seconds"]) for v in background], 3600, draws)
        if not missing["files"]:
            endpoints["falseAlarmsPerHour"] = estimate(
                [(v["falseAlarms"], v["seconds"]) for v in by_person], 3600, draws)
        resampling = dict(seed=SEED, draws=DRAWS, numpy=np.__version__, unit="participant",
                          participantsPerDraw=len(PEOPLE), method="default_rng PCG64 percentile 95% linear",
                          sharedDraws=True, participantCountCheck=True)
    return dict(frame=inventory(records), verified=verified, missing=missing, exposure=exposure(pairs),
                counts=counts, sensitivityBounds=bounds, delaySeconds=delay,
                endpoints=endpoints, resampling=resampling)
