"""One offline Cork hour-choice candidate. Only publish after comparing two fresh runs.

From the repository root, use Linux CPython 3.12 and NumPy 2.3.5 in the encoder
environment. HOURS must be the approved hours.json in a private directory
outside the repository. Use new output names in a separate private directory.

    set -euC
    umask 077
    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
    export BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 NUMEXPR_NUM_THREADS=1 MALLOC_ARENA_MAX=1
    for trial in 1 2
    do
        "$PYTHON" -I -B scripts/cork_hour_choice.py "$HOURS" > "$PRIVATE/choice-$trial.json"
    done
    cmp "$PRIVATE/choice-1.json" "$PRIVATE/choice-2.json"

Review the group-only output before release. Insufficient support means
withholding all new estimates. No waveform, network or newly acquired input.
"""
from collections import Counter, defaultdict
from fractions import Fraction
from hashlib import sha256
from itertools import product
import json
import math
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
PROTOCOL = "25d09d7945c6e953eeee9411edddb7432c905e71"
PLAN = "docs/CORK-HOUR-CHOICE-PLAN.md"
EVIDENCE = "web/lib/cork-continuity-evidence.mjs"
PINS = {
    PLAN: "9484ff54b9c04561f29dcf14bd4ddf2e2d3f5bff4a147dc1d339c99920e8e3c5",
    EVIDENCE: "ddab8130afe89cbfeb93e888630399814c8b9c4133fe44aeb9f4aa2177ff07a1",
    "docs/CORK-CONTINUITY-PLAN.md": "318f2f4dea5dd592903a194cd0ff18acdcc19ab4cfbb0c4252d39ac1056ca712",
    "scripts/cork_source.py": "91380c6bcae27ee1176cbb38912f4a185a26e3495a8b2a2267f29d7257d9d941",
    "scripts/cork_acquire.py": "af9b988ac9d476cd93ee346deef9e08e02e47ac6fd9f9807c8ea5926c7f7448b",
    "scripts/cork_continuity.py": "4cdeb867a31144c83cc61cc334a343ad413ac602a5f5deb797f7e823a24b353f",
}
THREADS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
N, DRAWS, SEED = 16, 10_000, 53170
COVERAGE = dict(people=53, hours=169, minutes=10075)
PAIRED = dict(grade1=dict(people=N, hours=37, minutes=2212),
              grades23=dict(people=N, hours=28, minutes=1679), both=N, either=N)
LIMIT_KIB = 160 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def encode(value):
    return (json.dumps(value, sort_keys=True, indent=2, allow_nan=False) + "\n").encode()


def references():
    for name, digest in PINS.items():
        path = ROOT/name
        require(path.is_file() and not path.is_symlink() and path.stat().st_size < 262144,
                "Unsafe method or evidence file")
        raw = path.read_bytes()
        require(sha256(raw).hexdigest() == digest, "Frozen reference changed")
        if name == EVIDENCE:
            text = raw.decode().strip()
            prefix = "export const corkContinuity = "
            require(text.startswith(prefix) and text.endswith(";"), "Invalid public receipt")
            receipt = json.loads(text[len(prefix):-1])
    return receipt, sha256(Path(__file__).read_bytes()).hexdigest()


def offline(event, _args):
    if event in ("socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo", "subprocess.Popen"):
        raise PermissionError("Offline operation only")


if __name__ == "__main__":
    os.umask(0o077)
    sys.addaudithook(offline)
    for key in THREADS:
        os.environ[key] = "1"
    try:
        require(len(sys.argv) == 2 and sys.flags.isolated and sys.dont_write_bytecode,
                "Use python -I -B with one approved summary file")
        references()  # Validate the frozen reader before importing it.
    except Exception:
        sys.exit("No report. Use the frozen study with python -I -B and one private summary file.")
    sys.path.insert(0, str(ROOT/"scripts"))

import numpy as np
import cork_continuity as prior


def runtime():
    require(sys.platform == "linux" and sys.implementation.name == "cpython"
            and sys.version_info[:2] == (3, 12) and np.__version__ == "2.3.5"
            and all(os.environ.get(key) == "1" for key in THREADS), "Use the locked encoder environment")
    import resource
    require(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss <= LIMIT_KIB, "Peak memory limit exceeded")
    require(Path(prior.__file__).resolve() == ROOT/"scripts/cork_continuity.py"
            and Path(prior.source.__file__).resolve() == ROOT/"scripts/cork_source.py",
            "Reader location changed")


