"""Replay installed comparison arithmetic and reconstruct all operands offline."""
from collections import Counter
from fractions import Fraction
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DUMP = """
import {COMPARISONS,publicComparison} from './web/lib/public-comparison.mjs';
for (const [study,group] of Object.entries(COMPARISONS))
  for (const variant of Object.keys(group.variants))
    console.log(JSON.stringify(await publicComparison({study,variant})));
"""
CATALOG = "650f89c5f461cf5bf6bac162c3227ee0577c1cf93c042e48ec8f5573ab9a0b73"
PINS = {
    "routing-native": "9aeef0c65ed75db7826e42a153c82e53c9a83abb381c494b6ea91e8510b4e0b9",
    "neonatal-agreement": "3a7c7ba1183041c551277e68d3c313c7fdac0b8cfc0a5a4c0c7703debf4c81d1",
    "sleep-transitions": "6a6e98ddda2b00dc770302742f02d9dd80ad27882e5aec27c668b2ff466ff474",
    "EPI-MOTION-RECOVERY": "6d3eafa635da7e8ccd5f6d0e3c481cd8b2b00ac49bc843f75ec1b4de2d9f66c1",
    "CHB-SIGNAL": "f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976",
    "CHB-ENRICHMENT": "a9000a2da695a3ec9bf7dc1fb7530d81620699b6958248a6adb3fcb6d1bbbfda",
    "SLEEP-COVERAGE": "c813d6a20f555d551a1741d991ee8778982d26535dee986d3c8cd0aff3a203c4",
    "SLEEP-TRANSFER-MIX": "ce73fd9fe5cecc3b6936164c0c747cab242eeb15fb5edf8118fac5af03d2b162",
    "sleep-stage-mix": "0ba124c4695aa50da8f03ed5b7bf979051b1fbd19a63a0af2ddfe37499c592bb",
    "sleep-review-budget": "5b98d505f02b5f794c25c5a00bce94d66907e33ac7f566a8d77f7a20a3f28e40",
    "masked-residual": "02a8ef2b2e7f2201fdec7ec69d6d9e8d480d9fe0f6e1b22471808a65c8a996a8",
    "connectome-contrasts": "c16a8932ca6a410f4a27f7269bb5ef4b067e6132ed8546c832c8d66f11c0e628",
    "imagery-calibration": "2cf556fe76629b90f372d41298fd519cedd9e1e07967f83ddf48200e571d6e0c",
    "EPI-WATER-PHANTOM": "6dc9f9fb459b28da75d4f8bdc7e55540d47fdcc1e855288bdb36ff09f9e55193",
    "ANEURYSM-EXTENSIONS": "4a2ca35a7b68e1147aad6fbfe96fa340d0dd90d42ec033609e701367d6e62eed",
    "ivygap-agreement": "c24702c87b345935cd4576af38c3d38402d2d1b8aa44ab2e38ca85b93fb86dc6",
    "DALLAS-FORECAST": "e82970d0bd0c74d61c24e15516099133ed556fa44609c159e953d913a1e4aff5",
    "cork-continuity": "ddab8130afe89cbfeb93e888630399814c8b9c4133fe44aeb9f4aa2177ff07a1",
    "STATE-DONORS": "5dfa6ec210b46e1594a81be1f0af9c13a657f70c39d73a633240ccfb2592d8b2",
    "NEONATAL-INTERVAL": "24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7",
    "SLEEP-REPEATABILITY": "06b0726d2f517c3b5f0dd581629faaf84ea26948ca9b681644ca2d4e4d3bbf6c",
    "CONNECTOME-CALIBRATION": "525f7fe6fcdba2f7e5a7f6f127a32ba98a037e89d05c14777029fb8eb18af7ff",
    "DALLAS-TIMING": "ba597b18edb8e54d29062b736e9eb23ba78204aa25e6517297fa72eb48a087fd",
    "NEONATAL-REVIEW": "a66260e452cec80b5cbc95714b4102bd6f7f2c91a3a28d7c9761f24e1baf9cfe",
    "CORK-HOUR-CHOICE": "f4c7749abc5e792bea32353ba4ee92090540354b29caa9bacdb20d9b1a1d562a",
}


def require(condition):
    if not condition:
        raise ValueError("Published comparison mismatch")


def report(key):
    module = key.islower()
    path = ROOT / (f"web/lib/{key}-evidence.mjs" if module else f"docs/{key}-RESULTS.json")
    raw = path.read_bytes()
    require(not path.is_symlink() and sha256(raw).hexdigest() == PINS[key])
    if module:
        raw = raw[raw.index(b"{"):raw.rindex(b"}")+1]
    return json.loads(raw, parse_float=Fraction)


