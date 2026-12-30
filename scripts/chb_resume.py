"""Audit the published CHB-MIT coverage or prepare fixed private replay slices.

This is an offline planner only. It never downloads or scores a recording.
"""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
if __name__ == "__main__":
    sys.path.insert(0, str(ROOT / "scripts"))

import bounded_recordings as driver
import chb_extension_export as frozen
from chb_signal import require, workspace, fingerprint, save


RELEASES = {
    "CHB-ENRICHMENT-RESULTS": "a9000a2da695a3ec9bf7dc1fb7530d81620699b6958248a6adb3fcb6d1bbbfda",
    "CHB-SIGNAL-RESULTS": "f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976",
    "CHB-EXTENSION-COVERAGE": "7d0ffef9f4e5db3bd43d990cc8662321b34f311a4ab550aa02c415ae211e1863",
}
DRIVER = "b0794ef68b153adda65aa9a1c856fbdf3de4f62c1bae14d9f2f8e288fc061d7f"
EXPORT = "d7a701eb47202f4a707cd5357f05cf7b011885ff06a1479758fce30f68538c55"


def method():
    require(sha256(Path(driver.__file__).read_bytes()).hexdigest() == DRIVER
            and sha256(Path(frozen.__file__).read_bytes()).hexdigest() == EXPORT,
            "Planner dependencies changed")
    frozen.implementation()