def frame(rows, receipt):
    """Independently recover the published paired comparison before removing partial hours."""
    prior.verify(rows)
    require(prior.support(rows) == COVERAGE == receipt["coverage"]["all"]
            and [sum(row[k] for row in rows) for k in ("invalidMinutes", "ties", "rejected")] == [65, 0, 1176],
            "Unexpected coverage")
    sides = (defaultdict(list), defaultdict(list))
    for r in rows:
        if r["minutes"] >= 45 and r["grade"] in (1, 2, 3):
            sides[int(r["grade"] != 1)][r["person"]].append(r)
    keys = sorted(sides[0].keys() & sides[1].keys())
    paired = receipt["sensitivity"]["paired"]
    require(paired["status"] == "reported" and paired["support"] == PAIRED and len(keys) == N,
            "Paired support changed")
    means = []
    for label, side in zip(("grade1", "grades23"), sides, strict=True):
        require(prior.support([r for k in keys for r in side[k]]) == PAIRED[label], "Paired hours changed")
        means.append(sum(sum(Fraction(r["adjacent"], r["minutes"]) for r in side[k])/len(side[k])
                         for k in keys)/N)
    expected = paired["measures"]["observed"]["difference"]["value"]
    require(abs(float(means[1]-means[0]) - expected) <= 1e-12, "Paired difference changed")
    selected = []
    for key in keys:
        pair = tuple(tuple(r for r in side[key] if r["minutes"] == 60
                           and not (r["invalidMinutes"] or r["ties"] or r["rejected"])) for side in sides)
        require(all(pair) and sum(map(len, pair)) <= 5, "Complete support changed")
        selected.append(pair)
    return selected


def choices(pairs, field):
    """Return within-infant marginal choices and an independent grade-wise rational expectation."""
    differences = []
    expected = Fraction()
    for first, other in pairs:
        a, b = [r[field] for r in first], [r[field] for r in other]
        differences.append(tuple(right-left for left, right in product(a, b)))
        expected += Fraction(sum(b), len(b)) - Fraction(sum(a), len(a))
    return differences, expected/(60 * len(pairs))


def verify_dense(groups, counts):
    """Independent reverse-order convolution. Even 6**16 ways fit in a signed 64-bit integer."""
    dense = np.ones(1, dtype=np.int64)
    start = 0
    for values in reversed(groups):
        low, high = min(values), max(values)
        dest = np.zeros(len(dense)+high-low, dtype=np.int64)
        for value in values:
            offset = value-low
            dest[offset:offset+len(dense)] += dense
        dense, start = dest, start+low
    require(len(counts) == np.count_nonzero(dense)
            and all(start <= s < start+len(dense) and dense[s-start] == ways for s, ways in counts.items()),
            "Independent multiplicities disagree")


def distribution(groups):
    require(1 <= len(groups) <= N and all(1 <= len(g) <= 6 and all(
        type(v) is int and -660 <= v <= 660 for v in g) for g in groups), "Invalid differences")
    counts = {0: 1}
    for values in groups:
        updated = defaultdict(int)
        for total, count in counts.items():
            for v in values:
                updated[total+v] += count
        counts = updated
    require(sum(counts.values()) == math.prod(map(len, groups)) <= 6**N
            and min(counts) == sum(map(min, groups)) and max(counts) == sum(map(max, groups)),
            "Choice mass or extrema changed")
    verify_dense(groups, counts)
    return counts


def choice_quantiles(counts):
    """Exact first crossings including jumps at exactly 1/40 and 39/40."""
    total = sum(counts.values())
    found = []
    cumulative = 0
    for value in sorted(counts):
        cumulative += counts[value]
        while len(found) < 2 and 40*cumulative >= (1, 39)[len(found)]*total:
            found.append(value)
    require(len(found) == 2, "Incomplete choice quantiles")
    return found


def probability(counts):
    """Serialize only rounded percentages. Exact zero and certainty remain distinguishable."""
    total = sum(counts.values())
    numerator = sum(n for value, n in counts.items() if value <= 0)
    if numerator in (0, total):
        return "0%" if not numerator else "100%"
    units = (2000*numerator+total)//(2*total)
    if units in (0, 1000):
        return "<0.1%" if not units else ">99.9%"
    return f"{units//10}.{units%10}%"


def resamples():
    indices = np.random.default_rng(SEED).integers(0, N, size=(DRAWS, N), dtype=np.int64)
    weights = np.zeros((DRAWS, N), dtype=np.int64)
    np.add.at(weights, (np.arange(DRAWS)[:, None], indices), 1)
    require(np.all(weights.sum(axis=1) == N), "Invalid bootstrap weights")
    return indices, weights