def pair(a, b, scale=1):
    return [(a, None, scale), (b, None, scale)]


def sleep_rows():
    mix = report("sleep-stage-mix")
    for key in ("stage", "stageQuarter"):
        errors = mix[key]["estimates"]
        yield ("matching", key), pair(errors["standardizedStableError"]["value"],
                                      errors["supportedChangeError"]["value"], 100)
    budget = report("sleep-review-budget")["means"]
    for a, b in (("uniform", "margin"), ("uniform", "disagreement"), ("margin", "disagreement")):
        yield ("budget", b + a.title()), pair(budget[a]["coverage"], budget[b]["coverage"], 100)
    recurrence = report("SLEEP-COVERAGE")["recurrence"]
    yield ("sleepCoverage", "recurrence"), pair(recurrence["mismatchedMinimum"]["value"],
                                               recurrence["matchedMinimum"]["value"], 100)
    nights = report("SLEEP-REPEATABILITY")
    for name, low, high in (("observed", "", ""), ("lower", "Upper", "Lower"), ("upper", "Lower", "Upper")):
        measures = nights["standardized" if low else "observed"]
        yield ("sleepRepeat", name), pair(measures["matched"+low]["estimate"],
                                          measures["mismatched"+high]["estimate"])


def model_rows():
    residual = report("masked-residual")["results"]
    for name in ("post", "pre", "original", "control"):
        mse = residual["pre" if name == "pre" else "post"]["original" if name == "original" else "bipolar"]["mse"]
        keys = ("rotatedRidge", "rotatedCombined") if name == "control" else ("ridge", "combined")
        yield ("reconstruction", name), pair(*(mse[k] for k in keys))
    accuracy = report("imagery-calibration")["models"]["post"]
    for name, a, b in (("one", "personal", "blend"), ("donor", "donor", "blend"), ("two", "personalTwo", "blendTwo")):
        yield ("calibration", name), pair(accuracy[a]["value"], accuracy[b]["value"], 100)
    centers = report("connectome-contrasts")["results"]
    for name in ("desikan", "destrieux", "mismatch"):
        pooled = centers["desikan" if name == "mismatch" else name]["adjusted"]["pooled"]
        yield ("centers", name), pair(pooled["mismatchMse" if name == "mismatch" else "zeroMse"], pooled["mse"])
    calibration = report("CONNECTOME-CALIBRATION")
    for group in ("equalCenter", "equalPerson"):
        terms = calibration[group]["terms"]
        for label, key in (("mean", "trainingMean"), ("original", "original"), ("mismatch", "calibratedMismatch")):
            name = label if group == "equalCenter" else "people"+label.title()
            yield ("centerCalibration", name), pair(terms[key], terms["calibrated"])
    donors = report("STATE-DONORS")
    for row in [donors["primary"], *donors["sensitivity"]]:
        name = "reverse" if row["order"] == "reverse" else row.get("omitted") or "primary"
        mse = row["mse"]
        yield ("donorPanels", name), pair(*(100*(1-mse[k]/mse["history"])
                                           for k in ("externalCombined", "localCombined")))


def imaging_rows():
    phantom = report("EPI-WATER-PHANTOM")
    for key, orders in (("native", phantom["nativeOrders"]), ("aligned", phantom["realignment"]["orders"])):
        yield ("phantom", key), pair(*(orders[k]["meanDvarsUnshiftedAndTimed"][1] for k in ("k", "k-")))
    masks = report("ANEURYSM-EXTENSIONS")["groups"]
    for name in ("primary", "replication"):
        means = masks[name]["means"]
        yield ("aneurysm", name), pair(means["dice"], means["ceiling"])
    regions = report("ivygap-agreement")["regions"]
    require(regions["WT"]["status"] == "withheld")
    for name in ("ET", "NET", "ED", "TC"):
        region = regions[name]
        require(region["status"] == "reported" and region["counts"]["failed"] == 0)
        yield ("ivygap", name), pair(*(region["means"][k]["value"] for k in ("mismatch", "loss")))
    outcomes = report("DALLAS-FORECAST")["outcomes"]
    timing = report("DALLAS-TIMING")["outcomes"]
    for prefix in ("C", "H"):
        rules = outcomes[prefix]["rules"]
        for name, target in (("addition", "bothMeasures"), ("joint", "bothMeasures"), ("single", "sameMeasure"),
                             ("group", "groupSlope"), ("personal", "personalSlope")):
            baseline = "sameMeasure" if name == "addition" else "persistence"
            yield ("dallas", prefix+name), pair(rules[baseline]["mae"], rules[target]["mae"])
        loss = timing[prefix]["lossMinusPersistence"]
        for name, a, b in (("match", "mismatched", "own"), ("distribution", "issued", "mismatched"),
                           ("total", "issued", "own")):
            yield ("visitTiming", prefix+name), pair(loss[a], loss[b])


