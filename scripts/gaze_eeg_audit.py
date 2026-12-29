"""Offline, aggregate-only review of paired optical gaze and EEG. See docs/GAZE-EEG-AUDIT.md."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from math import cos, fsum, isfinite, log, pi, sin, sqrt
import os
from pathlib import Path
from random import Random
import re
import stat
import sys


SCHEMA = "cerebro-gaze-eeg-private-v1"
ORIGINS = ("generated-control", "operator-declared-local")
DESIGN = dict(eegHz=128, eegChannels=["C3", "C4"], eegUnit="uV", eyeHz=60,
              eyeMethod="optical", eyeAxes=["horizontal", "vertical"], eyeUnit="degrees",
              clockUnit="us")
SPLITS = ("development", "held")
CELLS = tuple((hand, cue) for hand in ("L", "R") for cue in ("L", "R", "C"))
CONDITIONS = {
    "all": CELLS,
    "aligned": (("L", "L"), ("R", "R")),
    "opposite": (("L", "R"), ("R", "L")),
    "central": (("L", "C"), ("R", "C")),
    "directional": tuple(cell for cell in CELLS if cell[1] != "C"),
}
MIN_PEOPLE, MIN_TRIALS = 10, 2
SEED, DRAWS = 7485, 2000
MAX_TIME = 100_000_000_000
REASONS = ("noEEG", "noEye", "eegMissing", "eegAmplitude", "eyeCoverage")
ROOT = Path(__file__).resolve().parents[1]


class Invalid(ValueError):
    """Fixed messages only. Never include file paths or private values."""


def require(ok, reason):
    if not ok:
        raise Invalid(reason)


def fields(item, *keys):
    require(type(item) is dict and item.keys() == set(keys), "Unexpected record fields")


def integer(x, a=0, b=MAX_TIME):
    return type(x) is int and a <= x <= b


def unique(pairs):
    obj = dict(pairs)
    require(len(pairs) == len(obj), "Duplicate JSON field")
    return obj


def parse(raw):
    try:
        return json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    except Invalid:
        raise
    except (ValueError, UnicodeError, RecursionError):
        raise Invalid("Malformed JSON record") from None


def header(data, origin):
    fields(data, "schema", "origin", "authorized", "design", "reference", "people")
    require(data["schema"] == SCHEMA and origin in ORIGINS and data["origin"] == origin
            and data["authorized"] is True, "Check source declaration and local authorization")
    require(data["design"] == DESIGN and data["reference"] in ("average", "linked-mastoids", "Cz"),
            "Unexpected acquisition configuration")
    people = data["people"]
    require(type(people) is list and 2*MIN_PEOPLE <= len(people) <= 100, "Unexpected cohort size")
    seen, counts = set(), Counter()
    for person in people:
        fields(person, "participant", "split", "schedule")
        code, split, schedule = (person[k] for k in ("participant", "split", "schedule"))
        require(type(code) is str and re.fullmatch(r"p-[a-f0-9]{16}", code) and code not in seen,
                "Invalid or repeated participant key")
        seen.add(code)
        require(split in SPLITS, "Unknown assignment")
        counts[split] += 1
        require(type(schedule) is list and 18 <= len(schedule) <= 300 and
                all(type(c) is list and tuple(c) in CELLS for c in schedule),
                "Invalid planned instruction or cue")
        cells = Counter(map(tuple, schedule))
        require(len(cells) == 6 and len(set(cells.values())) == 1, "Counterbalanced schedule required")
    require(min(counts[s] for s in SPLITS) >= MIN_PEOPLE, "Insufficient planned people per split")
    return people


def clock(session, code):
    fields(session, "participant", "pulses")
    pulses = session["pulses"]
    require(session["participant"] == code and type(pulses) is list and 4 <= len(pulses) <= 600
            and all(type(p) is list and len(p) == 2 and all(map(integer, p)) for p in pulses),
            "Invalid synchronization record")
    for a, b in zip(pulses, pulses[1:]):
        require(0 < b[0]-a[0] <= 120_000_000 and b[1] > a[1], "Missing or unordered reference pulses")
    (e0, g0), (e1, g1) = pulses[0], pulses[-1]
    scale = (e1-e0)/(g1-g0)
    require(abs(scale-1) <= .0005, "Excessive clock drift")

    def map_eye(t):
        return e0 + (t-g0)*scale

    require(all(abs(map_eye(g)-e) <= 2000 for e, g in pulses[1:-1]), "Pulse residual exceeds two ms")
    return e0, e1, map_eye


# Periodic Hann taper and integer Fourier bins for a one-second 128 Hz segment.
TAPER = tuple(.5-.5*cos(2*pi*i/128) for i in range(128))
BANDS = (range(8, 13), range(16, 25))
KERNEL = {k: tuple(w*complex(cos(2*pi*k*i/128), -sin(2*pi*k*i/128))
                   for i, w in enumerate(TAPER)) for band in BANDS for k in band}


def eeg_features(samples):
    if any(v is None for v in samples):
        return None, "eegMissing"
    values = []
    for channel in zip(*samples):
        if not 1 <= max(channel)-min(channel) <= 200:
            return None, "eegAmplitude"
        mean = fsum(channel)/128
        x = [v-mean for v in channel]
        for band in BANDS:
            power = fsum(abs(sum(a*b for a, b in zip(x, KERNEL[k])))**2 for k in band)
            values.append(log(max(power / 128**2, 1e-12)))
    return tuple(values), None


def eye_features(samples):
    valid = [point for point in samples if point is not None]
    if len(valid) < 54:
        return None, "eyeCoverage"
    return tuple(fsum(col)/len(valid) for col in zip(*valid)), None


def stream(record, code, slot, trigger, modality, map_eye):
    """Check every observed timestamp. Missing values require their original time slot."""
    eye = modality == "eye"
    if record is None:
        return None, {"noEye" if eye else "noEEG"}
    fields(record, "participant", "slot", "triggerUs", "samples")
    require(record["participant"] == code and integer(record["slot"], slot, slot),
            "Modality or trial identity mismatch")
    at = record["triggerUs"]
    require(integer(at) and (abs(map_eye(at)-trigger) <= 3000 if eye else at == trigger),
            "Unmatched event trigger")
    hz = DESIGN[modality+"Hz"]
    raw = record["samples"]
    require(type(raw) is list and len(raw) == 2*hz, "Two complete timestamp grids required")
    points = []
    for i, row in enumerate(raw):
        require(type(row) is list and len(row) == 3 and integer(row[0]), "Invalid sample format")
        t, a, b = row
        target = trigger + (-1_500_000 if i < hz else 500_000) + (i % hz)*1_000_000/hz
        require(abs((map_eye(t) if eye else t)-target) <= (4000 if eye else 1500),
                "Samples do not align to the frozen time windows")
        require((a is None and b is None) or
                all(type(v) in (int, float) and -1e6 <= v <= 1e6 for v in (a, b)),
                "Invalid sensor values or unmatched missing pair")
        points.append(None if a is None or (eye and max(abs(a), abs(b)) > 45) else (a, b))
    extract = eye_features if eye else eeg_features
    pair = [extract(part) for part in (points[:hz], points[hz:])]
    return tuple(p[0] for p in pair), {reason for _, reason in pair if reason}


def observe(trial, code, slot, previous, sync):
    fields(trial, "participant", "slot", "triggerUs", "eye", "eeg")
    require(trial["participant"] == code and integer(trial["slot"], slot, slot), "Unexpected trial order")
    t = trial["triggerUs"]
    start, stop, map_eye = sync
    require(integer(t) and start+1_505_000 <= t <= stop-1_505_000 and t-previous >= 3_010_000,
            "Overlapping trials or missing bracketing pulses")
    eeg, errors = stream(trial["eeg"], code, slot, t, "eeg", map_eye)
    gaze, failed = stream(trial["eye"], code, slot, t, "eye", map_eye)
    errors.update(failed)
    if errors:
        return t, None, errors
    return t, dict(preEEG=eeg[0], preGaze=gaze[0], eeg=eeg[1], gaze=gaze[1],
                   combined=eeg[1]+gaze[1]), set()


def cohort(people, read):
    cohorts = {s: [] for s in SPLITS}
    counts = {s: [] for s in SPLITS}
    for person in people:
        code, split = person["participant"], person["split"]
        sync = clock(read(), code)
        accepted = {c: [] for c in CELLS}
        qc = Counter()
        previous = -MAX_TIME
        for slot, cell in enumerate(person["schedule"], start=1):
            previous, row, errors = observe(read(), code, slot, previous, sync)
            qc.update(errors)
            if not errors:
                accepted[tuple(cell)].append(row)
        complete = {c: len(rows) for c, rows in accepted.items()}
        eligible = min(complete.values()) >= MIN_TRIALS
        if eligible:
            cohorts[split].append((len(person["schedule"])//6, accepted))
        counts[split].append((len(person["schedule"]), complete, eligible, qc))
    return cohorts, {s: coverage(records) for s, records in counts.items()}


def coverage(records):
    planned = sum(n for n, _, _, _ in records)
    eligible = sum(ok for _, _, ok, _ in records)
    complete = sum(sum(c.values()) for _, c, _, _ in records)
    used = sum(sum(c.values()) for _, c, ok, _ in records if ok)
    summary = dict(enrolled=len(records), eligible=eligible, planned=planned, completePairs=complete,
                   analysisPairs=used, failedPairChecks=planned-complete, lostToPersonExclusion=complete-used)
    reasons = {}
    for key in REASONS:
        hits = [qc[key] for _, _, _, qc in records if qc[key]]
        reasons[key] = sum(hits) if not hits or len(hits) >= 5 else None
    summary["overlappingExclusions"] = reasons
    summary["cells"] = [
        dict(instruction=side, cue=cue, scheduled=planned//6,
             complete=sum(c[side, cue] for _, c, _, _ in records),
             used=sum(c[side, cue] for _, c, ok, _ in records if ok))
        for side, cue in CELLS]
    return summary


def sign(label):
    return 1 if label == "R" else -1


def solve(matrix, rhs):
    """Cholesky solve for the positive definite ridge system."""
    p = len(rhs)
    lower = [[0.]*p for _ in range(p)]
    beta = [0.]*p
    for i in range(p):
        for j in range(i+1):
            v = matrix[i][j]-fsum(lower[i][k]*lower[j][k] for k in range(j))
            if i == j:
                require(v > 0, "Invalid normal matrix")
                lower[i][i] = sqrt(v)
            else:
                lower[i][j] = v/lower[j][j]
        beta[i] = (rhs[i]-fsum(lower[i][k]*beta[k] for k in range(i)))/lower[i][i]
    for i in reversed(range(p)):
        beta[i] = (beta[i]-fsum(lower[k][i]*beta[k] for k in range(i+1, p)))/lower[i][i]
    require(all(map(isfinite, beta)), "Nonfinite coefficients")
    return beta


def fit(development, cells, key, task):
    """Equal mass per development participant, then per design cell, then per retained trial."""
    weighted = []
    for _, person in development:
        for c in cells:
            w = 1/(len(development)*len(cells)*len(person[c]))
            weighted.extend((w, row[key], sign(c[task])) for row in person[c])
    require(abs(fsum(w*y for w, _, y in weighted)) < 1e-10, "Unbalanced model target")
    indices = range(len(weighted[0][1]))
    means = [fsum(w*x[j] for w, x, _ in weighted) for j in indices]
    sd = [sqrt(fsum(w*(x[j]-means[j])**2 for w, x, _ in weighted)) for j in indices]

    def transform(x):
        return tuple((x[j]-means[j])/sd[j] if sd[j] > 1e-8 else 0. for j in indices)

    design = [(w, transform(x), y) for w, x, y in weighted]
    lhs = [[fsum(w*z[i]*z[j] for w, z, _ in design)+.1*(i == j) for j in indices] for i in indices]
    rhs = [fsum(w*z[j]*y for w, z, y in design) for j in indices]
    coeff = solve(lhs, rhs)

    def predict(row, _cell):
        value = fsum(a*b for a, b in zip(coeff, transform(row[key])))
        require(isfinite(value), "Invalid fitted score")
        return 1 if value >= 0 else -1

    return predict


def cue_rule(_row, cell):
    # Fixed negative control. Never supply the actual cue or instruction to any fitted model.
    return -1 if cell[1] == "L" else 1


def mean(values):
    return fsum(values)/len(values)


def interval(values, draws):
    distribution = sorted(fsum(values[i] for i in sample)/len(sample) for sample in draws)

    def percentile(p):
        x = (len(distribution)-1)*p
        j = int(x)
        return distribution[j]+(x-j)*(distribution[j+1]-distribution[j])

    return dict(estimate=mean(values), participant95=[percentile(.025), percentile(.975)])


def difference(a, b, draws):
    return interval([x-y for x, y in zip(a, b, strict=True)], draws)


def panel(held, enrolled, cells, task, models, draws):
    scores, estimates = {}, {}
    for name, predict in models.items():
        accuracy, worst, missing = [], [], []
        for planned, person in held:
            rates, hits, absent = [], 0, 0
            for c in cells:
                rows = person[c]
                correct = sum(predict(row, c) == sign(c[task]) for row in rows)
                hits += correct
                absent += planned-len(rows)
                rates.append(correct/len(rows))
            accuracy.append(mean(rates))
            worst.append(hits/(planned*len(cells)))
            missing.append(absent/(planned*len(cells)))
        scores[name] = accuracy
        lower = fsum(worst)/enrolled
        upper = (fsum(worst)+fsum(missing)+enrolled-len(held))/enrolled
        estimates[name] = dict(**interval(accuracy, draws), scheduledBounds=[lower, min(1., upper)])
    return estimates, scores


def comparison(cohorts, support):
    development, held = (cohorts[k] for k in SPLITS)
    enrolled = support["held"]["enrolled"]
    random = Random(SEED)
    draws = [tuple(random.randrange(len(held)) for _ in held) for _ in range(DRAWS)]
    all_cells = CONDITIONS["all"]
    feature_sets = ("preEEG", "preGaze", "gaze", "eeg", "combined")
    trained = {k: fit(development, all_cells, k, 0) for k in feature_sets}
    trained["cueRule"] = cue_rule
    instruction, scores = panel(held, enrolled, all_cells, 0, trained, draws)
    changes = {a+"-"+b: difference(scores[a], scores[b], draws)
               for a, b in (("combined", "gaze"), ("eeg", "preEEG"), ("gaze", "preGaze"))}
    directional = CONDITIONS["directional"]
    cue_models = {k: fit(development, directional, k, 1) for k in feature_sets if k != "combined"}
    cue, _ = panel(held, enrolled, directional, 1, cue_models, draws)
    aligned = {k: fit(development, CONDITIONS["aligned"], k, 0) for k in ("eeg", "gaze")}
    stress, paired = {}, {}
    for condition in ("aligned", "opposite", "central"):
        stress[condition], paired[condition] = panel(held, enrolled, CONDITIONS[condition], 0, aligned, draws)
    stress["oppositeMinusAligned"] = {
        k: difference(paired["opposite"][k], paired["aligned"][k], draws) for k in aligned}
    return dict(instruction=instruction, pairedChanges=changes, directionalCue=cue, alignedTraining=stress)


def review(source, origin, design_digest):
    """Consume manifest, synchronization records and paired trials from a bounded binary stream."""
    def line(limit=65_536):
        raw = source.readline(limit+1)
        require(0 < len(raw) <= limit and raw.endswith(b"\n"), "Missing, oversized or incomplete record")
        return raw

    raw = line(1_048_576)
    require(sha256(raw).hexdigest() == design_digest, "Plan commitment mismatch")
    manifest = parse(raw)
    people = header(manifest, origin)
    cohorts, support = cohort(people, lambda: parse(line()))
    require(source.read(1) == b"", "Unexpected trailing data")
    result = dict(schema="cerebro-gaze-eeg-aggregate-v1", origin=origin,
                  generatedControl=origin == "generated-control",
                  implementationSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                  limits="Operator declarations and synchronization do not verify authenticity, "
                         "gaze independence, neural origin, intent or device performance.")
    if min(map(len, cohorts.values())) < MIN_PEOPLE:
        return dict(result, status="insufficient paired support", minimumPerSplit=MIN_PEOPLE)
    return dict(result, status="complete", support=support,
                acquisition=dict(DESIGN, reference=manifest["reference"], synchronization="passed"),
                method=dict(weighting="equal people and cells", ridge=.1, bootstrapDraws=DRAWS,
                            seed=SEED, intervals="percentile, fixed training, held people only"),
                **comparison(cohorts, support))


def run(path, origin, digest):
    require(path.is_absolute() and path.resolve(strict=True) == path and not path.is_relative_to(ROOT)
            and path.is_file(), "Use a private canonical file outside the repository")
    for p in (path, path.parent):
        info = p.stat()
        require(info.st_uid == os.getuid() and not info.st_mode & 0o077, "Private file and directory required")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as source:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1
                and not info.st_mode & 0o077 and 0 < info.st_size <= 512*1024**2, "Unsafe local file")
        result = review(source, origin, digest)
        after = os.fstat(fd)
        require((info.st_size, info.st_mtime_ns, info.st_ctime_ns) ==
                (after.st_size, after.st_mtime_ns, after.st_ctime_ns), "Input changed during review")
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--origin", required=True, choices=ORIGINS)
    parser.add_argument("--design-sha256", required=True)
    args = parser.parse_args()
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        result = run(args.input, args.origin, args.design_sha256)
        print(json.dumps(result, allow_nan=False, indent=2, sort_keys=True))
        return 0 if result["status"] == "complete" else 2
    except Invalid as exc:
        print(str(exc), file=sys.stderr)
    except (OSError, RuntimeError, TypeError, ValueError, OverflowError, MemoryError):
        print("Cannot validate local input", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
