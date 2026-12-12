"""Offline, review-gated intake manifest. Does not fetch remote data."""
import argparse
import hashlib
import json
from pathlib import Path
from bids_release_gate import validate_review, verify_snapshot, select_inputs, verify_input_bytes

def build_manifest(root, review, modality, max_files=16, max_bytes=512*1024*1024):
    accession, version, commit = validate_review(review, modality)
    if type(max_files) is not int or not 1 <= max_files <= 16:
        raise ValueError("Invalid file budget")
    if type(max_bytes) is not int or not 1024 <= max_bytes <= 4*1024**3:
        raise ValueError("Invalid byte budget")
    root, entries = verify_snapshot(Path(root), review)
    paths = select_inputs(root, entries, modality, max_files, max_bytes)
    hashes = []
    total = 0
    for item in paths:
        size = item.payload.stat().st_size
        total += size
        if total > max_bytes:
            raise ValueError("Total intake budget exceeded")
        digest = verify_input_bytes(root, item, max_bytes)
        if item.payload.stat().st_size != size or verify_input_bytes(root, item, max_bytes) != digest:
            raise ValueError("Input changed during inventory")
        hashes.append(digest)
    verify_snapshot(root, review)
    return {"schema":"cerbro-intake-manifest-v1","repository":"openneuro",
            "accession":accession,"version":version,"commit":commit,
            "modality":modality,"files":len(paths),"bytes":total,
            "contentSetSha256":hashlib.sha256("\n".join(sorted(hashes)).encode()).hexdigest(),
            "status":"local-inventory-only","bidsValidated":False}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("root")
    p.add_argument("review")
    p.add_argument("--modality", required=True, choices=["eeg","anat","func"])
    p.add_argument("--max-bytes", type=int, default=512*1024*1024)
    args = p.parse_args()
    try:
        review_path = Path(args.review)
        if review_path.stat().st_size > 32768:
            raise ValueError("Review too large")
        report = build_manifest(args.root, json.loads(review_path.read_text()), args.modality, max_bytes=args.max_bytes)
        print(json.dumps(report, sort_keys=True))
    except (ValueError, OSError, KeyError, TypeError):
        p.exit(1, "Intake refused: review, snapshot, integrity or budget check failed\n")

if __name__ == "__main__":
    main()