def reader_rows():
    continuity = report("cork-continuity")
    primary = continuity["primary"]["measures"]
    for name in ("observed", "shuffled", "observedMinusShuffled", "level", "paired", "first", "complete", "hz200", "hz256"):
        m = primary[name] if name in primary else continuity["sensitivity"][name]["measures"]["observed"]
        yield ("cork", name), pair(m["grade1"]["value"], m["grades23"]["value"])
    choices = report("CORK-HOUR-CHOICE")
    actual = choices["observed"]
    yield ("corkChoices", "uniform"), pair(choices["shuffled"]["uniform"]["value"], actual["uniform"]["value"])
    for key, bound in (("minimum", "lower"), ("maximum", "upper")):
        yield ("corkChoices", key), pair(actual["uniform"]["value"], actual[bound]["value"])
    intervals = report("NEONATAL-INTERVAL")
    rules = intervals["rules"]
    third = rules["third"]["recordingMean"]["value"]
    yield ("intervalReview", "reversal"), pair(intervals["control"]["recordingMean"]["value"], third, 100)
    for key in ("any", "half"):
        yield ("intervalReview", key), pair(third, rules[key]["recordingMean"]["value"], 100)
    for budget in report("NEONATAL-REVIEW")["budgets"]:
        recorded = budget["recording"]
        for key in ("matched", "uniform", "reverse"):
            yield ("readerBudget", key+str(budget["percent"])), pair(recorded[key]["mean"],
                                                                    recorded["proximity"]["mean"], 100)


def reconstruct():
    """Return original numerators, denominators and unit scales without using app selectors."""
    rows = {}
    native = report("routing-native")
    for run, task in (("08", "imagery"), ("03", "movement")):
        for condition, suffix in (("fault", ""), ("noisy", "Noisy")):
            pairs = native["results"][run][condition]["paired"]["swap"]
            n = sum(pairs[k] for k in ("absoluteOnly", "relativeOnly", "both", "neither"))
            require(n == native["people"])
            rows["routing", task+suffix] = [(pairs[k]+pairs["both"], n, 100)
                                             for k in ("absoluteOnly", "relativeOnly")]

    transitions = report("sleep-transitions")
    for name, group in transitions["groups"].items():
        counts = group["paired"]
        n = sum(counts.values())
        require(n == group["epochs"])
        rows["staging", name] = [(counts["bothCorrect"] + counts[k], n, 100) for k in ("lost", "corrected")]

    selection = report("CHB-ENRICHMENT")["designs"]
    rows["selection", "rate"] = [(selection[k]["events"], selection[k]["seconds"], 3600)
                                  for k in ("eligible", "observed")]
    alarms = report("CHB-SIGNAL")["evaluation"]
    background = alarms["background"]
    require(selection["observed"]["seconds"] == alarms["exposure"]["seconds"])
    rows["alarms", "burden"] = [(alarms["falseAlarms"], selection["observed"]["seconds"], 3600),
                                  (background["falseAlarms"], background["seconds"], 3600)]

    ratings = report("neonatal-agreement")
    (a, b), (c, d) = ratings["all"]["cells"]
    for kind, hits in (("agreement", a+d), ("positiveAgreement", 2*d), ("negativeAgreement", 2*a)):
        rows["neonatal", kind] = [(ratings["means"][kind]["value"], None, 100), (hits, hits+b+c, 100)]

    cases = report("EPI-MOTION-RECOVERY")["cases"]
    for kind in ("rotation", "translation"):
        for level in ("high", "low"):
            group = [r for r in cases if r["kind"] == kind and r["level"] == level]
            require(len(group) == 6 and {(r["axis"], r["command"] > 0) for r in group}
                    == {(axis, sign) for axis in "XYZ" for sign in (True, False)})
            rows["motionResidual", kind + level.title()] = [
                (sum(r["fit"]["rmsMm"] for r in group), 6, 1),
                (sum(r["baselineRmsMm"] for r in group), 6, 1)]

    coverage = report("SLEEP-COVERAGE")
    excluded = coverage["rated"] - coverage["retained"]
    masks = coverage["patterns"]["rated"]["masks"]
    require(sum(masks[1:]) == excluded)
    rows["sleepCoverage", "all"] = [(sum(masks[1:4]), excluded, 100), (masks[4], excluded, 100)]
    require(coverage["stages"] == ["W", "1", "2", "3+4", "R"])
    for name, stage in zip(("wake", "stage1", "stage2", "deep", "rem"), coverage["stageResults"], strict=True):
        rows["sleepCoverage", name] = [(excluded-stage["excluded"], coverage["rated"]-stage["rated"], 100),
                                        (stage["excluded"], stage["rated"], 100)]

    for window, summary in report("SLEEP-TRANSFER-MIX")["retained"].items():
        studies = ("cassette", "telemetry")
        rows["sleepTransfer", window+"-observed"] = [
            (summary[k]["netCorrect"], summary[k]["epochs"], 100) for k in studies]
        for scheme in (*studies, "equal"):
            weights = [Fraction(1, 5) if scheme == "equal" else s[scheme+"Share"] for s in summary["stages"]]
            near(sum(weights), 1)
            rows["sleepTransfer", window+"-"+scheme] = [
                (sum(w*s[k+"Gain"] for w, s in zip(weights, summary["stages"], strict=True)), None, 100)
                for k in studies]
    for group in (sleep_rows, model_rows, imaging_rows, reader_rows):
        for key, values in group():
            require(key not in rows)
            rows[key] = values
    return rows


