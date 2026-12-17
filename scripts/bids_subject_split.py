"""Deterministic subject-held-out partitions for reviewed public BIDS snapshots.

This is a group split, not a predictive model or a claim of external validity.
The private split key remains outside Git, the manifest and application logs.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import re

SUBJECT = re.compile(r"sub-[A-Za-z0-9]+\Z")
KEY = re.compile(r"[0-9a-f]{64}\Z")
SPLIT_SCHEMA = "cerebro-bids-subject-split-v2"
SPLIT_METHOD = "keyed-dataset-wide-subject-group-60-20-20-v2"
PARTITIONS = ("train", "validation", "test")


def build_subject_splits(entries, modality, accession, commit, secret_hex, *, include_brainvision=False):
    if not isinstance(secret_hex, str) or not KEY.fullmatch(secret_hex) or secret_hex == "0" * 64:
        raise ValueError("A private, nonzero 256-bit split key is required")
    if not re.fullmatch(r"ds\d{6,20}", accession) or not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Only a reviewed accession and exact Git commit are accepted")
    if modality not in ("eeg", "anat", "func"):
        raise ValueError("Unsupported modality")
    key = bytes.fromhex(secret_hex)
    suffixes = {
        "eeg": ("_eeg.edf",), "anat": ("_T1w.nii", "_T1w.nii.gz"),
        "func": ("_bold.nii", "_bold.nii.gz"),
    }
    if include_brainvision:
        suffixes["eeg"] += ("_eeg.vhdr",)
    # Rank the union of supported subjects, not the selected modality. Otherwise
    # missing modality data can cause the same subject to move between splits.
    all_groups = set()
    groups = {}
    for rel in entries:
        if not isinstance(rel, str):
            raise ValueError("Invalid path in Git tree")
        parts = rel.split("/")
        if len(parts) < 3 or not SUBJECT.fullmatch(parts[0]):
            continue
        index = 2 if re.fullmatch(r"ses-[A-Za-z0-9]+", parts[1]) else 1
        if len(parts) != index + 2 or parts[index] not in suffixes or not rel.endswith(suffixes[parts[index]]):
            continue
        all_groups.add(parts[0])
        if parts[index] == modality:
            groups[parts[0]] = groups.get(parts[0], 0) + 1

    if len(groups) < 5 or len(all_groups) > 100_000:
        raise ValueError("At least five distinct subjects in the selected modality are required for a held-out benchmark")
    # Never select by filename order or mix multiple sessions from one participant.
    ranking = sorted(all_groups, key=lambda subject: (
        hmac.new(key, f"{accession}|{commit}|{subject}".encode(), hashlib.sha256).digest(), subject
    ))
    heldout = max(1, len(ranking) // 5)
    assignment = {
        subject: ("test" if i < heldout else
                  "validation" if i < 2 * heldout else "train")
        for i, subject in enumerate(ranking)
    }
    assert set(assignment) == all_groups
    sizes = {
        label: {"subjects": sum(assignment[sub] == label for sub in groups),
                "files": sum(groups[sub] for sub in groups if assignment[sub] == label)}
        for label in PARTITIONS
    }
    if any(not count["subjects"] for count in sizes.values()):
        raise ValueError("Selected modality has an empty partition; do not reassign subjects to fill it")
    # HMAC (not unsalted SHA256) avoids exposing guessable subject identifiers.
    private_record = json.dumps(
        {"accession": accession, "commit": commit, "method": SPLIT_METHOD,
         "assignment": sorted(assignment.items())},
        sort_keys=True, separators=(",", ":")
    ).encode()
    manifest = {
        "schema": SPLIT_SCHEMA, "method": SPLIT_METHOD,
        "datasetCommit": commit, "modality": modality,
        "counts": sizes,
        "assignmentHmacSha256": hmac.new(key, private_record, hashlib.sha256).hexdigest(),
        "splitKey": "external-not-exported",
        "limitations": ["No participant identifiers or session-level records are exported.",
                        "Group split is not site-external validation or independent clinical evaluation."],
    }
    return assignment, manifest


def select_partition(assignment, partition):
    if partition not in PARTITIONS:
        raise ValueError("Unknown held-out partition")
    return {subject for subject, label in assignment.items() if label == partition}
