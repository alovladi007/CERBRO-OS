"""Verify a private custody ledger and block dependent artifacts. No private keys, signing or deployment."""
from __future__ import annotations

import argparse
from collections import Counter
from contextlib import contextmanager
import datetime as dt
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import stat
import sys

from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from bids_release_gate import ACCESSION, COMMIT, MODALITY, VERSION, validate_review
from research_registry import canonical, check_report

POLICY = "cerebro-custody-policy-v1"
EVENT = "cerebro-custody-event-v1"
RESULT = "cerebro-custody-audit-v1"
ZERO = "0" * 64
MAX_BYTES = 512 * 1024**2
TOKEN = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9._-]{1,79}\Z")
MEDIA = {"bids-report", "features", "model", "aggregate", "figure", "backup"}
DESCRIPTORS = {
    "eeg": {"channels", "samplesPerChannel", "sampleRateHz", "meanChannelRms",
            "periodogramBandPower.delta_1_4", "periodogramBandPower.theta_4_8",
            "periodogramBandPower.alpha_8_13", "periodogramBandPower.beta_13_30"},
    "anat": {"voxels", "finiteFraction", "positiveVoxelFraction"},
    "func": {"frames", "globalSignalMean", "globalSignalStd", "meanUnmaskedDVARS"},
}
BASE = {"schema", "seq", "policySha256", "previous", "on", "actor", "action"}
FIELDS = {
    "source": {"accession", "version", "commit", "modality", "manifestSha256", "reviewSha256", "retainThrough"},
    "store": {"media", "objectSha256", "bytes", "parents", "retainThrough"},
    "review": {"target", "expiresOn"},
    "hold": {"target"},
    "withdraw": {"target"},
}
REPO = Path(__file__).resolve().parents[1]


def require(ok):
    if not ok:
        raise ValueError("Custody verification refused")


def exact(record, keys):
    require(type(record) is dict and set(record) == set(keys))


def digest(value):
    return isinstance(value, str) and value != ZERO and re.fullmatch("[0-9a-f]{64}", value) is not None


def day(value):
    require(type(value) is str and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value))
    return dt.date.fromisoformat(value)


def decode(raw):
    def unique(pairs):
        result = dict(pairs)
        require(len(result) == len(pairs))
        return result

    def reject(value):
        raise ValueError("Nonfinite JSON value")

    data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_constant=reject)
    canonical(data)  # Also reject overflowing numbers.
    return data


def fingerprint(entry):
    return sha256(canonical(entry).encode("ascii")).hexdigest()


