"""Offline paired-night sensitivity of the fixed combined Sleep Telemetry checkpoint.

Only an authorized operator should run this on the canonical private caches.
Use Linux CPython 3.12 in the pinned encoder environment and a private scratch
directory outside both caches and the checkout. No acquisition or model path.

    set -euC
    umask 077
    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 MALLOC_ARENA_MAX=1
    export BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 NUMEXPR_NUM_THREADS=1
    for trial in 1 2
    do
        "$PYTHON" -I -B scripts/sleep_repeatability.py "$CASSETTE" "$TELEMETRY" "$SCRATCH" > "$PRIVATE/repeat-$trial.json"
    done
    cmp "$PRIVATE/repeat-1.json" "$PRIVATE/repeat-2.json"

Inspect statuses, peak memory and both identical receipts before any release.
"""
from fractions import Fraction
from hashlib import sha256
import os
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
PROTOCOL = "a197d9f4bce929291a52a943cb1f186f350f6912"
PLAN = "docs/SLEEP-REPEATABILITY-PLAN.md"
PRIOR_PLAN = "docs/SLEEP-CHECKPOINT-PLAN.md"
RECEIPT = "docs/SLEEP-CHECKPOINT-RESULTS.json"
OPERATOR = "scripts/sleep_checkpoint.py"
PINS = {
    PLAN: "2adccf226e877e1e3ab12d6ec4e701c930cf184919ad1c2f968b504ffabf63be",
    PRIOR_PLAN: "c66a66314b137cb33939cadcd0cddee2ecceb8cf3225ea2f7a1144d02b0f7c36",
    OPERATOR: "8380ba9a31e7b8af6a66c0eb5ccfea604946841c916f5ce8e6216e795a46748c",
    "scripts/sleep_checkpoint_scalar.py": "0903f44781158d339642817739e259aecd4f11e8ec38fb0226e97b676121d6aa",
    RECEIPT: "51f1213bc13dc354c764b1f7ee0b16a3962c7e6aa58a35f0bea838e26f6b5256",
}
MANIFEST = "ab7df72e9f72afa846b17bed1630c4163b5e7d9771de5449e9bae460a7a9b5a1"
CHECKPOINT = "5ef4f420f46ab58da51dd441dda4e34422a3a91d599e8238600d3e8d46800e82"
THREADS = ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
DRAW_COUNT, SEED = 10000, 823
OUTPUTS = ("matched", "mismatched", "contrast", "matchedLower", "matchedUpper",
           "mismatchedLower", "mismatchedUpper", "contrastLower", "contrastUpper")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def public(relative):
    path = ROOT / relative
    require(path.is_relative_to(ROOT) and path.resolve(strict=True) == path and path.is_file()
            and 0 < path.stat().st_size < 500000, "Unexpected public source")
    return path.read_bytes()


def pins():
    """Verify the dependency closure before importing project code."""
    for name, expected in PINS.items():
        require(sha256(public(name)).hexdigest() == expected, "Changed frozen source")
    names = public(PRIOR_PLAN).decode().split("```text\n", 1)[1].split("```", 1)[0].splitlines()
    require(len(names) == 20 and names == sorted(set(names)), "Invalid manifest")
    payload = "".join(f"{sha256(public(name)).hexdigest()}  {name}\n" for name in names)
    require(sha256(payload.encode("ascii")).hexdigest() == MANIFEST, "Changed dependencies")
    return sha256(public("scripts/sleep_repeatability.py")).hexdigest()


def offline(event, _args):
    if event in {"socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo", "subprocess.Popen",
                 "os.system", "os.exec", "os.posix_spawn"}:
        raise PermissionError("Offline computation only")


if __name__ == "__main__":
    try:
        import resource
        os.umask(0o077)
        sys.addaudithook(offline)
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        require(sys.flags.isolated and sys.dont_write_bytecode and len(sys.argv) == 4,
                "Use python -I -B with three private directories")
        for key in THREADS:
            os.environ[key] = "1"
        initial = pins()
        sys.path.insert(0, str(ROOT/"scripts"))
    except Exception:
        sys.exit("No report. Verify the public sources and isolated invocation.")

import numpy as np
import sleep_checkpoint as frozen


def close(left, right):
    require(np.allclose(left, right, atol=1e-12, rtol=0), "Independent arithmetic mismatch")


def verify_order(keys):
    require(len(keys) == 44 and all(re.fullmatch(r"ST7[0-9]{2}[12]J", k) for k in keys),
            "Invalid recording keys")
    people = sorted({k[:5] for k in keys})
    require(len(people) == 22 and list(keys) == [code+slot+"J" for code in people for slot in "12"],
            "Incomplete, duplicated or reordered slots")


