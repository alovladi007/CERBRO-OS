"""Local, review-bound ds004148 benchmark. Aggregate output only."""
import argparse
import configparser
import hashlib
import itertools
import json
import os
from pathlib import Path
import sys

import numpy as np
import scipy
from scipy.signal import periodogram
from scipy.stats import binomtest

from bids_brainvision_inventory import COMMIT, SESSIONS, SUFFIXES, git_entries, inspect, pointer
from bids_release_gate import (HEX, check_validator, digest_bytes, git_blob_digest,
                               validate_review)
from brainvision_snapshot import verify_snapshot
from bids_subject_split import PARTITIONS, SPLIT_METHOD, build_subject_splits

CHANNELS = ["O1", "Oz", "O2", "Pz"]
BANDS = [(4, 8), (8, 13), (13, 30)]
PENALTIES = (0.1, 1., 10., 100.)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def plan_for(row):
    return dict(schema="cerbro-brainvision-plan-v1", accession="ds004148", version="1.0.0",
                commit=COMMIT, tasks=list(row["tasks"]), candidatePeople=row["candidatePeople"],
                channels=CHANNELS, method="posterior-log-power-ridge-v1", split=SPLIT_METHOD,
                train="session1", validation="session2", primary="session3", status="review-required")


def authorize(review, protocol, manifest):
    require(validate_review(review, "eeg") == ("ds004148", "1.0.0", COMMIT)
            and review.get("benchmarkCleared") is True and review.get("modelTrainingCleared") is True
            and review.get("trainingTask") == "brainvision-state-v1"
            and review.get("protocolSha256") == digest_bytes(protocol)
            and review.get("manifestSha256") == digest_bytes(manifest),
            "Missing approval or mismatched experiment inputs")
    return json.loads(protocol), json.loads(manifest)


def payload(root, rel, entry, sha):
    logical = root / rel
    require(entry[0] == "120000" and logical.is_symlink() and
            logical.parent.resolve(strict=True) == logical.parent, "Expected a locked annex file")
    link = os.readlink(logical)
    require(git_blob_digest(os.fsencode(link)) == entry[1], "Git pointer mismatch")
    size, md5, ext = pointer(link)
    require(rel.endswith("."+ext) and 0 < size <= (40_000_000 if ext == "eeg" else 65536),
            "Unsupported annex size or suffix")
    path = logical.resolve(strict=True)
    require(path == root / link.split("../../../", 1)[1] and path.is_file()
            and path.stat().st_size == size, "Annex object missing or redirected")
    with path.open("rb") as f:
        data = f.read(size+1)
    require(len(data) == size and digest_bytes(data) == sha
            and hashlib.md5(data, usedforsecurity=False).hexdigest() == md5,
            "Object differs from reviewed SHA-256 or published annex key")
    return data


def parse_info(raw, kind):
    text = raw.decode("utf-8-sig")
    first, _, body = text.partition("\n")
    require(first.strip() in [f"Brain Vision Data Exchange {kind} File Version {v}"
                               for v in ("1.0", "2.0")], "Unexpected BrainVision signature")
    cfg = configparser.ConfigParser(interpolation=None, delimiters=("=",), strict=True)
    cfg.read_string(body.partition("[Comment]")[0])
    return cfg