@contextmanager
def vault(path):
    location = Path(path).absolute()
    require(os.name == "posix" and location.resolve(strict=True) == location and not location.is_relative_to(REPO))
    fd = os.open(location, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        require(info.st_uid == os.geteuid() and stat.S_IMODE(info.st_mode) == 0o700)
        yield fd
    finally:
        os.close(fd)


def read_private(directory, name, limit, *, expected=None, length=None, retain=True):
    """Read only fixed control names and digest-named files relative to the private directory."""
    require(name in ("policy.json", "journal.json") or digest(name))
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    try:
        def identity(info):
            require(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid() and info.st_nlink == 1 and
                    stat.S_IMODE(info.st_mode) == 0o600 and 0 < info.st_size <= limit)
            return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns

        info = os.fstat(fd)
        before = identity(info)
        require(length is None or length == info.st_size)
        result = bytearray()
        hasher = sha256()
        remaining = info.st_size
        while remaining:
            chunk = os.read(fd, min(remaining, 1024**2))
            require(chunk)
            if retain:
                result.extend(chunk)
            hasher.update(chunk)
            remaining -= len(chunk)
        require(not os.read(fd, 1) and (expected is None or hasher.hexdigest() == expected))
        require(before == identity(os.fstat(fd)) ==
                identity(os.stat(name, dir_fd=directory, follow_symlinks=False)))
        return bytes(result)
    finally:
        os.close(fd)


def check_inventory(directory, nodes):
    """A custody directory is dedicated to one policy. Never inspect contents of unregistered files."""
    reviews = {node["reviewSha256"] for node in nodes.values() if node["action"] == "source"}
    require(reviews.isdisjoint(nodes))
    allowed = {"policy.json", "journal.json"} | nodes.keys() | reviews
    with os.scandir(directory) as files:
        for entry in files:
            require(entry.name in allowed and not entry.is_dir(follow_symlinks=False))


def roster(policy):
    exact(policy, {"schema", "institution", "plane", "purpose", "validFrom", "expiresOn",
                   "reviewers", "custodians", "validatorSha256"})
    require(policy["schema"] == POLICY and TOKEN.fullmatch(policy["institution"]) and
            policy["plane"] == "commercial" and policy["purpose"] == "local-processing" and
            os.environ.get("CEREBRO_DEPLOYMENT_PLANE", "commercial") == policy["plane"] and
            digest(policy["validatorSha256"]) and day(policy["validFrom"]) <= day(policy["expiresOn"]))
    keys, seen = {}, set()
    for role in ("reviewers", "custodians"):
        require(type(policy[role]) is dict and 1 <= len(policy[role]) <= 64)
        for actor, public in policy[role].items():
            require(TOKEN.fullmatch(actor) and actor not in keys and digest(public) and public not in seen)
            seen.add(public)
            keys[actor] = (role, Ed25519PublicKey.from_public_bytes(bytes.fromhex(public)))
    return keys


def journal(policy, pin, entries, tip, today):
    """Validate and close the entire chain before checking any artifact. Parents must precede children."""
    keys = roster(policy)
    require(type(entries) is list and 1 <= len(entries) <= 4096 and digest(pin) and digest(tip))
    previous = ZERO
    last = day(policy["validFrom"])
    end = day(policy["expiresOn"])
    nodes, reviewed, holds, withdrawn, aliases, snapshots = {}, {}, set(), set(), set(), {}
    total = 0
    for seq, envelope in enumerate(entries, 1):
        exact(envelope, {"body", "signature"})
        body, signature = envelope["body"], envelope["signature"]
        require(type(body) is dict and body.get("action") in FIELDS)
        action = body["action"]
        exact(body, BASE | FIELDS[action])
        issued = day(body["on"])
        require(body["schema"] == EVENT and type(body["seq"]) is int and body["seq"] == seq and
                body["policySha256"] == pin and body["previous"] == previous and
                last <= issued <= min(today, end) and re.fullmatch("[a-f0-9]{128}", signature))
        role, public = keys[body["actor"]]
        require(role == ("custodians" if action == "store" else "reviewers"))
        public.verify(bytes.fromhex(signature), canonical(body).encode("ascii"))
        last, previous = issued, fingerprint(envelope)
        if action in ("source", "store"):
            require(issued <= day(body["retainThrough"]))
            if action == "source":
                identity = tuple(body[k] for k in ("accession", "version", "commit", "modality"))
                accession, version, commit, modality = identity
                require(ACCESSION.fullmatch(accession) and VERSION.fullmatch(version) and COMMIT.fullmatch(commit)
                        and modality in MODALITY and digest(body["reviewSha256"]) and identity not in aliases)
                require(snapshots.setdefault((accession, version), commit) == commit)
                aliases.add(identity)
                key = body["manifestSha256"]
            else:
                key, parents, size = body["objectSha256"], body["parents"], body["bytes"]
                require(body["media"] in MEDIA and type(size) is int and 0 < size <= MAX_BYTES and
                        type(parents) is list and 1 <= len(parents) <= 32 and
                        all(digest(p) and p in nodes for p in parents) and len(set(parents)) == len(parents))
                if body["media"] == "bids-report":
                    require(len(parents) == 1 and nodes[parents[0]]["action"] == "source" and size <= 32768)
                total += size
                require(total <= MAX_BYTES)
            require(digest(key) and key not in nodes)
            nodes[key] = body
        else:
            key = body["target"]
            require(digest(key) and key in nodes)
            if action == "review":
                require(nodes[key]["action"] == "store" and key not in reviewed and issued <= day(body["expiresOn"]))
                reviewed[key] = day(body["expiresOn"])
            elif action == "hold":
                holds.add(key)
            else:
                require(nodes[key]["action"] == "source")
                withdrawn.add(nodes[key]["accession"])
    require(previous == tip and nodes)
    return nodes, reviewed, holds, withdrawn

def source(directory, entry):
    def document(field):
        key = entry[field]
        return decode(read_private(directory, key, 32768, expected=key))

    manifest, review = document("manifestSha256"), document("reviewSha256")
    exact(manifest, {"schema", "repository", "accession", "version", "commit", "modality", "files", "bytes",
                     "contentSetSha256", "status", "bidsValidated"})
    require(manifest["schema"] == "cerbro-intake-manifest-v1" and manifest["repository"] == "openneuro" and
            manifest["status"] == "local-inventory-only" and manifest["bidsValidated"] is False and
            type(manifest["files"]) is int and 1 <= manifest["files"] <= 16 and
            type(manifest["bytes"]) is int and manifest["files"] <= manifest["bytes"] <= 4*1024**3 and
            digest(manifest["contentSetSha256"]) and
            all(manifest[k] == entry[k] for k in ("accession", "version", "commit", "modality")))
    fields = {"schema", "repository", "accession", "version", "sourceUrl", "commit", "license", "publicSnapshot",
              "privacyCleared", "commercialUseCleared", "restrictions", "purpose", "processingCleared",
              "permittedModalities", "reviewer", "reviewedOn", "expiresOn"}
    exact(review, fields | ({"benchmarkCleared"} if "benchmarkCleared" in review else set()))
    require(review["reviewer"] == entry["actor"] and type(review["permittedModalities"]) is list and
            set(review["permittedModalities"]) <= MODALITY.keys())
    # Verify the historical evidence first. Expired inputs must still be identifiable for quarantine.
    identity = validate_review(review, entry["modality"], today=day(entry["on"]))
    require(identity == tuple(entry[k] for k in ("accession", "version", "commit")))
    return manifest, review


def stored(directory, entry, sources, policy):
    is_report = entry["media"] == "bids-report"
    key = entry["objectSha256"]
    raw = read_private(directory, key, MAX_BYTES, expected=key, length=entry["bytes"], retain=is_report)
    if not is_report:
        return
    manifest, review = sources[entry["parents"][0]]
    report = decode(raw)
    exact(report, {"schema", "classification", "scope", "dataset", "method", "modality", "partition",
                   "splitManifest", "review", "validatorExecutableSha256", "inputFiles", "inputContentSetSha256",
                   "aggregateResults", "resultsSha256", "limitations"})
    require(report["partition"] == "all" and report["splitManifest"] is None and
            report["method"] == "cerbro-bids-descriptive-v2" and type(report["inputFiles"]) is int and
            report["validatorExecutableSha256"] == policy["validatorSha256"] and
            report["inputFiles"] == manifest["files"] and report["modality"] == manifest["modality"] and
            report["inputContentSetSha256"] == manifest["contentSetSha256"] and digest(report["resultsSha256"]))
    aggregate = report["aggregateResults"]
    exact(aggregate, {"fileCount", "descriptors"})
    require(type(aggregate["fileCount"]) is int)
    measurements = aggregate["descriptors"]
    required = DESCRIPTORS[manifest["modality"]]
    optional = {"medianPositiveIntensity"} if manifest["modality"] == "anat" else set()
    require(type(measurements) is dict and required <= measurements.keys() <= required | optional)
    for name, stats in measurements.items():
        exact(stats, {"mean", "n"})
        require(type(stats["mean"]) in (int, float) and math.isfinite(stats["mean"]) and
                type(stats["n"]) is int and 1 <= stats["n"] <= manifest["files"] and
                (name in optional or stats["n"] == manifest["files"]))
    check_report(report, review)


BAD_FILE = (ValueError, TypeError, KeyError, OSError, OverflowError, RecursionError)


def inspect(path, policy_sha256, head_sha256, target=None):
    """Return aggregate custody status. No per-source identifiers, artifact data or approval tokens."""
    today = dt.date.today()
    require(digest(policy_sha256) and digest(head_sha256))
    with vault(path) as directory:
        policy = decode(read_private(directory, "policy.json", 32768, expected=policy_sha256))
        log = read_private(directory, "journal.json", 4*1024**2)
        entries = decode(log)
        nodes, reviewed, holds, withdrawn = journal(policy, policy_sha256, entries, head_sha256, today)
        require(target is None or (digest(target) and target in nodes))
        check_inventory(directory, nodes)
        blocked, sources, reasons = {}, {}, Counter()
        kinds = Counter()
        for key, node in nodes.items():
            flags = set()
            is_source = node["action"] == "source"
            kind = "source" if is_source else node["media"]
            kinds[kind] += 1
            if today > day(policy["expiresOn"]):
                flags.add("policy-expired")
            if today > day(node["retainThrough"]):
                flags.add("retention-expired")
            if key in holds:
                flags.add("explicit-hold")
            if is_source:
                if node["accession"] in withdrawn:
                    flags.add("withdrawn")
                if not flags:
                    try:
                        manifest, review = source(directory, node)
                        if day(review["expiresOn"]) < today:
                            flags.add("source-review-expired")
                        else:
                            sources[key] = manifest, review
                    except BAD_FILE:
                        flags.add("source-evidence-failed")
            else:
                if any(p in blocked for p in node["parents"]):
                    flags.add("upstream-blocked")
                if key not in reviewed:
                    flags.add("custody-review-missing")
                elif reviewed[key] < today:
                    flags.add("custody-review-expired")
                if not flags:
                    try:
                        stored(directory, node, sources, policy)
                    except BAD_FILE:
                        flags.add("artifact-check-failed")
            if flags:
                blocked[key] = sorted(flags)
                reasons.update(flags)
        # A replacement of either control file during the audit invalidates the entire result.
        check_inventory(directory, nodes)
        read_private(directory, "policy.json", 32768, expected=policy_sha256, retain=False)
        read_private(directory, "journal.json", 4*1024**2, expected=sha256(log).hexdigest(), retain=False)
        require(dt.date.today() == today)

    report = {"schema": RESULT, "scope": "local-custody-only", "date": today.isoformat(),
              "events": len(entries), "objects": len(nodes), "byKind": dict(kinds),
              "held": len(blocked), "reasons": dict(reasons), "policySha256": policy_sha256,
              "journalHeadSha256": head_sha256, "decision": "hold" if blocked else "consistent"}
    if target is not None:
        report["target"] = {"decision": "hold" if target in blocked else "consistent",
                            "reasons": blocked.get(target, [])}
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--policy-sha256", required=True)
    parser.add_argument("--head-sha256", required=True)
    parser.add_argument("--target", help="Optional manifest or derivative SHA-256 for a focused check")
    args = parser.parse_args(argv)
    try:
        result = inspect(args.directory, args.policy_sha256, args.head_sha256, args.target)
    except BAD_FILE + (InvalidSignature, UnsupportedAlgorithm):
        print("Custody check refused. Hold all objects pending independent review.", file=sys.stderr)
        return 1
    print(json.dumps(result, sort_keys=True))
    return 2 if result.get("target", result)["decision"] == "hold" else 0


if __name__ == "__main__":
    sys.exit(main())
