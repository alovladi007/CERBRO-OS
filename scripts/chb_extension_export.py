"""Replay receipts offline. Incomplete aggregates are private working documents."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path

import chb_extension as extension
import chb_extension_report as analysis
from chb_signal import fingerprint, workspace, require

PINNED = {
    "scripts/chb_extension.py": "dc095c84ec306d12acf29f68e239a8694edb1ebd1afe0581d884b04cdfa2dfca",
    "scripts/chb_extension_report.py": "c2c7bd48df2a9afe9f27f39d37ab00df3e4e8ad31f70445f67b20fbed8e50d21",
}


def implementation():
    for name, expected in PINNED.items():
        require(sha256((extension.S.ROOT/name).read_bytes()).hexdigest() == expected,
                "Frozen acquisition or analysis code changed")
    return dict(PINNED, **{"scripts/chb_extension_export.py": sha256(Path(__file__).read_bytes()).hexdigest()})


def aggregate(metadata, prior, root):
    """Acquire both directory locks via snapshot and workspace. No network requests."""
    code = implementation()
    with workspace(root) as folder:
        records, previous, lock, info, rows = extension.snapshot(metadata, prior, folder)
        results = analysis.report(records, rows, frozenset(previous))
        require(results["counts"]["prior"]["matched"] == 4 and
                results["counts"]["prior"]["falseAlarms"] == 29, "Original test totals changed")
        # Canonical digest by source key, independent of filesystem order and scheduling.
        commitment = fingerprint(rows)
        require(implementation() == code and info == extension.provenance() and
                records == extension.frame(metadata.resolve()) and
                fingerprint(extension.reread(folder, records, previous, lock, fingerprint(info))) == commitment,
                "Inputs changed during analysis")
    return dict(schema="cerebro-chb-extension-v1", complete=results["missing"]["files"] == 0,
                source=dict(title="CHB-MIT Scalp EEG Database", author="Guttag J (2010)", version="1.0.0",
                            repository="PhysioNet", doi="https://doi.org/10.13026/C2K01R", license="ODC-By 1.0"),
                protocol=info["protocol"], method=info["method"], inputs=info["inputs"], implementation=code,
                threshold=lock["threshold"], thresholdCommitment=fingerprint(lock),
                receiptSetSha256=commitment, results=results,
                limitations=["The 30 original evaluation recordings are included once.",
                             "The 15 people were previously evaluated. This is a retrospective extension.",
                             "Summary clocks define eligibility. Observed EDF time defines alarm exposure.",
                             "Unverified files cannot be counted as successful or event-free observations.",
                             "Research use only. No clinical alarm or diagnostic use."])


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    for label in ("metadata", "prior", "folder"):
        p.add_argument(label, type=Path)
    p.add_argument("--private-interim", action="store_true",
                   help="Print an incomplete private working aggregate. Do not publish incremental reports.")
    args = p.parse_args()
    report = aggregate(args.metadata, args.prior, args.folder)
    if report["complete"] or args.private_interim:
        output = report
    else:
        results = report["results"]
        output = dict(complete=False, frame=results["frame"], verified=results["verified"],
                      missing=results["missing"], status="Unverified records remain. Retain private evidence.")
    print(json.dumps(output, indent=2, sort_keys=True, allow_nan=False))
    return 0 if report["complete"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