def verify_pair(key, spec):
    require(set(spec) == {"PSG", "Hypnogram"}, "Missing pair component")
    for kind, (name, digest) in spec.items():
        require(re.fullmatch(r"sleep-telemetry/"+re.escape(key)+r"[0-9A-Z]-"+kind+r"\.edf", name)
                and re.fullmatch("[0-9a-f]{64}", digest), "Wrong pair binding")


def read_night(target, key, spec, models, decoded):
    verify_pair(key, spec)
    # Local reader ordinal zero identifies only this singleton invocation.
    ((ordinal, x, y, window, audit, tail),) = frozen.transfer.rows(target, {key: spec})
    require(ordinal == 0, "Unexpected singleton ordinal")
    frozen.check_night(x, audit, tail)
    direct, independent, spread = frozen.infer(x[:, :36], models, decoded)
    # tally checks each bincount against an explicit loop over scalar predictions.
    current = frozen.tally(y, window, direct, independent)
    require(current["full"].sum() == len(x) and current["sleepContext"].sum() == window.sum(),
            "Incorrect support")
    return current, audit, tail, int(np.count_nonzero(direct == independent)), spread


def collect(target, telemetry, models, decoded, reference):
    keys = sorted(telemetry)
    verify_order(keys)
    tables = np.zeros((22, 2, 5, 5), dtype=np.int64)
    totals = {k: np.zeros((5, 5), dtype=np.int64) for k in frozen.SCOPES}
    counts = np.zeros(4, dtype=np.int64)
    trailing = identical = 0
    maximum = 0.
    for i, key in enumerate(keys):
        person, slot = divmod(i, 2)
        require(int(key[5]) == slot+1 and key[:5] == keys[person*2][:5], "Wrong recording order")
        current, audit, tail, matched, spread = read_night(target, key, telemetry[key], models, decoded)
        tables[person, slot] = current["full"]
        for k in totals:
            totals[k] += current[k]
        counts += audit
        trailing += tail
        identical += matched
        maximum = max(maximum, spread)
        frozen.budget()
    require(np.array_equal(tables.sum(axis=(0, 1)), totals["full"])
            and counts.tolist() == list(frozen.AUDIT.values()) and trailing == 430
            and identical == int(counts[0]-counts[1:].sum()) == 39835, "Incomplete recording accounting")
    results = dict(scopes=frozen.reconcile(totals, reference), audit=frozen.AUDIT, trailingSeconds=trailing,
                   identicalDecisions=identical, decisions=int(totals["full"].sum()),
                   scorePositions=identical*5, maxScoreSpread=maximum, absoluteTolerance=frozen.TOLERANCE,
                   coefficientBitsEqual=True, samePathScoreBitsEqual=True)
    return tables, results


def verify_receipt(unique, fingerprint, reference, results):
    # Reconstruct the frozen publication from the same streaming pass.
    prior = dict(schema="cerebro-sleep-checkpoint-v1", protocol=frozen.PROTOCOL, planSha256=frozen.PLAN_SHA,
                 codeSha256=frozen.pins(), scalarSha256=frozen.SCALAR_SHA, manifestSha256=frozen.MANIFEST,
                 transferProtocol=reference["plan"], indexSha256=frozen.INDEX, featuresSha256=frozen.FEATURES,
                 checkpointSha256=fingerprint, checkpointBytes=frozen.scalar.SIZE,
                 classifier="Combined EEG and horizontal EOG. Normal equations and augmented QR.",
                 training=dict(people=78, nights=153, epochs=408916),
                 evaluation=dict(people=22, nights=44), indexedDigests=unique,
                 **{k: reference[k] for k in ("stages", "doi", "attribution", "license")},
                 limits="This checks implementation agreement on previously studied, reference-filtered epochs. "
                        "File digests cannot rule out the same people or re-encoded signals across studies. "
                        "Other models' exposure is unresolved. No clinical inference.", **results)
    require(frozen.encode(prior) == public(RECEIPT), "Checkpoint receipt mismatch")


