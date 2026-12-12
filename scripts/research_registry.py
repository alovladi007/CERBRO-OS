"""Operator-side, keyed append-only public-data provenance registry (SQLite).

Not a rights issuer or a substitute for institutional authorization. The registry
records reviewed public, aggregate-only processing results, never participant data.
"""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
from contextlib import contextmanager
from bids_release_gate import validate_review
from bids_subject_split import SPLIT_SCHEMA, SPLIT_METHOD

SCHEMA_VERSION = "cerebro-research-registry-v1"
HEX64 = re.compile(r"[0-9a-f]{64}\Z")

def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False)

def key_from_env():
    val = os.getenv("CEREBRO_REGISTRY_KEY", "")
    if not re.fullmatch(r"[0-9a-f]{64}", val) or val == "0" * 64:
        raise ValueError("Dedicated private registry HMAC key is required")
    return bytes.fromhex(val)

def check_report(report, review):
    if not isinstance(report, dict) or report.get("schema") != "cerebro-public-bids-processing-v1" or report.get("classification") != "public-reviewed" or report.get("scope") != "approved-local-aggregate-only":
        raise ValueError("Only approved public aggregate BIDS processing reports are eligible")
    modality = report.get("modality")
    if modality not in ("eeg", "anat", "func"):
        raise ValueError("Unsupported processing modality")
    accession, version, commit = validate_review(review, modality)
    data = report.get("dataset")
    if not isinstance(data, dict) or data != {"repository": "openneuro", "accession": accession, "version": version, "commit": commit, "license": "CC0-1.0"}:
        raise ValueError("Report provenance differs from the reviewed dataset")
    if report.get("review") != {"reviewer": review["reviewer"], "date": review["reviewedOn"], "expires": review["expiresOn"]}:
        raise ValueError("Report human review differs from the current attestation")
    for field in ("validatorExecutableSha256", "inputContentSetSha256", "resultsSha256"):
        if not isinstance(report.get(field), str) or not HEX64.fullmatch(report[field]):
            raise ValueError("Missing immutable input, validator or results fingerprints")
    if report.get("method") not in ("cerbro-bids-descriptive-v1", "cerbro-bids-descriptive-v2") or not isinstance(report.get("inputFiles"), int) or not 1 <= report["inputFiles"] <= 16:
        raise ValueError("Unsupported processing method or input budget")
    aggregates = report.get("aggregateResults")
    if not isinstance(aggregates, dict) or aggregates.get("fileCount") != report["inputFiles"] or not isinstance(aggregates.get("descriptors"), dict):
        raise ValueError("Missing aggregate metrics")
    # A registered evaluation must remain bound to a particular participant-held-out
    # partition. HMAC is a subject-ID-hiding fingerprint, not authentication of a
    # researcher's manually supplied review or proof of the underlying manifest.
    partition = report.get("partition", "all")
    manifest = report.get("splitManifest")
    if partition not in ("all", "train", "validation", "test"):
        raise ValueError("Unknown benchmark partition")
    if partition == "all":
        if manifest is not None:
            raise ValueError("Unpartitioned reports cannot claim a split")
        split_fingerprint = None
    else:
        if review.get("benchmarkCleared") is not True or not isinstance(manifest, dict) or (
            manifest.get("schema") != SPLIT_SCHEMA
            or manifest.get("method") != SPLIT_METHOD
            or manifest.get("datasetCommit") != commit
            or manifest.get("modality") != modality
            or not isinstance(manifest.get("assignmentHmacSha256"), str)
            or not HEX64.fullmatch(manifest["assignmentHmacSha256"])
        ):
            raise ValueError("Held-out analysis requires reviewed, pinned split provenance")
        counts = manifest.get("counts")
        if not isinstance(counts, dict) or set(counts) != {"train", "validation", "test"}:
            raise ValueError("Incomplete subject-partition counts")
        for count in counts.values():
            if not isinstance(count, dict) or set(count) != {"subjects", "files"} or any(
                type(count[k]) is not int or count[k] < 1 for k in ("subjects", "files")
            ) or count["files"] < count["subjects"]:
                raise ValueError("Invalid participant grouping metadata")
        if report["inputFiles"] > counts[partition]["files"]:
            raise ValueError("More measured files than exist in selected split")
        split_fingerprint = manifest["assignmentHmacSha256"]
    return {"schema": SCHEMA_VERSION, "repository": "openneuro", "accession": accession,
            "version": version, "commit": commit, "license": "CC0-1.0", "plane": "commercial",
            "purpose": "local-processing", "reviewer": review["reviewer"], "reviewDate": review["reviewedOn"],
            "modality": modality, "method": report["method"], "files": report["inputFiles"],
            "partition": partition, "splitFingerprint": split_fingerprint,
            "splitMethod": manifest["method"] if manifest else None,
            "validatorSha256": report["validatorExecutableSha256"], "inputsSha256": report["inputContentSetSha256"],
            "resultsSha256": report["resultsSha256"]}