def decode(header, markers, signal, stem, channels, samples=150000):
    """Restricted subset. Never follow paths or execute content from BrainVision files."""
    h = parse_info(header, "Header")
    m = parse_info(markers, "Marker")
    info, binary = h["Common Infos"], h["Binary Infos"]
    require(info["DataFile"] == m["Common Infos"]["DataFile"] == stem+".eeg"
            and info["MarkerFile"] == stem+".vmrk", "Triplet filename mismatch")
    require(info["DataFormat"] == "BINARY" and info["DataOrientation"] == "MULTIPLEXED"
            and int(info["NumberOfChannels"]) == len(channels) == 61
            and float(info["SamplingInterval"]) == 2000
            and int(info.get("DataPoints", samples)) == samples
            and binary.get("UseBigEndianOrder", "NO") == "NO"
            and binary.get("BinaryFormat") == "IEEE_FLOAT_32",
            "Expected continuous little-endian float32 EEG at 500 Hz")
    require(len(signal) == samples*61*4 and len(h["Channel Infos"]) == 61, "Signal layout mismatch")
    segments = []
    for marker in m["Marker Infos"].values():
        fields = marker.split(",")
        require(len(fields) >= 5 and 1 <= int(fields[2]) <= samples
                and 0 <= int(fields[3]) <= samples-int(fields[2])+1
                and 0 <= int(fields[4]) <= 61, "Invalid marker bounds")
        if fields[0] == "New Segment":
            segments.append(int(fields[2]))
    require(segments == [1], "Discontinuous or unmarked recording")
    scales = []
    for i, name in enumerate(channels, 1):
        fields = h["Channel Infos"][f"Ch{i}"].split(",")
        require(len(fields) == 4 and fields[0] == name and fields[3] in ("µV", "uV", "μV"),
                "Channel order or voltage unit mismatch")
        scale = float(fields[2])
        require(np.isfinite(scale) and scale > 0, "Missing or invalid channel resolution")
        scales.append(scale)
    matrix = np.frombuffer(signal, dtype="<f4").reshape(samples, 61)
    require(np.isfinite(matrix).all(), "Non-finite EEG samples")
    idx = [channels.index(ch) for ch in CHANNELS]
    return matrix[:, idx].astype(float).T * np.array(scales)[idx, None]


def features(uv):
    # One row per recording. Reject the whole study if a selected recording fails QC.
    windows = uv.reshape(4, -1, 1000).transpose(1, 0, 2)
    span = np.ptp(windows, axis=2)
    good = ((span >= 1) & (span <= 200)).all(axis=1)
    require(good.mean() >= 0.80, "Insufficient clean windows")
    f, psd = periodogram(windows[good], fs=500, window="hann", scaling="density", axis=-1)
    powers = np.array([psd[..., (f >= lo) & (f < hi)].sum(axis=-1)*0.5 for lo, hi in BANDS])
    x = np.log10(np.maximum(np.median(powers, axis=1), 1e-12)).ravel()
    require(np.isfinite(x).all(), "Invalid features")
    return x, int(good.sum())


def evaluate(rows, groups, tasks):
    """Train and select before touching test features. Every person supplies both classes."""
    def batch(group, session):
        x = np.stack([rows[sub, session, task] for sub in groups[group] for task in tasks])
        return x, np.tile([-1, 1], len(groups[group]))

    x, y = batch("train", SESSIONS[0])
    mu, sd = x.mean(axis=0), x.std(axis=0)
    sd[sd < 1e-10] = 1.
    z = (x-mu)/sd
    vx, vy = batch("validation", SESSIONS[1])

    def predict(samples, w):
        return np.where(((samples-mu)/sd) @ w >= 0, 1, -1)

    models = [np.linalg.solve(z.T @ z + p*np.eye(z.shape[1]), z.T @ y) for p in PENALTIES]
    scores = [float(np.mean(predict(vx, w) == vy)) for w in models]
    best = int(np.argmax(scores))
    confusion = {}
    for session in SESSIONS:
        tx, ty = batch("test", session)
        pred = predict(tx, models[best])
        confusion[session] = [[int(np.sum((ty == a) & (pred == b))) for b in (-1, 1)] for a in (-1, 1)]
    # Only the primary visit contributes to the paired randomization test.
    pairs = (pred == ty).reshape(-1, 2).sum(axis=1)
    informative = int(np.sum(pairs != 1))
    p = binomtest(int(np.sum(pairs == 2)), informative, .5).pvalue if informative else 1.
    rng = np.random.default_rng(4148)
    accuracy = rng.choice(pairs/2, size=(10000, len(pairs))).mean(axis=1)
    return dict(confusion=confusion, ridge=PENALTIES[best], validationScores=scores,
                primary=dict(accuracy=float(pairs.mean()/2), pairedTwoSidedP=float(p),
                             bootstrap95=np.quantile(accuracy, [.025, .975]).tolist(),
                             informativePairs=informative))


def prepare(records, assignment, tasks):
    groups = {p: [] for p in PARTITIONS}
    chosen = {}
    for sub, group in sorted(assignment.items()):
        keys = list(itertools.product([sub], SESSIONS, tasks))
        if any(records[k]["mismatch"] or records[k]["irregular"] for k in keys):
            continue
        groups[group].append(sub)
        chosen.update({k: records[k] for k in keys})
    require(all(len(g) >= 3 for g in groups.values()), "Too few participants after QC. Do not reroll split.")
    return groups, chosen


