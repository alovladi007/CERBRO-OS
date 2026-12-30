"""Partition the difference in two published linear sleep studies using counts only.

Run with python -I -B scripts/sleep_transfer_mix.py. No external dependencies,
network access, training data, predictions or private workspace are needed.
"""
from fractions import Fraction
from hashlib import sha256
from itertools import product
import json
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
PLAN = "docs/SLEEP-TRANSFER-MIX-PLAN.md"
PLAN_SHA = "da7d0d96c652442367ddd5d9b9d66d1e3584787a70eeb1952c4e221dab683ce0"
STAGES = ["W", "1", "2", "3+4", "R"]
KEYS = {"bothCorrect", "bothWrong", "corrected", "lost"}
SCOPES = ("full", "sleepContext")


def check(ok, message):
    if not ok:
        raise ValueError(message)


def close(published, value):
    check(type(published) in (float, int) and abs(published - float(value)) <= 1e-12,
          "Published summary does not match its counts")


def pinned(root, name, expected):
    path = root / name
    check(path.resolve(strict=True) == path and path.is_file() and path.stat().st_size < 100000,
          "Unexpected reference path")
    data = path.read_bytes()
    check(sha256(data).hexdigest() == expected, f"Changed reference: {name}")
    return data.decode("utf8")


def references(root=ROOT):
    """Read the fixed releases as data. Never execute an imported script."""
    plan = pinned(root, PLAN, PLAN_SHA)
    rows = plan.split("```text\n")[1].split("```")[0].splitlines()
    hashes = {}
    data = {}
    for line in rows:
        digest, name = line.split("  ")
        raw = pinned(root, name, digest)
        if name.endswith(".mjs"):
            raw = raw.split("export const ", 1)[1].split(" = ", 1)[1].strip().removesuffix(";")
        hashes[name] = digest
        data[Path(name).stem] = json.loads(raw)
    return hashes, data


def pair(scope):
    return scope["paired"] if "paired" in scope else scope["pairs"]["combined-eeg"]


def profile(scope, people, epochs):
    """Reconcile both confusion matrices to the four paired outcomes per stage."""
    pairs = pair(scope)
    check(pairs["people"] == people and pairs["windows"] == epochs and len(pairs["stages"]) == 5,
          "Unexpected study denominator")
    counts, nets = [], []
    for row in pairs["stages"]:
        check(set(row) == KEYS and all(type(v) is int and v >= 0 for v in row.values())
              and sum(row.values()) > 0, "Invalid paired counts or absent stage")
        counts.append(sum(row.values()))
        nets.append(row["corrected"] - row["lost"])
    check(sum(counts) == epochs, "Stage counts do not add up")
    for method, outcome in (("eeg", "lost"), ("combined", "corrected")):
        model = scope["models"][method]
        hits = []
        for i, (n, cells, row) in enumerate(zip(counts, model["confusion"], pairs["stages"], strict=True)):
            check(len(cells) == 5 and all(type(v) is int and v >= 0 for v in cells)
                  and sum(cells) == n and cells[i] == row["bothCorrect"] + row[outcome],
                  "Confusion matrix does not match paired counts")
            hits.append(cells[i])
        close(model["accuracy"], Fraction(sum(hits), epochs))
        close(model["balanced"], sum(Fraction(h, n) for h, n in zip(hits, counts)) / 5)
    close(pairs["pooledChange"]["value"], Fraction(sum(nets), epochs))
    return counts, nets


def nesting(full, context):
    """Only wake epochs can be outside the fixed context. Keep each outcome nested."""
    for i, (a, b) in enumerate(zip(pair(full)["stages"], pair(context)["stages"], strict=True)):
        check(all(a[k] >= b[k] for k in KEYS) and (i == 0 or a == b), "Paired context changed")
    for model in ("combined", "eeg"):
        a, b = [scope["models"][model]["confusion"] for scope in (full, context)]
        check(a[1:] == b[1:] and all(x >= y for x, y in zip(a[0], b[0], strict=True)),
              "Context confusion matrix is not nested")