@contextmanager
def database(path):
    root = Path(path).expanduser().absolute()
    if root.exists() and root.is_symlink():
        raise ValueError("Database cannot be a symlink")
    directory = root.parent.resolve(strict=True)
    if not directory.is_dir() or (directory.stat().st_mode & 0o077):
        raise ValueError("Registry directory must be operator-private (mode 0700)")
    if not root.exists():
        fd = os.open(root, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
    elif root.stat().st_mode & 0o077:
        raise ValueError("Registry file must be private (mode 0600)")
    db = sqlite3.connect(root, timeout=10)
    try:
        db.execute("PRAGMA busy_timeout = 10000")
        db.execute("PRAGMA journal_mode = DELETE")
        db.execute("PRAGMA synchronous = FULL")
        db.execute("CREATE TABLE IF NOT EXISTS audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, previous TEXT NOT NULL, mac TEXT NOT NULL UNIQUE)")
        db.execute("CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'immutable registry'); END")
        db.execute("CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'immutable registry'); END")
        db.commit()
        yield db
    finally:
        db.close()

def compute_mac(key, previous, event):
    return hmac.new(key, (previous + "\n" + event).encode(), hashlib.sha256).hexdigest()

def verify(db, key):
    previous = "0" * 64
    count = 0
    for seq, event, chain, mac in db.execute("SELECT seq,event,previous,mac FROM audit ORDER BY seq"):
        count += 1
        if seq != count or chain != previous or not hmac.compare_digest(mac, compute_mac(key, previous, event)):
            raise ValueError("Registry chain failed integrity validation")
        previous = mac
    return {"schema": SCHEMA_VERSION, "events": count, "latestMac": previous, "integrity": "passed"}

def register(path, report, review, key=None):
    key = key or key_from_env()
    event = check_report(report, review)
    event["registeredUTC"] = dt.datetime.now(dt.timezone.utc).isoformat()
    with database(path) as db:
        db.execute("BEGIN IMMEDIATE")
        status = verify(db, key)
        if status["events"] >= 1_000_000:
            raise ValueError("Registry capacity exceeded")
        doc = canonical(event)
        previous = status["latestMac"]
        mac = compute_mac(key, previous, doc)
        db.execute("INSERT INTO audit(event,previous,mac) VALUES(?,?,?)", (doc, previous, mac))
        db.commit()
        return {"schema": SCHEMA_VERSION, "events": status["events"] + 1, "latestMac": mac, "storedFields": "hashed aggregate metadata only"}

def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=("register", "verify"))
    p.add_argument("db")
    p.add_argument("--report")
    p.add_argument("--review")
    args = p.parse_args(argv)
    try:
        key = key_from_env()
        if args.action == "register":
            if not args.report or not args.review:
                raise ValueError("Register requires report and review")
            for file in (args.report, args.review):
                if Path(file).stat().st_size > 32768:
                    raise ValueError("Oversized metadata document")
            report = json.loads(Path(args.report).read_text())
            review = json.loads(Path(args.review).read_text())
            status = register(args.db, report, review, key)
        else:
            with database(args.db) as db:
                status = verify(db, key)
        print(json.dumps(status, sort_keys=True))
        return 0
    except (OSError, ValueError, TypeError, KeyError, sqlite3.Error, json.JSONDecodeError):
        print("Registry refused: invalid review, provenance, private storage, or integrity chain", file=sys.stderr)
        return 1

if __name__ == "__main__":
    sys.exit(main())