def near(a, b):
    require(type(a) in (int, Fraction) and type(b) in (int, Fraction) and abs(a-b) <= Fraction(1, 10**12))


def operand(row, original):
    n, d, scale = row["numerator"], row["denominator"], row["scale"]
    require(type(n) in (int, Fraction) and type(scale) is int and scale in (1, 100, 3600))
    require(d is None or (type(d) is int and d > 0 and original is not None))
    if original is not None:
        require((d, scale) == original[1:])
        near(n, original[0])
        n = original[0]
    value = Fraction(n * scale, d if d is not None else 1)
    near(value, row["value"])
    return value


def check(record, original):
    r = record["result"]
    first, second = (operand(r[key], original[i] if original else None)
                     for i, key in enumerate(("first", "second")))
    study = record["input"]["study"]
    if study == "selection":
        require(first > 0 and r["unit"] == "×" and r["formula"] == "Second ÷ first")
        effect = second/first
        kind = "ratio"
    elif study in ("centers", "centerCalibration", "reconstruction"):
        require(first > 0 and r["formula"] == "100 × (1 − second ÷ first)" and r["unit"] == "%")
        effect = (first-second)*100/first
        kind = "reduction"
    else:
        require(r["formula"] == "Second minus first")
        effect = second-first
        kind = "difference"
    near(effect, r["effect"])
    return kind


def audit(raw):
    require(sha256(raw).hexdigest() == CATALOG)
    original = reconstruct()
    seen = set()
    operations = Counter()
    denominators = 0
    for line in raw.splitlines():
        record = json.loads(line, parse_float=Fraction)
        key = record["input"]["study"], record["input"]["variant"]
        require(record["methodVersion"] == "public-counts-1" and key not in seen and key in original)
        seen.add(key)
        operations[check(record, original[key])] += 1
        denominators += sum(record["result"][side]["denominator"] is not None for side in ("first", "second"))
    groups = len({s for s, _ in seen})
    require(original.keys() == seen and (len(seen), groups, len(original), denominators) == (108, 25, 108, 45))
    return dict(schema="cerebro-public-arithmetic-v1", catalogSha256=CATALOG, groups=groups,
                comparisons=len(seen), operations=dict(operations), reconstructedComparisons=len(original),
                denominatorRows=denominators, sourceFiles=len(PINS),
                scope="Released aggregate arithmetic only. No individual observations or refits.")


def installed():
    result = subprocess.run(["node", "--input-type=module", "-e", DUMP], cwd=ROOT,
                            env={"PATH": os.environ["PATH"]}, stdin=subprocess.DEVNULL,
                            capture_output=True, timeout=180)
    require(result.returncode == 0)
    return result.stdout


if __name__ == "__main__":
    try:
        print(json.dumps(audit(installed()), sort_keys=True, indent=2))
    except Exception:
        sys.exit("Comparison audit failed. Check Node, installed evidence and release fingerprints.")
