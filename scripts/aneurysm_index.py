"""Replay the published mask-index protocol offline. Emit only release-level aggregates."""
import argparse
from collections import Counter
import csv
from hashlib import sha256
import json
import os
from pathlib import Path
import platform
import subprocess

if __name__ == "__main__":
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import nibabel as nib
import numpy as np

import aneurysm_masks as masks
import aneurysm_metrics as metrics
import aneurysm_source as source

PLAN = "1dd718828b5736c2336b2a65c39e4cd91d5b5aee"
PLAN_SHA = "8e9cfef405e0950e003a0a378fc2f0e0f76744068c893b8bb837ea625a162895"
ROOT = source.REPO
EXCLUDED = (OSError, KeyError, ValueError)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def provenance():
    source.ensure(digest(ROOT/"docs/ANEURYSM-INDEX-PLAN.md") == PLAN_SHA, "Wrong frozen plan")
    code = [Path(module.__file__) for module in (source, metrics, masks)]
    code.extend([Path(__file__), masks.GRID_JS, masks.MASK_JS])
    return {
        "schema": "cerebro-aneurysm-index-v1", "plan": PLAN, "planSha256": PLAN_SHA,
        "dataset": "ds003949", "release": "1.0.1", "doi": "10.18112/openneuro.ds003949.v1.0.1",
        "credit": "Di Noto et al., Lausanne University Hospital, 10.1007/s12021-022-09597-0",
        "license": "CC0", "revision": source.RELEASE, "assignmentRevision": source.AUTHORS,
        "manifestSha256": source.PINS,
        "codeSha256": {p.name: digest(p) for p in code},
        "versions": {"python": platform.python_version(), "numpy": np.__version__, "nibabel": nib.__version__,
                     "node": subprocess.check_output(["node", "--version"], text=True).strip()}
    }


def verified_branch(root, keys, spec, records):
    """Reject partial cohorts before opening any outcome for analysis."""
    entries = []
    try:
        for key in keys:
            raw = source.read(root, key, spec)
            entries.append([key, sha256(raw).hexdigest()])
    except EXCLUDED:
        return False
    records.extend(entries)
    return True


def registration(root, spec, quality, repeats):
    try:
        rows = [[[metrics.metric_row(source.read(root, quality[p, t][stage][0], spec))
                  for stage in source.STAGES] for t in pair] for p, pair in repeats.items()]
    except EXCLUDED+(csv.Error,):
        return {"status": "blocked"}
    return {"status": "measured", **metrics.repeat_registration(rows)}


def visit_result(rows, checker, failed, encodings):
    """Check every mask individually but retain results only for complete, aligned visits."""
    individual, grid, union, compatible = [], None, None, True
    for payload in rows:
        mask, reason = masks.inspect_mask(payload)
        if reason:
            failed[reason] += 1
            continue
        encodings[str(mask.label)] += 1
        individual.append(checker.evaluate(mask))
        if grid is None:
            grid, union = mask, mask.foreground
        elif masks.same_grid(grid, mask):
            union = np.union1d(union, mask.foreground)
        else:
            compatible = False
    return individual, len(union)*grid.voxel_ml if grid and compatible else None, compatible


def index_audit(root, spec, visits, repeats, methods):
    scores, volumes = {}, {}
    exclusions, encodings = Counter(), Counter()
    mismatched = 0
    with masks.CrossCheck() as checker:
        for visit, names in sorted(visits.items()):
            rows = (source.read(root, key, spec) for key in names)
            individual, volume, compatible = visit_result(rows, checker, exclusions, encodings)
            if not compatible:
                mismatched += 1
            if compatible and len(individual) == len(names):
                scores[visit], volumes[visit] = individual, volume
        verification = checker.report()
    total = sum(len(v) for v in visits.values())
    valid = sum(encodings.values())
    source.ensure(valid+sum(exclusions.values()) == total and
                  valid == verification["checkedCrops"]+verification["unsupportedCrops"],
                  "Unaccounted masks or checks")
    summary = metrics.summaries(visits, scores, methods)
    used = sum(summary[key]["identifiers"] for key in ("primary", "replication"))
    return {
        "status": "measured" if used >= 10 else "withheld",
        "eligibleMasks": valid, "failedMaskReasons": dict(sorted(exclusions.items())),
        "foregroundEncodings": dict(sorted(encodings.items())),
        "visitsPassing": len(scores), "visitsWithMismatchedGrids": mismatched,
        "identifiersPassing": used, "checks": verification,
        "plannedBootstrapDrawsPerGroup": 10000,
        "completedBootstrapGroups": sum(row["status"] == "measured" for row in summary.values()),
        "groups": summary,
        "repeatVolume": metrics.repeat_burden(repeats, volumes)
    }


def run(root):
    report = provenance()
    root = source.storage(root)
    source.release_info(root)
    spec, visits, quality, repeats = source.inventory(root)
    fixed = metrics.split(visits)
    records = []
    source.ensure(verified_branch(root, source.INFO, spec, records), "Unverified release information")
    assignment_ok = verified_branch(root, source.GROUPS, spec, records)
    raw = [source.read(root, k, spec) for k in source.GROUPS] if assignment_ok else []
    groups = metrics.methods(raw, quality)
    report["assignment"] = ("unavailable" if not assignment_ok else
                            "unverified" if "unknown" in groups.values() else "verified")
    mask_keys = [k for k in spec if source.MASK_NAME.fullmatch(k)]
    qc_keys = [k for k in spec if source.QC_NAME.fullmatch(k)]
    report["inventory"] = {"identifiers": len(groups), "sessions": len(quality),
                           "maskIdentifiers": sum(map(len, fixed.values())), "maskSessions": len(visits),
                           "masks": len(mask_keys), "maskBytes": sum(spec[key][0] for key in mask_keys),
                           "repeatIdentifiers": len(repeats), "selectedMetricFiles": len(qc_keys)}
    report["repeatRegistration"] = {"status": "blocked"}
    report["maskAudit"] = {"status": "blocked"}
    if verified_branch(root, qc_keys, spec, records):
        report["repeatRegistration"] = registration(root, spec, quality, repeats)
    if verified_branch(root, mask_keys, spec, records):
        report["maskAudit"] = index_audit(root, spec, visits, repeats, groups)
    report["verifiedInputs"] = len(records)
    report["inputsSha256"] = sha256(source.canonical(records)).hexdigest()
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    try:
        record = run(parser.parse_args().root)
    except (OSError, KeyError, ValueError, subprocess.SubprocessError) as exc:
        raise SystemExit(f"Release or numerical verification failed ({type(exc).__name__}).") from None
    print(json.dumps(record, indent=2, allow_nan=False))