def cohort(root, entries, plan, split_key):
    summary, records = inspect(root)
    require(plan in [plan_for(r) for r in summary["contrasts"]], "Unsupported protocol")
    tasks = plan["tasks"]
    assignment, split = build_subject_splits(entries, "eeg", "ds004148", COMMIT,
                                             split_key, include_brainvision=True)
    groups, chosen = prepare(records, assignment, tasks)
    require(len(chosen) == 6*plan["candidatePeople"], "Candidate count mismatch")
    paths = {r["stem"]+s for r in chosen.values() for s in SUFFIXES[:3]}
    return groups, chosen, split, paths


def preflight(root, protocol, split_key):
    """Aggregate-only review handoff. Never open a signal, marker or header."""
    plan = json.loads(protocol)
    groups, chosen, split, paths = cohort(root, git_entries(root), plan, split_key)
    return dict(status="review-required", protocolSha256=digest_bytes(protocol),
                assignmentHmacSha256=split["assignmentHmacSha256"], expectedFiles=len(paths),
                counts={g: len(v) for g,v in groups.items()},
                totalBytes=sum(r["bytes"] for r in chosen.values()))


def run(root, review, protocol, manifest, validator, sha, split_key):
    plan, hashes = authorize(review, protocol, manifest)
    require(review.get("validatorSha256") == sha, "Unreviewed validator")
    root, entries = verify_snapshot(root, review)
    groups, chosen, split, paths = cohort(root, entries, plan, split_key)
    tasks = plan["tasks"]
    require(review.get("assignmentHmacSha256") == split["assignmentHmacSha256"], "Unreviewed split")
    require(isinstance(hashes, dict) and set(hashes) == paths
            and all(isinstance(h, str) and HEX.fullmatch(h) for h in hashes.values()),
            "Expected exact reviewed SHA-256 file set")
    check_validator(root, validator, sha)
    require(verify_snapshot(root, review) == (root, entries), "Snapshot changed during validation")
    rows, seen, kept = {}, set(), 0
    for k, r in chosen.items():
        signal, header, markers = [payload(root, rel, entries[rel], hashes[rel])
                                   for rel in (r["stem"]+s for s in SUFFIXES[:3])]
        uv = decode(header, markers, signal, Path(r["stem"]).name+"_eeg", r["channels"])
        fingerprint = digest_bytes(uv.tobytes())
        require(fingerprint not in seen, "Duplicate posterior signals across recordings")
        seen.add(fingerprint)
        rows[k], n = features(uv)
        kept += n
    require(verify_snapshot(root, review) == (root, entries), "Snapshot changed during measurement")
    return dict(schema="cerbro-brainvision-result-v1", plan=plan, counts={g: len(v) for g,v in groups.items()},
                sourceCommit=COMMIT, assignmentHmacSha256=split["assignmentHmacSha256"],
                manifestSha256=digest_bytes(manifest), protocolSha256=digest_bytes(protocol),
                validatorSha256=sha, runnerSha256=digest_bytes(Path(__file__).read_bytes()),
                numpy=np.__version__, scipy=scipy.__version__, retainedWindows=kept,
                possibleWindows=150*len(rows), **evaluate(rows, groups, tasks))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preflight", action="store_true", help="Metadata only, no analysis")
    for arg in ["root", "protocol", "split-key-file"]:
        parser.add_argument("--"+arg, type=Path, required=True)
    for arg in ["review", "manifest", "validator"]:
        parser.add_argument("--"+arg, type=Path)
    parser.add_argument("--validator-sha256")
    args = parser.parse_args()
    try:
        if args.preflight:
            print(json.dumps(preflight(args.root, args.protocol.read_bytes(),
                                       args.split_key_file.read_text().strip()), indent=2))
            return
        if not all([args.review, args.manifest, args.validator, args.validator_sha256]):
            parser.error("Analysis requires a review, manifest, validator and validator SHA-256")
        report = run(args.root, json.loads(args.review.read_bytes()), args.protocol.read_bytes(),
                     args.manifest.read_bytes(), args.validator, args.validator_sha256,
                     args.split_key_file.read_text().strip())
        print(json.dumps(report, allow_nan=False, indent=2))
    except (OSError, ValueError, KeyError, TypeError, configparser.Error, np.linalg.LinAlgError):
        sys.exit("Study stopped. Check private review, pinned files, signal layout and quality controls.")


if __name__ == "__main__":
    main()