def estimate(values, draws):
    """Scale by lcm(1..6) to preserve exact sums for means of up to six choices."""
    indices, weights = draws
    require(len(values) == N and all(abs(v) <= 660 and 60 % v.denominator == 0 for v in values),
            "Invalid participant contributions")
    units = np.array([int(v*60) for v in values], dtype=np.int64)
    scale = N * 60 * 60
    totals = units[indices].sum(axis=1)
    require(totals.shape == (DRAWS,) and np.isfinite(totals).all()
            and np.array_equal(totals, weights @ units), "Bootstrap indexing mismatch")
    ordered = np.sort(totals)
    bounds = []
    for numerator in (1, 39):
        i, rem = divmod((DRAWS-1)*numerator, 40)
        bounds.append(((40-rem)*int(ordered[i]) + rem*int(ordered[i+1]))/(40*scale))
    require(np.allclose(bounds, np.quantile(totals/scale, [.025, .975], method="linear"), rtol=0, atol=1e-12),
            "Bootstrap interval mismatch")
    return dict(value=int(units.sum())/scale, bootstrap95=bounds)


def measurement(groups, expected, draws):
    require(len(groups) == N, "Unpaired sample")
    counts = distribution(groups)
    scale = 60*N
    mean = Fraction(sum(v*n for v, n in counts.items()), scale*sum(counts.values()))
    require(mean == expected, "Choice expectation disagrees with grade-wise means")
    low = estimate(list(map(min, groups)), draws)
    high = estimate(list(map(max, groups)), draws)
    uniform = estimate([Fraction(sum(g), len(g)) for g in groups], draws)
    require((low["value"], high["value"], uniform["value"]) ==
            (min(counts)/scale, max(counts)/scale, float(mean)), "Marginal estimates disagree")
    return dict(lower=low, upper=high, uniform=uniform,
                choice95=[value/scale for value in choice_quantiles(counts)],
                nonpositiveProbability=probability(counts))


def summarize(rows, receipt):
    paired = frame(rows, receipt)
    observed, control = (choices(paired, key) for key in ("adjacent", "shuffled"))
    require(list(map(len, observed[0])) == list(map(len, control[0])), "Unmatched control")
    if (sum(len(g) > 1 for g in observed[0]) < 5 or
            any(sum(len(set(g)) > 1 for g in groups) < 5 for groups, _ in (observed, control))):
        return dict(status="insufficientSupport", coverage=COVERAGE)
    draws = resamples()
    study = measurement(*observed, draws)
    shuffled = measurement(*control, draws)
    lower = study["lower"]
    lo, hi = shuffled["uniform"]["bootstrap95"]
    return dict(status="reported", coverage=COVERAGE, pairedPeople=N, selectedHours=2*N, selectedMinutes=120*N,
                observed=study, shuffled=shuffled, allChoicesPositive=lower["value"] > 0,
                positiveWithResampling=lower["value"] > 0 and lower["bootstrap95"][0] > 0,
                residualControlContrast=lo > 0 or hi < 0)


def controls():
    for case in (((1, 1, 2), (0, -1), (1, -1)), ((-2, -1), (0, 1)), ((0,), (0,)), ((660, -660), (4,))):
        require(distribution(case) == Counter(map(sum, product(*case))), "Generated enumeration mismatch")


def run(path):
    runtime()
    receipt, method = references()
    controls()
    require(path.name == "hours.json", "Expected the original hourly summary file")
    rows = prior.read(path)
    require(encode(prior.run(path)) == encode(receipt), "Original replay disagreement")
    result = summarize(rows, receipt)
    require(prior.read(path) == rows and references() == (receipt, method), "Source drift during replay")
    runtime()
    return dict(schema="cerebro-cork-hour-choice-v1", protocol=PROTOCOL, planSha256=PINS[PLAN], codeSha256=method,
                parentProtocol=receipt["protocol"], parentEvidenceSha256=PINS[EVIDENCE],
                summariesSha256=prior.PRIVATE_SHA, archiveSha256=prior.ARCHIVE_SHA,
                **{k: receipt[k] for k in ("source", "version", "doi", "descriptor", "license")},
                method=dict(contrast="Grades 2–3 minus grade 1, adjacent quiet pairs per minute",
                            selection="One complete hour per side per infant, equal infant weights",
                            reference="Independent uniform choices within each side and infant",
                            control="Original single within-minute shuffle on the same complete hours",
                            bootstrap=dict(unit="paired infant", seed=SEED, draws=DRAWS, method="linear percentile")),
                limits="Previously studied excerpts at one unit. The choice range is conditional on these hours. "
                       "No independent replication, causal, physiological or clinical inference.", **result)


if __name__ == "__main__":
    try:
        candidate = encode(run(Path(sys.argv[1])))
        require(len(candidate) <= 8192, "Aggregate output limit exceeded")
        runtime()
        sys.stdout.buffer.write(candidate)
    except Exception:
        sys.exit("No report. Check frozen inputs, runtime, coverage, arithmetic and memory limit.")
