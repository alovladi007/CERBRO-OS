"""Reconcile released EEG aggregates and bound disagreement without guessing trial pairings."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import eeg_cohort_score as score
import eeg_reference_replay as refs

JOIN = "7472a20712f127c23413b4702cb4a7b2b0472a7e13b4a125d35a009fed69b646"
SOURCE = "b6f480b7cdb068decef5c45bc14ff04d3f87753813eeb6f3d4ccc7040bcd933c"
SCORER = "c0599e30a134796125673a6c404a44df95c88cc9f7a8341bf643ca4f346db4f1"
RECEIPT = ROOT/"docs/EEG-COHORT-AUDIT.json"
# Use the app's existing numerical and schema checks, including joint errors,
# class counts and interval constraints. Pass bounded aggregate bytes via stdin.
INSPECT = """
import { readFileSync } from 'node:fs';
import { inspectCohorts } from './web/lib/encoder-cohort.mjs';
const [join,...scores] = JSON.parse(readFileSync(0,'utf8')).map(s => new Blob([s]));
process.stdout.write(JSON.stringify(await inspectCohorts(join,scores)));
"""


def require(ok, message="Aggregate evidence mismatch"):
    if not ok:
        raise ValueError(message)


def digest(raw):
    return sha256(raw).hexdigest()


def canonical(raw):
    require(0 < len(raw) < 32768)
    doc = json.loads(raw)
    require(type(doc) is dict and refs.canonical(doc) == raw, "Expected original scorer bytes")
    return doc


def inspect(join, reports):
    """Cross-read one exact join and zero to three named, complete single-cohort receipts."""
    require(set(reports) <= score.DESIGN.keys())
    development = canonical(join)
    signature = score.locked()
    require(signature["supervisor"] == SCORER)
    for cohort, raw in reports.items():
        item = canonical(raw)
        require(item["cohort"] == cohort and item["implementation"] == signature and
                item["developmentReportSha256"] == digest(join) and
                item["archiveSetSha256"] == development["archiveSetSha256"])
    data = [s.decode("ascii") for s in (join, *reports.values())]
    result = subprocess.run(["node", "--input-type=module", "-e", INSPECT],
                            cwd=ROOT, env={"PATH": os.environ["PATH"]}, timeout=30,
                            input=json.dumps(data).encode(), capture_output=True)
    require(result.returncode == 0 and 0 < len(result.stdout) <= 65536, "Workspace rejected aggregate")
    view = json.loads(result.stdout)
    require(view["schema"] == "cerebro-linked-eeg-inspection-v1" and
            view["development"]["sha256"] == digest(join) and
            view["missing"] == [k for k in score.DESIGN if k not in reports] and
            {k: v["sha256"] for k, v in view["studies"].items()} ==
            {k: digest(raw) for k, raw in reports.items()})
    return view


def discordance(support, hits):
    """Sharp min/max trials with any disagreement, conditioned only on binary class counts."""
    require(type(support) is int and support > 0 and 2 <= len(hits) <= 3 and
            all(type(h) is int and 0 <= h <= support for h in hits), "Invalid trial margins")
    # Nested correct sets attain the minimum. Consecutive cyclic placement of
    # each set evens out per-trial hit totals, attaining the upper bound.
    return [max(hits) - min(hits), min(support, sum(hits), len(hits)*support - sum(hits))]


def compare(studies, window):
    require(window in ("pre", "post") and len(studies) in (2, 3))
    first = studies[0]
    for study in studies:
        require(study["participants"] == first["participants"] and study["trials"] == first["trials"] and
                study["models"]["spatial"] == first["models"]["spatial"])
    matrices = [s["models"][window]["confusion"] for s in studies]
    require(all(len(m) == 2 and all(len(row) == 2 and all(type(x) is int and x >= 0 for x in row)
                                    for row in m) for m in matrices))
    sides = {}
    for i, side in enumerate(("left", "right")):
        n = sum(first["models"]["spatial"]["confusion"][i])
        require(all(sum(m[i]) == n for m in matrices), "Different reference classes")
        hits = [m[i][i] for m in matrices]
        sides[side] = dict(trials=n, correct=hits, disagreements=discordance(n, hits))
    require(sum(row["trials"] for row in sides.values()) == first["trials"])
    limits = [sum(row["disagreements"][j] for row in sides.values()) for j in range(2)]
    return dict(**sides, disagreements=limits)


def published():
    join = (ROOT/"docs/EEG-DEVELOPMENT-JOIN.json").read_bytes()
    source = (ROOT/"docs/EEG-SOURCE-REPLAY.json").read_bytes()
    require(digest(join) == JOIN and digest(source) == SOURCE, "Published rebuild changed")
    linked = inspect(join, {"source": source})
    rebuilt = linked["studies"]["source"]
    historical = refs.module("encoder-results")
    main = refs.module("encoder-evaluation")
    require(historical["trainingSha256"] == main["innerReplay"]["trainingSha256"] ==
            canonical(join)["binding"]["developmentSha256"] and
            historical["protocol"] == main["protocol"] == canonical(join)["protocol"])
    # Fail on any difference in the overlapping reduced fields, including the
    # reported start extrema/means. The earlier workbench omitted individual starts.
    require(rebuilt["study"] == historical["studies"]["source"] and
            rebuilt["joint"] == historical["joint"]["source"], "Reduced source reports differ")
    cohorts = {}
    for key, (participants, trials) in score.DESIGN.items():
        studies = [historical["studies"][key], main["studies"][key]]
        require((studies[0]["participants"], studies[0]["trials"]) == (participants, trials))
        cohorts[key] = dict(participants=participants, trials=trials,
                            **{window: compare(studies, window) for window in ("pre", "post")})
    same = [historical["studies"]["source"], rebuilt["study"]]
    all_source = [same[0], main["studies"]["source"], same[1]]
    return dict(schema="cerebro-eeg-cross-run-audit-v1", protocol=historical["protocol"],
                workbenchModuleSha256=refs.MODULES["encoder-results"][1],
                mainModuleSha256=refs.MODULES["encoder-evaluation"][1],
                joinSha256=JOIN, sourceSha256=SOURCE,
                rebuildMissing=linked["missing"], reducedSourceFieldsAgree=True,
                historical=dict(order=["2026-12-23", "2026-12-24"], cohorts=cohorts),
                sourceRepeat=dict(order=["2026-12-23", "2026-12-29"],
                                  **{w: compare(same, w) for w in ("pre", "post")}),
                sourceThreeRuns=dict(order=["2026-12-23", "2026-12-24", "2026-12-29"],
                                     **{w: compare(all_source, w) for w in ("pre", "post")}),
                limits="Conditional bounds from binary cue counts alone, assuming the same labeled trials. "
                       "They do not identify individual changes, authenticate models or repeat scoring.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--check", action="store_true", help="compare the complete recorded audit")
    args = parser.parse_args()
    output = refs.canonical(published())
    if args.check:
        require(output == RECEIPT.read_bytes(), "Cross-run audit changed")
        print("Released aggregates agree with the audit. No private predictions were read.")
    else:
        sys.stdout.buffer.write(output)