def check_sources(data):
    cassette, stages, telemetry, checkpoint, coverage = (
        data[name] for name in ("sleep-linear-evidence", "sleep-linear-stages-evidence",
                                "sleep-telemetry-evidence", "SLEEP-CHECKPOINT-RESULTS", "SLEEP-COVERAGE-RESULTS"))
    check(all(s["stages"] == STAGES for s in (cassette, telemetry, checkpoint, coverage))
          and all(s["doi"] == "10.13026/C2X676" and s["license"] == "ODC-By 1.0" for s in data.values())
          and cassette["plan"] == stages["sourcePlan"]
          and cassette["featuresSha256"] == telemetry["sourceFeatures"] == checkpoint["featuresSha256"]
          and telemetry["plan"] == coverage["transferProtocol"] == checkpoint["transferProtocol"]
          and telemetry["index"] == coverage["indexSha256"] == checkpoint["indexSha256"]
          and telemetry["people"] == coverage["people"] == checkpoint["evaluation"]["people"] == 22
          and telemetry["nights"] == coverage["nights"] == checkpoint["evaluation"]["nights"] == 44
          and checkpoint["training"] == dict(people=78, nights=153, epochs=408916), "Source mismatch")
    check(telemetry["audit"] == checkpoint["audit"] == coverage["audit"]
          == dict(epochs=45446, unknown=2672, movement=83, amplitude=2856)
          and telemetry["trailingSeconds"] == coverage["trailingSeconds"] == checkpoint["trailingSeconds"] == 430,
          "Exclusion ledger changed")

    c, t = cassette["scopes"], telemetry["scopes"]
    profiles = {}
    for key, nc, nt in zip(SCOPES, (408916, 194374), (39835, 39741)):
        profiles[key] = profile(c[key], 78, nc), profile(t[key], 22, nt)
        ref = checkpoint["scopes"][key]
        check(ref["epochs"] == nt and ref["confusion"] == t[key]["models"]["combined"]["confusion"]
              and ref["agreements"] == sum(row[i] for i, row in enumerate(ref["confusion"]))
              and ref["disagreements"] + ref["agreements"] == nt, "Checkpoint mismatch")
    nesting(c["full"], c["sleepContext"])
    nesting(t["full"], t["sleepContext"])
    for key in (*SCOPES, "outside"):
        review = stages["scopes"][key]
        check(len(review) == (5 if key == "full" else 1), "Cassette support changed")
        for i, ref in enumerate(review):
            row = pair(c[key])["stages"][i]
            check(ref["epochs"] == sum(row.values()) and ref["corrected"] == row["corrected"]
                  and ref["lost"] == row["lost"], "Cassette stage audit mismatch")
            close(ref["pooled"]["value"], Fraction(row["corrected"] - row["lost"], ref["epochs"]))
    for a, b, d in zip(*(pair(c[key])["stages"] for key in (*SCOPES, "outside")), strict=True):
        check(all(a[k] == b[k] + d[k] for k in KEYS), "Cassette scopes do not recombine")

    counts, nets = profiles["full"][1]
    missing = []
    for n, net, row in zip(counts, nets, coverage["stageResults"], strict=True):
        m = row["excluded"]
        check(type(m) is int and m >= 0 and row["retained"] == n and row["rated"] == n + m
              and row["agreement"]["gain"]["net"] == net, "Coverage stage mismatch")
        missing.append(m)
    check(sum(missing) == 2856 and coverage["retained"] == sum(counts)
          and coverage["rated"] == sum(counts) + sum(missing) == 42691, "Coverage totals changed")
    return profiles, missing


def shares(counts):
    return [Fraction(x, sum(counts)) for x in counts]


def rates(counts, nets):
    return [Fraction(x, n) for n, x in zip(counts, nets, strict=True)]


def weighted(weights, values):
    return sum(w * x for w, x in zip(weights, values, strict=True))


def decompose(pc, gc, pt, gt):
    """Use exact fractions for both paths and the independent per-stage formulas."""
    cc, tc, ct, tt = (weighted(p, g) for p, g in ((pc, gc), (pt, gc), (pc, gt), (pt, gt)))
    shares_first = dict(composition=tc - cc, withinStage=tt - tc)
    gains_first = dict(composition=tt - ct, withinStage=ct - cc)
    rows = [dict(stage=stage, cassetteShare=p, telemetryShare=q, cassetteGain=g, telemetryGain=h,
                 composition=(q - p) * (g + h) / 2, withinStage=(h - g) * (p + q) / 2)
            for stage, p, g, q, h in zip(STAGES, pc, gc, pt, gt, strict=True)]
    terms = {k: sum(row[k] for row in rows) for k in shares_first}
    for k in terms:
        check(terms[k] == (shares_first[k] + gains_first[k]) / 2, "Path average mismatch")
    check(all(sum(branch.values()) == tt - cc for branch in (shares_first, gains_first, terms)),
          "Unexplained difference")
    return dict(cassetteGain=cc, telemetryGain=tt, difference=tt - cc,
                cassetteAtTelemetryMix=tc, telemetryAtCassetteMix=ct,
                equalStages=dict(cassette=sum(gc) / 5, telemetry=sum(gt) / 5),
                sharesFirst=shares_first, gainsFirst=gains_first, symmetric=terms, stages=rows)


