"""Replay the original 10,000 training and test draws in bounded private batches."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from time import monotonic

import numpy as np

from eeg_continue import lease
from physionet_fetch import ensure, private
import transfer_pairs as paired
from transfer_pairs import study

TOTAL, SEED, BLOCK = 10000, 743, 100


def commitment(training, target):
    digest = sha256(Path(__file__).read_bytes())
    for group in (training, target):
        for person in group:
            for key in ("label", "post", "spatial"):
                x = np.ascontiguousarray(study.column([person], key), dtype="<f8")
                ensure(np.isfinite(x).all(), "Invalid input")
                digest.update(str(x.shape).encode())
                digest.update(x.tobytes())
    return digest.hexdigest()


def read(path, tag):
    ensure(not path.is_symlink(), "Unsafe restart file")
    if not path.exists():
        return np.empty((0, 2))
    ensure(path.is_file() and path.stat().st_size <= 64+16*TOTAL, "Invalid file")
    data = path.read_bytes()
    payload = data[64:]
    ensure(data[:64] == sha256(tag.encode()+payload).hexdigest().encode()
           and 0 < len(payload) <= 16*TOTAL and len(payload) % (16*BLOCK) == 0, "Restart mismatch")
    values = np.frombuffer(payload, dtype="<f8").reshape(-1, 2)
    ensure(np.all((0 <= values) & (values <= 1)), "Invalid aggregate draws")
    return values


def save(path, tag, values):
    payload = np.asarray(values, dtype="<f8").tobytes()
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(sha256(tag.encode()+payload).hexdigest().encode()+payload)
    try:
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def run(training, target, path, blocks, stop=lambda: False):
    ensure(type(blocks) is int and 0 <= blocks <= TOTAL//BLOCK, "Invalid block count")
    private(path.parent)
    tag = commitment(training, target)
    previous = read(path, tag)
    result = np.empty((TOTAL, 2))
    done = len(previous)
    result[:done] = previous
    rng = np.random.default_rng(SEED)
    counts = list(map(len, training))
    people = np.split(np.arange(sum(counts)), np.cumsum(counts)[:-1])
    y = study.column(training, "label")
    truth = study.column(target, "label")
    starts = np.cumsum([0]+list(map(len, target)))[:-1]
    masks = [truth == k for k in (-1, 1)]
    sizes = [np.add.reduceat(m, starts) for m in masks]
    ensure(all(np.all(s > 0) for s in sizes), "Missing target hand")
    data = [(study.column(training, k), study.column(target, k)) for k in ("post", "spatial")]

    def sample():
        return rng.integers(len(training), size=len(training)), rng.integers(len(target), size=len(target))

    for _ in range(done):
        sample()
    for _ in range(blocks):
        if done == TOTAL or stop():
            break
        for i in range(done, done+BLOCK):
            groups, test = sample()
            rows = np.concatenate([people[j] for j in groups])
            for j, (x, z) in enumerate(data):
                hit = study.decode(x[rows], y[rows], z) == truth
                scores = [np.add.reduceat(hit & m, starts)/n for m, n in zip(masks, sizes, strict=True)]
                result[i, j] = (scores[0]+scores[1])[test].mean()/2
        done += BLOCK
        save(path, tag, result[:done])
    return result[:done]


def intervals(values):
    ensure(values.shape == (TOTAL, 2) and np.all((0 <= values) & (values <= 1)), "Incomplete draws")
    low, high = np.quantile(np.column_stack((values, values[:, 1]-values[:, 0])), [.025, .975], axis=0)
    return dict(draws=TOTAL, seed=SEED, post=[float(low[0]), float(high[0])],
                spatial=[float(low[1]), float(high[1])], difference=[float(low[2]), float(high[2])])


def single_day(root, day, person, audit):
    # Release the MAT file and its decoded arrays before opening the next.
    with study.graz_fetch.verified(root, f"A0{person}{day}.mat") as content:
        blocks = study.loadmat(content, simplify_cells=True)["data"]
    ensure(len(blocks) >= 6 and all(np.size(b["trial"]) == 0 for b in blocks[:-6]),
           "Unexpected calibration block")
    rows = [row for block in blocks[-6:] for row in study.graz_run(block, audit)]
    ensure(all(sum(row["label"] == y for row in rows) >= 20 for y in (-1, 1)),
           "Insufficient target trials")
    return rows


def target_days(root):
    audit = study.Counter(dict.fromkeys(["hand", "other", "timing", "marked", "amplitude"], 0))
    days = {d: [single_day(root, d, i, audit) for i in range(1, 10)] for d in "TE"}
    return days, dict(audit)


def replay(phys, graz, output, blocks, seconds):
    ensure(seconds is None or (type(seconds) is int and seconds > 0), "Invalid seconds")
    ensure(type(blocks) is int and 0 <= blocks <= 100, "Invalid block count")
    deadline = None if seconds is None else monotonic()+seconds
    with lease(output):
        ref = paired.reference()
        training, held = paired.source_groups(phys)
        paired.cohort(training, held, ref["sourceTest"])
        del held
        days, audit = target_days(private(graz))
        paired.compare(audit, ref["audit"])
        target = [a+b for a, b in zip(days["T"], days["E"], strict=True)]
        paired.cohort(training, target, ref["external"])
        values = run(training, target, output/"transfer-draws.bin", blocks,
                     lambda: deadline is not None and monotonic() >= deadline)
        summary = dict(complete=len(values) == TOTAL, draws=len(values), expected=TOTAL)
        if summary["complete"]:
            summary["refit"] = intervals(values)
            paired.compare(summary["refit"], ref["refit"])
        return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("phys", "graz", "output"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--blocks", type=int, default=0)
    parser.add_argument("--seconds", type=int)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        out = replay(args.phys, args.graz, args.output, args.blocks, args.seconds)
        print(json.dumps(out, allow_nan=False, indent=2))
        sys.exit(0 if out["complete"] else 1)
    except (OSError, ValueError, TypeError, RuntimeError, IndexError, KeyError, AssertionError):
        sys.exit("No result. Check the original verified studies and private restart directory.")
