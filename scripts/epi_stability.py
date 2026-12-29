"""Offline follow-up on the one frozen ds000172 water phantom, writing aggregate JSON only."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import platform
import resource
import sys

for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ[key] = "1"

import nibabel as nib
import numpy as np
import scipy

import epi_water_source as source
import epi_water_phantom as prior
from fmri_motion_qc import require
import fmri_slice_timing as timing
import fmri_stability as stability

ROOT = Path(__file__).resolve().parents[1]
PLAN = "6b872dbcf75681b3ce3478b9ab5cfbbf7315a978"
PREVIOUS = "f049735a71247420f338fe5bb640c236fe10ef38"
ORIGINAL = "docs/EPI-WATER-PHANTOM-RESULTS.json"
RESULT = ROOT/"docs"/"EPI-STABILITY-RESULTS.json"
PINS = {
    "docs/EPI-STABILITY-PLAN.md": "ef849fbaf830ae7a35d3f5e25168aa131bd2e93cf45a387691efbab5f86a1f24",
    "docs/EPI-WATER-PHANTOM-PLAN.md": "88ae685db17300d02c66be347c51b1366c1452bc510826706d45d1c8be830881",
    ORIGINAL: "6dc9f9fb459b28da75d4f8bdc7e55540d47fdcc1e855288bdb36ff09f9e55193",
    "scripts/fmri_run.py": "9468ce335cc9e96da0b4240bbc391ee35b114e7038f8c7d85cf1211d5c0afc16",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee"
}


def _digest(path):
    return sha256((ROOT/path).read_bytes()).hexdigest()


def provenance():
    require(all(_digest(path) == expected for path, expected in PINS.items()), "Pinned study input changed")
    previous = json.loads((ROOT/ORIGINAL).read_bytes())
    methods = {"scripts/"+name: value for name, value in previous["codeSha256"].items()}
    require(all(_digest(path) == expected for path, expected in methods.items()), "Prior operator changed")
    own = ("scripts/epi_stability.py", "scripts/fmri_stability.py")
    return previous, dict(PINS, **methods, **{path: _digest(path) for path in own})


def _load(root, previous):
    root = source.storage(root)
    for key, expected in previous["files"].items():
        path = root/Path(key).name
        info = path.lstat()
        require(info.st_mode & 0o077 == 0 and info.st_uid == os.getuid()
                and source.PINS[key] == (expected["bytes"], expected["sha256"]),
                "Unverified or unsafe source")
    meta = source.metadata(root)
    image = prior.bounded(source.read(root, source.IMAGE))
    require(prior.shape_check(image, meta) == previous["geometry"], "Phantom geometry changed")
    require("SliceEncodingDirection" not in meta, "Missing direction decision changed")
    try:
        timing.timing(image, meta, prior.TARGET_SECONDS)
    except ValueError as exc:
        if str(exc) != "Explicit slice direction required":
            raise
    else:
        raise ValueError("Missing direction did not stop timing")
    require(len(meta["SliceTiming"]) == 24 and [k for k, n in enumerate(image.shape[:3]) if n == 24] == [2],
            "Ambiguous timing axis")
    resolved = dict(meta, SliceEncodingDirection="k")
    return image, resolved


def run(root):
    previous, methods = provenance()
    image, resolved = _load(root, previous)
    reference = np.asarray(image.dataobj[..., prior.REFERENCE], float)
    _, regions, description = prior.masks(reference)
    mask = regions > 0
    require(description == previous["mask"] and mask.sum() == previous["nativeQc"]["voxels"] == 13575,
            "Original mask did not reproduce")
    keep = np.arange(image.shape[-1]) >= prior.REFERENCE
    schedule = timing.timing(image, resolved, prior.TARGET_SECONDS)
    index, flow = prior.targets(keep, schedule)
    matched = previous["nativeOrders"]["k"]
    require(np.array_equal(index, np.arange(6, 148)) and flow == matched["attrition"],
            "Original target support changed")
    result = stability.analyze(image, mask, resolved, reference_seconds=prior.TARGET_SECONDS, keep=keep,
                               expected_dvars=matched["meanDvarsUnshiftedAndTimed"])
    require(result["attrition"] == flow and result["adjacentPairs"] == matched["pairedDifferences"]
            and result["checkedTargetVoxels"] == 13575*142, "Measurement coverage changed")
    require(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss < 350*1024, "Exceeded Linux peak RSS limit")
    return dict(schema="cerebro.epi-stability.v1", protocolCommit=PLAN, previousStudyCommit=PREVIOUS,
                sha256=methods, versions=dict(python=platform.python_version(), numpy=np.__version__,
                                               nibabel=nib.__version__, scipy=scipy.__version__),
                source={k: previous[k] for k in ("dataset", "release", "sourceCommit", "credit", "license",
                                                 "files", "gitAnnexMd5", "geometry")},
                support=dict(acquisitions=1, additionalAcquisitions=0, participants=0,
                             mask=description, nativeGrid=True, referenceIndex=4,
                             originalMissingDirectionRejected=True, inMemoryDirection="k",
                             targetSeconds=prior.TARGET_SECONDS, timingOrder=["native", "timed"],
                             model="independent unit-variance noise with quadratic projection",
                             pooledModelWeights="native voxel residual variance"),
                measurements=result)


def render(report):
    return json.dumps(report, indent=2, allow_nan=False, sort_keys=True)+"\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    text = render(run(args.cache))
    if args.verify:
        require(text.encode() == RESULT.read_bytes(), "Stability aggregate did not reproduce")
        print("Verified all temporal stability measurements and controls.")
    else:
        sys.stdout.write(text)