def summary(frame, done, missing, width):
    """Coverage only. A satisfied count does not establish a valid endpoint."""
    require(type(width) is int and 1 <= width <= driver.LIMIT, "Invalid slice width")
    require(frame == frozen.analysis.FRAME, "Unexpected frame")
    for group in (frame, done, missing):
        require(set(group) == set(frame) and all(type(n) is int and n >= 0 for n in group.values())
                and group["positiveFiles"] + group["negativeFiles"] == group["files"]
                and group["events"] >= group["positiveFiles"]
                and bool(group["events"]) == bool(group["positiveFiles"])
                and 600 * group["files"] <= group["summarySeconds"] <= 14400 * group["files"]
                and int(bool(group["files"])) <= group["people"] <= min(frame["people"], group["files"]),
                "Invalid coverage")
    require(done["people"] == frame["people"] and all(done[k] + missing[k] == frame[k]
            for k in frame if k != "people"), "Coverage does not reconcile")
    positive, negative = missing["positiveFiles"], missing["negativeFiles"]
    return dict(frame=frame, verified=done, missing=missing, maxPositions=width,
                minimumSlices=sum((n + width - 1) // width for n in (positive, negative)),
                maxNewReceiptPayloadBytes=driver.RECEIPT_LIMIT * missing["files"],
                requiredRecordings=dict(eventSensitivity=positive, negativeAlarmBurden=negative,
                                        overallAlarmBurden=positive + negative))


def published(width):
    method()
    reports = {}
    for name, digest in RELEASES.items():
        raw = (ROOT / "docs" / (name + ".json")).read_bytes()
        require(sha256(raw).hexdigest() == digest, "Published coverage dependency changed")
        reports[name] = json.loads(raw)
    original, sampling, snapshot = (reports[name] for name in
                                    ("CHB-SIGNAL-RESULTS", "CHB-ENRICHMENT-RESULTS", "CHB-EXTENSION-COVERAGE"))
    evaluation = original["evaluation"]
    selected, eligible = (sampling["designs"][name] for name in ("observed", "eligible"))
    require(sampling["signalAggregateSha256"] == RELEASES["CHB-SIGNAL-RESULTS"]
            and original["manifestSha256"] == sampling["manifestSha256"]
            and original["methodSha256"] == driver.study.METHOD
            and selected["files"] == evaluation["exposure"]["files"] == 30
            and selected["files"] + original["development"]["exposure"]["files"] == 44
            and selected["positiveFiles"] + evaluation["background"]["files"] == selected["files"]
            and selected["events"] == evaluation["events"]
            and selected["seconds"] == evaluation["exposure"]["summarySeconds"], "Original selection mismatch")
    frame = snapshot["frame"]
    require(frame["people"] == sampling["people"] == evaluation["people"]
            and frame["summarySeconds"] == eligible["seconds"]
            and all(frame[k] == eligible[k] for k in ("files", "positiveFiles", "events"))
            and snapshot["complete"] is False and snapshot["missing"]["files"] > 0,
            "Eligible frame mismatch")
    return dict(schema="cerebro-chb-resume-public-v1", inputs=RELEASES, attribution=original["attribution"],
                doi=original["doi"], license=original["license"],
                scope="Published counts only. Private receipt availability and missing positions are unknown.",
                **summary(frame, snapshot["verified"], snapshot["missing"], width))


def slices(records, receipts, width):
    """Start at the first unresolved position. Never cross the stratum boundary."""
    require(type(width) is int and 1 <= width <= driver.LIMIT, "Invalid slice width")
    ordered = tuple(driver.study.order(records))
    digests = {r.digest for r in records}
    require(len(digests) == len(records) == len(ordered) and receipts <= digests
            and {r.digest for r in ordered} == digests, "Invalid inventory or unknown receipt")
    windows, covered = [], []
    pending = [i for i, r in enumerate(ordered) if r.digest not in receipts]
    i = 0
    while i < len(pending):
        start = pending[i]
        end = i + 1
        while (end < len(pending) and pending[end] < start + width
               and bool(ordered[pending[end]].events) == bool(ordered[start].events)):
            end += 1
        count = pending[end - 1] + 1 - start
        selected = driver.select(records, start, count)
        require(all(bool(r.events) == bool(ordered[start].events) for r in selected),
                "Mixed recording strata")
        covered.extend(r.digest for r in selected if r.digest not in receipts)
        windows.append(dict(begin=start, count=count, outstanding=end - i))
        i = end
    require(covered == [ordered[k].digest for k in pending], "Resume positions changed")
    return windows


def private(metadata, prior, folder, output, width):
    """Retain positions only in a new private file. Never infer them from totals."""
    method()
    roots = metadata, prior, folder, output.parent
    require(all(path.resolve(strict=True) == path for path in roots), "Canonical private paths required")
    driver.study.distinct(*roots)
    with workspace(metadata), workspace(folder), workspace(output.parent):
        paths = metadata, prior, folder
        snapshot = driver.study.snapshot(*paths)
        records, previous, _, info, rows = snapshot
        frozen.analysis.checked(records, rows, frozenset(previous))
        done = frozen.analysis.inventory([r for r in records if r.digest in rows])
        missing = frozen.analysis.inventory([r for r in records if r.digest not in rows])
        plan = summary(frozen.analysis.inventory(records), done, missing, width)
        plan["windows"] = slices(records, set(rows), width)
        require(sum(w["outstanding"] for w in plan["windows"]) == missing["files"],
                "Incorrect coverage in plan")
        require(snapshot == driver.study.snapshot(*paths), "Inputs changed during verification")
        method()
        plan.update(schema="cerebro-chb-resume-private-v1", driverSha256=DRIVER,
                    protocol=info["protocol"], receiptSetSha256=fingerprint(rows),
                    scope="Private fixed positions. Review unresolved failures before any acquisition.")
        save(output, plan)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--width", type=int, choices=range(1, driver.LIMIT + 1), default=driver.LIMIT)
    parser.add_argument("--private", nargs=4, type=Path, metavar=("TEXT", "PRIOR", "EXTENSION", "NEW_PLAN"))
    args = parser.parse_args()
    if args.private:
        try:
            private(*args.private, args.width)
        except Exception:
            # Third-party and filesystem exceptions can include identifiers and local paths.
            sys.exit("No verified plan. Check pinned software, input receipts, private paths and locks.")
        print("Verified private plan saved. No acquisition attempted.")
    else:
        print(json.dumps(published(args.width), indent=2, sort_keys=True, allow_nan=False))


if __name__ == "__main__":
    os.umask(0o077)
    main()