def distances(tables):
    """Return [raw, standardized lower, standardized upper] pairwise distances."""
    require(isinstance(tables, np.ndarray) and tables.ndim == 4 and tables.shape[1:] == (2, 5, 5)
            and 3 <= len(tables) <= 22 and tables.dtype == np.int64 and np.all((tables >= 0) & (tables <= 2880)),
            "Malformed paired matrices")
    stages = tables.sum(axis=3)
    total = stages.sum(axis=2)
    require(np.all((total > 0) & (total <= 2880)), "Empty or invalid recording")
    hits = tables.diagonal(axis1=2, axis2=3)
    observed = hits.sum(axis=2)/total
    present = stages > 0
    lower = np.divide(hits, stages, out=np.zeros(stages.shape), where=present).sum(axis=2)/5
    upper = lower+(~present).sum(axis=2)/5
    raw = np.abs(observed[:, None, 0]-observed[None, :, 1])
    d1 = lower[:, None, 0]-upper[None, :, 1]
    d2 = lower[None, :, 1]-upper[:, None, 0]
    result = np.stack([raw, np.maximum(np.maximum(d1, d2), 0), np.maximum(-d1, -d2)])
    require(np.isfinite(result).all() and (result >= 0).all() and (result <= 1+1e-12).all()
            and (result[1] <= result[2]).all(), "Invalid distances")
    return result, dict(supportedNightStages=int(present.sum()), nightStages=total.size*5,
                        supportedPairedStages=int(present.all(axis=1).sum()), pairedStages=len(tables)*5)


def combine(matched, crossed):
    """Convert the two three-component distances to nine paired estimates."""
    return np.stack((matched[..., 0], crossed[..., 0], crossed[..., 0]-matched[..., 0],
                     matched[..., 1], matched[..., 2], crossed[..., 1], crossed[..., 2],
                     crossed[..., 1]-matched[..., 2], crossed[..., 2]-matched[..., 1]), axis=-1)


def observed(matrix):
    diagonal = np.eye(matrix.shape[1], dtype=bool)
    return combine(matrix[:, diagonal].mean(axis=1), matrix[:, ~diagonal].mean(axis=1))


def resample(matrix, draws):
    n = matrix.shape[1]
    require(draws.ndim == 2 and draws.shape[1] == n and 0 < len(draws) <= 64
            and draws.dtype == np.int64 and np.all((draws >= 0) & (draws < n)), "Invalid resample")
    # Exclude repeated source identities, including off-diagonal copies in a draw.
    different = draws[:, :, None] != draws[:, None, :]
    support = different.sum(axis=(1, 2))
    require((support > 0).all(), "No mismatched pairs in a draw")
    direct_w = matrix[:, draws, draws].mean(axis=-1).T
    crossed = matrix[:, draws[:, :, None], draws[:, None, :]]
    direct_c = (crossed.sum(axis=(2, 3), where=different[None, ...])/support).T
    multiplicities = np.zeros_like(draws)
    np.add.at(multiplicities, (np.arange(len(draws))[:, None], draws), 1)
    weights = multiplicities[:, :, None]*multiplicities[:, None, :]
    weights[:, np.arange(n), np.arange(n)] = 0
    require(np.array_equal(weights.sum(axis=(1, 2)), support), "Duplicate pair weighting")
    weighted_w = multiplicities @ matrix.diagonal(axis1=1, axis2=2).T/n
    weighted_c = np.einsum("bij,kij->bk", weights, matrix)/support[:, None]
    result = combine(weighted_w, weighted_c)
    close(result, combine(direct_w, direct_c))
    return result


def boot(matrix):
    generator = np.random.default_rng(SEED)
    values = np.empty((DRAW_COUNT, len(OUTPUTS)), dtype=np.float64)
    for start in range(0, DRAW_COUNT, 64):
        block = values[start:start+64]
        indices = generator.integers(0, matrix.shape[1], size=(len(block), matrix.shape[1]), dtype=np.int64)
        block[:] = resample(matrix, indices)
    return np.quantile(values, [.025, .975], axis=0, method="linear")


def exact_night(table):
    rows = table.tolist()
    sizes = [sum(r) for r in rows]
    total = Fraction(sum(rows[i][i] for i in range(5)), sum(sizes))
    recalls = [Fraction(rows[i][i], count) for i, count in enumerate(sizes) if count]
    return total, sum(recalls)/5, (sum(recalls)+5-len(recalls))/5


