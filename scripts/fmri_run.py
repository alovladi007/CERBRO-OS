"""Run one reviewed, hash-pinned MRI/fMRI protocol locally. Keep all outputs private."""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import sys
import tempfile

import nibabel as nib
import numpy as np
import scipy

from fmri_motion_qc import require
from fmri_realign import METHOD, analyze


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _unique(pairs):
    require(len(dict(pairs)) == len(pairs), "Repeated manifest key")
    return dict(pairs)


def _encode(value):
    if isinstance(value, (np.ndarray, np.generic)):
        return value.tolist()
    raise TypeError("Non-serializable result")


def _staged(root, name, suffixes):
    require(type(name) is str and name == Path(name).name and name.endswith(suffixes),
            "Expected a file name in the private directory")
    path = root/name
    require(not path.is_symlink() and path.is_file() and path.stat().st_nlink == 1,
            "Require one regular staged input")
    return path


def run(manifest, sha256, output_name):
    """Verify provenance before reading image content, then recheck before exclusive publication."""
    root = manifest.parent.resolve(strict=True)
    require((root.stat().st_mode & 0o077) == 0 and root.stat().st_uid == os.getuid() and
            not any((p/".git").exists() for p in (root, *root.parents)), "Private directory required")
    manifest = _staged(root, manifest.name, (".json",))
    require(output_name == Path(output_name).name and output_name.endswith(".json"),
            "Expected a JSON output name")
    target = root/output_name
    require(not target.exists() and not target.is_symlink(), "Output already exists")
    require(manifest.stat().st_size <= 2**20, "Manifest too large")
    raw = manifest.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == sha256, "Protocol digest mismatch")
    spec = json.loads(raw, object_pairs_hook=_unique)
    require(set(spec) == {"schema", "inputs", "analysis", "review"} and spec["schema"] == METHOD,
            "Unsupported protocol")
    review = spec["review"]
    issue, expires = (dt.date.fromisoformat(review[k]) for k in ("reviewedOn", "expiresOn"))
    require(issue <= dt.date.today() <= expires and review["processingCleared"] is True and
            review["landmarksIndependent"] is True and review["purpose"] == "local-research" and
            re.fullmatch(r"[A-Za-z0-9._-]{2,80}", review["reviewer"]) and
            re.fullmatch(r"[0-9a-f]{64}", review["sourceReviewSha256"]), "Review invalid")
    inputs = spec["inputs"]
    require(set(inputs) == {"t1", "bold", "atlas"}, "Missing or extra image")
    paths = {key: _staged(root, item["name"], (".nii", ".nii.gz")) for key, item in inputs.items()}
    pins = {key: item["sha256"] for key, item in inputs.items()}
    require(len(set(pins.values())) == 3, "Duplicate input")

    def verify():
        require(digest(manifest) == sha256, "Protocol changed")
        for key, path in paths.items():
            require(0 < path.stat().st_size <= 10 * 2**30 and digest(path) == pins[key],
                    "Image size or digest mismatch")

    names = ("fmri_motion_qc.py", "fmri_realign.py", "fmri_run.py")
    code = {name: digest(Path(__file__).with_name(name)) for name in names}
    verify()
    images = {key: nib.load(path, mmap="r", keep_file_open=True) for key, path in paths.items()}
    result = analyze(**images, **spec["analysis"])
    verify()
    require(all(digest(Path(__file__).with_name(k)) == v for k, v in code.items()), "Method changed")
    result.update(protocolSha256=sha256, inputSha256=pins,
                  runtime=dict(python=platform.python_version(), nibabel=nib.__version__,
                               numpy=np.__version__, scipy=scipy.__version__),
                  codeSha256=code)
    encoded = json.dumps(result, default=_encode, allow_nan=False, sort_keys=True, separators=(",", ":"))
    with tempfile.NamedTemporaryFile(dir=root) as temp:
        temp.write(encoded.encode())
        temp.flush()
        os.fsync(temp.fileno())
        os.link(temp.name, target)  # same-directory, exclusive atomic creation
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("sha256", help="Independently reviewed manifest SHA-256")
    parser.add_argument("output_name", help="New JSON basename inside the private directory")
    args = parser.parse_args()
    try:
        run(args.manifest, args.sha256, args.output_name)
    except Exception:
        sys.exit("Imaging analysis refused. Inspect protocol, permissions and QC privately.")
    print("Private imaging report written.")