def compare(cassette, telemetry):
    result = decompose(shares(cassette[0]), rates(*cassette), shares(telemetry[0]), rates(*telemetry))
    for study, (n, net) in (("cassette", cassette), ("telemetry", telemetry)):
        check(result[study + "Gain"] == Fraction(sum(net), sum(n)), "Pooled gain mismatch")
        result[study] = dict(epochs=sum(n), netCorrect=sum(net))
    return result


def all_rated(cassette, telemetry, missing):
    """Two checks of each range. Different extremes can require conflicting assignments."""
    pc, gc = shares(cassette[0]), rates(*cassette)
    nt, net = telemetry
    rated = [n + m for n, m in zip(nt, missing, strict=True)]
    pt = shares(rated)
    endpoints = [(Fraction(k - m, n), Fraction(k + m, n))
                 for n, k, m in zip(rated, net, missing, strict=True)]
    corners = []
    for gt in product(*endpoints):
        row = decompose(pc, gc, pt, gt)
        corners.append(dict(telemetryGain=row["telemetryGain"], difference=row["difference"],
                            telemetryAtCassetteMix=row["telemetryAtCassetteMix"], **row["symmetric"]))

    # In each affine expression the intercept fixes Telemetry gains to zero.
    cc, tc = weighted(pc, gc), weighted(pt, gc)
    coefficients = {
        "telemetryGain": (0, pt),
        "difference": (-cc, pt),
        "telemetryAtCassetteMix": (0, pc),
        "composition": ((tc - cc) / 2, [(q - p) / 2 for p, q in zip(pc, pt)]),
        "withinStage": (-(cc + tc) / 2, [(p + q) / 2 for p, q in zip(pc, pt)]),
    }
    limits = {}
    for name, (constant, weights) in coefficients.items():
        terms = [(w * a, w * b) for w, (a, b) in zip(weights, endpoints, strict=True)]
        limits[name] = [f(row[name] for row in corners) for f in (min, max)]
        check(limits[name] == [constant + sum(f(term) for term in terms) for f in (min, max)],
              "Endpoint enumeration and coefficient bounds disagree")
    return dict(telemetryEpochs=sum(rated), excluded=sum(missing), assignments=len(corners), bounds=limits)


def report():
    hashes, data = references()
    profiles, missing = check_sources(data)
    scopes = {key: compare(*group) for key, group in profiles.items()}
    bounds = all_rated(*profiles["full"], missing)
    previous = data["SLEEP-COVERAGE-RESULTS"]["pooledAgreement"]["gain"]["allRatedBounds"]
    for a, b in zip(previous, bounds["bounds"]["telemetryGain"], strict=True):
        close(a, b)
    ref = data["sleep-telemetry-evidence"]
    return dict(schema="cerebro-sleep-transfer-mix-v1", planSha256=PLAN_SHA,
                operatorSha256=sha256(Path(__file__).read_bytes()).hexdigest(), inputs=hashes,
                attribution=ref["attribution"], doi=ref["doi"], license=ref["license"],
                unit="Fraction of epochs. Gain is combined EEG and EOG minus EEG. Difference is Telemetry minus Cassette.",
                limits="Descriptive arithmetic on published linear models. No individual uncertainty or causal inference. "
                       "All-rated bounds are hypothetical and their separate extremes need not coexist.",
                retained=scopes, allRatedSensitivity=bounds)


if __name__ == "__main__":
    if len(sys.argv) != 1:
        sys.exit("No inputs accepted. Run python -I -B scripts/sleep_transfer_mix.py")
    print(json.dumps(report(), indent=2, sort_keys=True, allow_nan=False, default=float))
