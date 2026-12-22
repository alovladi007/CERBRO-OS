"""Operator-only local pipeline: reviewed public OpenNeuro snapshot, pinned validator,
version-pinned checkout, selected raw files and aggregate-only output.

No remote download, HTTP requests, database writes or cloud access. The JSON review
is a human attestation, NOT an identity/authorization boundary. Run offline inside a
separately authorized and governed environment with no PHI or restricted data.
"""
from __future__ import annotations
import argparse
import datetime as dt
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from bids_pipelines import METHOD_VERSION, read_and_measure
from bids_subject_split import build_subject_splits, select_partition

ACCESSION = re.compile(r"ds\d{6,20}\Z")
VERSION = re.compile(r"\d+\.\d+\.\d+\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")
HEX = re.compile(r"[0-9a-f]{64}\Z")
MODALITY = {"eeg": ("_eeg.edf",), "anat": ("_T1w.nii", "_T1w.nii.gz"), "func": ("_bold.nii", "_bold.nii.gz")}

def digest_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def digest_bytes(blob):
    return hashlib.sha256(blob).hexdigest()

def validate_review(review, modality, today=None):
    today = today or dt.date.today()
    if not isinstance(review, dict) or review.get("schema") != "cerebro-openneuro-review-v1" or review.get("repository") != "openneuro":
        raise ValueError("A named OpenNeuro review is required")
    a, v, c = review.get("accession"), review.get("version"), review.get("commit")
    if not isinstance(a, str) or not ACCESSION.fullmatch(a) or not isinstance(v, str) or not VERSION.fullmatch(v) or not isinstance(c, str) or not COMMIT.fullmatch(c):
        raise ValueError("Dataset accession, snapshot and exact Git commit are mandatory")
    if review.get("sourceUrl") != f"https://openneuro.org/datasets/{a}/versions/{v}":
        raise ValueError("Review source URL does not match pinned dataset")
    if review.get("license") != "CC0-1.0" or review.get("publicSnapshot") is not True or review.get("privacyCleared") is not True or review.get("commercialUseCleared") is not True or review.get("restrictions") != "none":
        raise ValueError("Explicit dataset-level public use, privacy, license and restrictions review required")
    if review.get("purpose") != "local-processing" or review.get("processingCleared") is not True or not isinstance(review.get("permittedModalities"), list) or modality not in review["permittedModalities"]:
        raise ValueError("Human review must explicitly authorize this local processing purpose and modality")
    if not isinstance(review.get("reviewer"), str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{1,79}", review["reviewer"]):
        raise ValueError("Named reviewer required")
    try:
        issued = dt.date.fromisoformat(review["reviewedOn"])
        expires = dt.date.fromisoformat(review["expiresOn"])
    except (KeyError, ValueError, TypeError) as exc:
        raise ValueError("Valid review/expiration dates required") from exc
    if not issued <= today <= expires or (expires - issued).days > 366:
        raise ValueError("Review not current or valid for this period")
    if os.environ.get("CEREBRO_DEPLOYMENT_PLANE", "commercial") != "commercial":
        raise ValueError("Research runtime is not provisioned by this pilot")
    return a, v, c

def safe_git(root, *args):
    env = {**os.environ, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
           "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1", "GIT_TERMINAL_PROMPT": "0"}
    for key in list(env):
        if key.startswith("GIT_CONFIG_") and key not in ("GIT_CONFIG_NOSYSTEM", "GIT_CONFIG_GLOBAL"):
            env.pop(key, None)
    for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"):
        env.pop(key, None)
    try:
        return subprocess.run(["git", "-c", "protocol.allow=never", "-C", str(root), *args],
                              check=True, capture_output=True, timeout=30, env=env).stdout
    except (subprocess.SubprocessError, OSError) as exc:
        raise ValueError("Cannot verify local Git snapshot") from exc

def verify_snapshot(root, review):
    root = root.resolve(strict=True)
    if not root.is_dir():
        raise ValueError("Dataset must be a directory")
    if Path(os.fsdecode(safe_git(root, "rev-parse", "--show-toplevel").strip())).resolve() != root:
        raise ValueError("Only a repository root is accepted")
    ver, commit = review["version"], review["commit"]
    tag = safe_git(root, "rev-parse", "--verify", f"refs/tags/{ver}^{{commit}}").decode().strip()
    head = safe_git(root, "rev-parse", "HEAD").decode().strip()
    if tag != commit or head != commit:
        raise ValueError("Local HEAD/tag differs from the reviewed published snapshot")
    if safe_git(root, "status", "--porcelain", "--untracked-files=all", "--ignored").strip():
        raise ValueError("Tracked checkout has unreviewed modifications")
    description = safe_git(root, "show", f"{commit}:dataset_description.json")
    if len(description) > 1024 * 1024:
        raise ValueError("BIDS dataset description exceeds metadata limit")
    try:
        data = json.loads(description)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise ValueError("Invalid versioned BIDS metadata") from exc
    # This exact published description declares "1.2". Keep the original bytes
    # and still require the pinned BIDS Validator to accept the snapshot.
    legacy_version = (commit == "0c740d838a2c33feeec0b6e514aea323d0e65ca4"
                      and digest_bytes(description) == "bcbc4f1e38f80d41a554e6a466c4678e468d36b1447b62a833b4b6691d1f662d")
    if data.get("License") not in ("CC0", "CC0-1.0") or data.get("DatasetType", "raw") != "raw" or not isinstance(data.get("Name"), str) or not (legacy_version or re.fullmatch(r"\d+\.\d+\.\d+", data.get("BIDSVersion", ""))):
        raise ValueError("Snapshot does not declare raw CC0 BIDS metadata")
    current = root / "dataset_description.json"
    if not current.is_file() or current.is_symlink() or digest_file(current) != digest_bytes(description):
        raise ValueError("Checked-out metadata differs from the reviewed Git object")
    tree = safe_git(root, "ls-tree", "-r", "-z", "--full-tree", commit)
    if len(tree) > 40 * 1024 * 1024:
        raise ValueError("Metadata tree exceeds pilot limit")
    entries = {}
    for entry in tree.split(b"\0"):
        if not entry:
            continue
        try:
            meta, name = entry.split(b"\t", 1)
            mode, kind, blob_id = meta.decode("ascii").split(" ")
            relative = name.decode("utf8")
        except (ValueError, UnicodeDecodeError) as exc:
            raise ValueError("Unsupported Git tree encoding") from exc
        if mode not in ("100644", "100755", "120000") or kind != "blob" or not re.fullmatch("[0-9a-f]{40}", blob_id):
            raise ValueError("Unsupported tree entry")
        entries[relative] = (mode, blob_id)
    return root, entries

@dataclass(frozen=True)
class SelectedInput:
    logical: Path
    payload: Path
    mode: str
    blob: str


def git_blob_digest(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data, usedforsecurity=False).hexdigest()


def resolve_input(root, logical, mode, blob, max_bytes):
    try:
        real = logical.resolve(strict=True)
        real.relative_to(root)
    except (FileNotFoundError, ValueError, RuntimeError) as exc:
        raise ValueError("Selected annex content is missing or resolves outside the dataset") from exc
    if logical.parent.resolve() != logical.parent or not real.is_file():
        raise ValueError("Selected path must use real directories and a regular payload")
    if mode == "120000":
        if not logical.is_symlink() or not real.is_relative_to(root / ".git" / "annex" / "objects"):
            raise ValueError("Only internal Git-annex payload links are supported")
        if git_blob_digest(os.fsencode(os.readlink(logical))) != blob:
            raise ValueError("Annex pointer differs from reviewed Git blob")
    elif mode not in ("100644", "100755") or logical.is_symlink() or real != logical:
        raise ValueError("Tracked regular file has unexpected checkout type")
    size = real.stat().st_size
    if not 0 < size <= max_bytes:
        raise ValueError("Selected recording exceeds per-file byte allowance")
    if mode == "120000":
        annex = re.fullmatch(r"SHA256E?-s([0-9]+)--([0-9a-f]{64})(?:\.[A-Za-z0-9._-]{1,80})?", real.name)
        if not annex or int(annex.group(1)) != size:
            raise ValueError("Annex pointer lacks an approved SHA-256 checksum/size key")
    return SelectedInput(logical, real, mode, blob)


def verify_input_bytes(root, item, max_bytes):
    # Do not trust Git status: assume-unchanged and skip-worktree can hide edits.
    # Reconfirm the exact tracked pointer or raw Git object before reading.
    if resolve_input(root, item.logical, item.mode, item.blob, max_bytes) != item:
        raise ValueError("Selected path changed after snapshot selection")
    digest = hashlib.sha256()
    size = item.payload.stat().st_size
    git_digest = hashlib.sha1(b"blob " + str(size).encode() + b"\0", usedforsecurity=False)
    read_bytes = 0
    with item.payload.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            read_bytes += len(chunk)
            if read_bytes > size:
                raise ValueError("Selected payload grew during verification")
            digest.update(chunk)
            git_digest.update(chunk)
    if read_bytes != size:
        raise ValueError("Selected payload changed size during verification")
    result = digest.hexdigest()
    if item.mode == "120000":
        if result != item.payload.name.split("--", 1)[1][:64]:
            raise ValueError("Git-annex content does not match pinned SHA-256 key")
    elif git_digest.hexdigest() != item.blob:
        raise ValueError("Tracked payload does not match reviewed Git blob")
    return result


def select_inputs(root, entries, modality, max_files, max_bytes, allowed_subjects=None):
    candidates = []
    for rel, (mode, blob) in sorted(entries.items()):
        parts = rel.split("/")
        if len(parts) < 3 or not re.fullmatch(r"sub-[A-Za-z0-9]+", parts[0]) or (allowed_subjects is not None and parts[0] not in allowed_subjects):
            continue
        index = 2 if re.fullmatch(r"ses-[A-Za-z0-9]+", parts[1]) else 1
        if len(parts) != index + 2 or parts[index] != modality or not rel.endswith(MODALITY[modality]):
            continue
        candidates.append(resolve_input(root, root.joinpath(*parts), mode, blob, max_bytes))
        if len(candidates) > max_files:
            raise ValueError("Selected dataset exceeds file-count budget: narrow the approved cohort")
    if not candidates:
        raise ValueError("No locally available, approved modality files were found")
    return candidates

def check_validator(root, validator, expected_sha):
    binary = Path(validator).resolve(strict=True)
    if not binary.is_file() or binary.is_relative_to(root) or not os.access(binary, os.X_OK) or not HEX.fullmatch(expected_sha) or digest_file(binary) != expected_sha:
        raise ValueError("Approved validator executable SHA-256 mismatch or unsafe location")
    env = {**os.environ, "NO_COLOR": "1", "GIT_TERMINAL_PROMPT": "0"}
    try:
        proc = subprocess.run([str(binary), str(root)], capture_output=True, timeout=900, env=env)
    except (subprocess.SubprocessError, OSError) as exc:
        raise ValueError("BIDS validation did not complete") from exc
    if proc.returncode:
        raise ValueError("BIDS Validator rejected the local snapshot; inspect diagnostics inside the approved environment")
    return expected_sha

def run_pipeline(root, review, validator, validator_sha, modality, *, max_files=4, max_bytes=512 * 1024 * 1024, partition="all", split_key=None):
    accession, version, commit = validate_review(review, modality)
    if not isinstance(max_files, int) or not 1 <= max_files <= 16 or not isinstance(max_bytes, int) or not 1024 <= max_bytes <= 4 * 1024 ** 3:
        raise ValueError("Pilot limits exceeded")
    root, entries = verify_snapshot(Path(root), review)
    manifest = None
    allowed_subjects = None
    if partition != "all":
        if review.get("benchmarkCleared") is not True:
            raise ValueError("A human must separately approve benchmark partitioning")
        assignment, manifest = build_subject_splits(entries, modality, accession, commit, split_key)
        allowed_subjects = select_partition(assignment, partition)
    candidates = select_inputs(root, entries, modality, max_files, max_bytes, allowed_subjects=allowed_subjects)
    sha_validator = check_validator(root, validator, validator_sha)
    verify_snapshot(root, review)
    measurements = []
    file_hashes = []
    for item in candidates:
        file_hashes.append(verify_input_bytes(root, item, max_bytes))
        # Use the logical BIDS filename so parsers see the correct extension,
        # even for SHA256 annex keys that lack an extension.
        measurements.append(read_and_measure(item.logical, modality))
        try:
            after = verify_input_bytes(root, item, max_bytes)
        except ValueError as exc:
            raise ValueError("An input payload changed during analysis; refuse non-reproducible output") from exc
        if after != file_hashes[-1]:
            raise ValueError("An input payload changed during analysis; refuse non-reproducible output")
    canonical = json.dumps(measurements, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    return {"schema": "cerebro-public-bids-processing-v1", "classification": "public-reviewed",
            "scope": "approved-local-aggregate-only", "dataset": {"repository": "openneuro", "accession": accession,
                 "version": version, "commit": commit, "license": "CC0-1.0"},
            "method": METHOD_VERSION, "modality": modality, "partition": partition, "splitManifest": manifest,
            "review": {"reviewer": review["reviewer"], "date": review["reviewedOn"], "expires": review["expiresOn"]},
            "validatorExecutableSha256": sha_validator, "inputFiles": len(candidates),
            "inputContentSetSha256": digest_bytes("\n".join(sorted(file_hashes)).encode()),
            "aggregateResults": {"fileCount": len(measurements), "descriptors": summarize(measurements)},
            "resultsSha256": digest_bytes(canonical),
            "limitations": ["Descriptive metrics only; not a clinical predictor or validated imaging preprocessing.",
                            "Operator-provided clearance is not institutionally authenticated.",
                            "Raw files never leave this process; run in a secure offline environment."]}

def summarize(rows):
    def flatten(value, prefix=""):
        if isinstance(value, dict):
            for key, sub in value.items():
                yield from flatten(sub, prefix + key + ".")
        elif isinstance(value, (int, float)) and not isinstance(value, bool) and math_isfinite(value):
            yield prefix[:-1], float(value)
    by_key = {}
    for row in rows:
        for key, value in flatten(row):
            by_key.setdefault(key, []).append(value)
    return {key: {"mean": sum(values) / len(values), "n": len(values)} for key, values in sorted(by_key.items())}

def math_isfinite(v):
    try:
        import math
        return math.isfinite(v)
    except (ValueError, OverflowError):
        return False

def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("dataset", help="Review-matched, fully local, checked-out OpenNeuro Git-annex dataset")
    p.add_argument("review", help="Private human-authorized JSON record with local-processing scope")
    p.add_argument("--modality", required=True, choices=sorted(MODALITY))
    p.add_argument("--validator", required=True, help="Installed official BIDS validator executable")
    p.add_argument("--validator-sha256", required=True, help="Pre-reviewed SHA256 of validator executable")
    p.add_argument("--max-files", type=int, default=4)
    p.add_argument("--max-bytes", type=int, default=512 * 1024 * 1024)
    p.add_argument("--partition", choices=("all", "train", "validation", "test"), default="all",
                   help="Group-held-out partition; requires benchmark approval and CEREBRO_SPLIT_KEY")
    args = p.parse_args(argv)
    try:
        if Path(args.review).stat().st_size > 32768:
            raise ValueError("Oversized review")
        with open(args.review, encoding="utf8") as f:
            review = json.load(f)
        out = run_pipeline(args.dataset, review, args.validator, args.validator_sha, args.modality,
                           max_files=args.max_files, max_bytes=args.max_bytes,
                           partition=args.partition, split_key=os.getenv("CEREBRO_SPLIT_KEY"))
        print(json.dumps(out, indent=2, sort_keys=True, allow_nan=False))
        return 0
    except (ValueError, RuntimeError, OSError, KeyError, TypeError, json.JSONDecodeError) as exc:
        print("BIDS pipeline refused: " + type(exc).__name__ + "; inspect inputs inside the authorized offline environment", file=sys.stderr)
        return 1

if __name__ == "__main__":
    sys.exit(main())