def exact_review(tables, matrix):
    """Independent fraction check and exact deletion signs. Never return a person-level row."""
    n = len(tables)
    nights = [[exact_night(row) for row in pair] for pair in tables]
    inside = [Fraction(0)]*3
    outside = [Fraction(0)]*3
    excluded = [Fraction(0)]*n
    diagonal = []
    for i, ((a, lo, hi), _) in enumerate(nights):
        for j, (_, (b, low, high)) in enumerate(nights):
            minimum = max(0, max(lo, low)-min(hi, high))
            maximum = max(abs(lo-high), abs(hi-low))
            raw = abs(a-b)
            target = inside if i == j else outside
            for pos, distance in enumerate((raw, minimum, maximum)):
                target[pos] += distance
            if i == j:
                diagonal.append(raw)
            else:
                excluded[i] += raw
                excluded[j] += raw
    w, wl, wh = (v/n for v in inside)
    c, cl, ch = (v/(n*(n-1)) for v in outside)
    exact = (w, c, c-w, wl, wh, cl, ch, cl-wh, ch-wl)
    close(observed(matrix), [float(x) for x in exact])
    contrasts = []
    for i in range(n):
        other = (outside[0]-excluded[i])/((n-1)*(n-2))
        matched = (inside[0]-diagonal[i])/(n-1)
        contrasts.append(other-matched)
        remaining = np.delete(np.delete(matrix, i, axis=1), i, axis=2)
        close(observed(remaining)[2], float(other-matched))
    deletion = dict(omissions=n, minimum=float(100*min(contrasts)), maximum=float(100*max(contrasts)),
                    positive=sum(v > 0 for v in contrasts), zero=sum(v == 0 for v in contrasts),
                    negative=sum(v < 0 for v in contrasts))
    return [float(v*100) for v in exact], deletion


def summarize(tables):
    matrix, support = distances(tables)
    reverse, other = distances(tables[:, ::-1])
    require(support == other and np.array_equal(reverse, matrix.transpose(0, 2, 1)), "Slot reversal mismatch")
    close(observed(matrix), observed(reverse))
    exact, deletion = exact_review(tables, matrix)
    intervals = boot(matrix)
    require(np.isfinite(intervals).all() and np.all(intervals[0] <= intervals[1]), "Invalid bootstrap interval")
    measures = {name: dict(estimate=exact[i], interval=(100*intervals[:, i]).tolist())
                for i, name in enumerate(OUTPUTS)}
    return dict(unit="percentage points", matchedPairs=len(tables), mismatchedPairs=len(tables)*(len(tables)-1),
                bootstrap=dict(draws=DRAW_COUNT, seed=SEED, unit="intact participant pair",
                               duplicates="exclude all same-code links from the mismatched reference"),
                observed={k: measures[k] for k in OUTPUTS[:3]},
                standardized={**support, **{k: measures[k] for k in OUTPUTS[3:]}}, deletion=deletion)


def run(training, target, scratch):
    code = pins()
    require(frozen.pins() == PINS[OPERATOR] and Path(frozen.__file__).resolve() == ROOT/OPERATOR,
            "Unexpected checkpoint implementation")
    frozen.runtime()
    frozen.directories(training, target, scratch)
    frozen.generated_controls()
    development, reference = frozen.references()
    cassette, telemetry, unique = frozen.inventory(training)
    verify_order(sorted(telemetry))
    for key, spec in telemetry.items():
        verify_pair(key, spec)
    before = frozen.inputs(training, target, cassette, telemetry)
    models = frozen.fit(training, cassette, development)
    fingerprint, decoded = frozen.checkpoint(models, scratch)
    require(fingerprint == CHECKPOINT, "Checkpoint bytes changed")
    tables, results = collect(target, telemetry, models, decoded, reference)
    verify_receipt(unique, fingerprint, reference, results)
    summary = summarize(tables)
    frozen.directories(training, target, scratch)
    require(frozen.inputs(training, target, cassette, telemetry) == before
            and frozen.inventory(training) == (cassette, telemetry, unique) and pins() == code, "Input drift")
    frozen.runtime()
    return dict(schema="cerebro-sleep-repeatability-v1", protocol=PROTOCOL, planSha256=PINS[PLAN],
                codeSha256=code, checkpointSha256=fingerprint, checkpointReceiptSha256=PINS[RECEIPT],
                checkpointOperatorSha256=PINS[OPERATOR], manifestSha256=MANIFEST,
                people=22, nights=44, retained=results["decisions"], agreements=results["scopes"]["full"]["agreements"],
                **{key: reference[key] for key in ("doi", "attribution", "license", "stages")}, **summary,
                limits="Descriptive agreement with historical ratings, conditional on a shared checkpoint and "
                       "retained epochs. Reused recordings and mismatched links are dependent. Stage bounds "
                       "cover absent support and can be conservative. No intervention, identity or clinical inference.")


if __name__ == "__main__":
    try:
        data = frozen.encode(run(*(Path(value) for value in sys.argv[1:])))
        require(pins() == initial and len(data) <= 8192, "Source or output changed")
        frozen.budget()
        sys.stdout.buffer.write(data)
    except Exception:
        sys.exit("No report. Check checkpoint replay, pairing, arithmetic, input integrity and resources.")
