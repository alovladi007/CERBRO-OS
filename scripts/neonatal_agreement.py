"""Retrospective independent-observer annotation agreement. No recordings or clinical files."""
import argparse
import csv
from hashlib import sha256
import io
from itertools import permutations
import json
import os
from pathlib import Path
import sys

if __name__ == "__main__":
    for variable in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                     "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[variable] = "1"

import numpy as np
from scipy.io import loadmat

import neonatal_source as source
from physionet_fetch import ensure, private

PLAN = "5640a28f4b61e2a7d73736eab1907c52b56b4609"
PLAN_SHA = "af0ce701851c097111d9649f3f401570adec7c5d2c6c8e81a33f976d3517c358"
DRAWS, SEED = 10000, 79031
GROUPS = ("AB", "AC", "BC")
PAIRS = ((0, 1), (0, 2), (1, 2))
RADII = (1, 5, 10)
# Each summary row holds 00, 01, 10, 11, close at 1/5/10, control support, observed, displaced.
METRICS = ("agreement", "positiveAgreement", "negativeAgreement", "within1", "within5", "within10",
           "controlObserved", "controlDisplaced", "controlDifference")


def binary(values):
    ensure(values.dtype.kind in "iuf" and (np.isnan(values) | (values == 0) | (values == 1)).all(),
           "Only binary observations and missing cells are allowed")
    return np.where(np.isnan(values), -1, values).astype(np.int8)


def csv_columns(data):
    """Zenodo v4 uses one 1-based numeric column header row. Never trim terminal zeros."""
    reader = csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
    ensure(next(reader, None) == [str(i) for i in range(1, 80)], "Expected 79 ordered column labels")
    mapping = {"": -1, "na": -1, "nan": -1, "0": 0, "1": 1}
    def values():
        for i, row in enumerate(reader):
            ensure(len(row) == 79 and i < 86400, "Invalid CSV layout")
            for cell in row:
                value = cell.strip().lower()
                ensure(value in mapping, "Invalid annotation cell")
                yield mapping[value]
    vector = np.fromiter(values(), dtype=np.int8)
    ensure(vector.size > 0, "Missing annotations")
    return vector.reshape(-1, 79).T


def mat_columns(data):
    # Call only on the fixed, size- and digest-verified Zenodo annotation archive.
    cell = loadmat(io.BytesIO(data), variable_names=["annotat_new"], verify_compressed_data_integrity=True)
    records = cell.get("annotat_new")
    ensure(isinstance(records, np.ndarray) and records.dtype == object and records.shape == (1, 79),
           "Expected 79 MAT cells")
    ensure(all(row.ndim == 2 and row.shape[0] == 3 and 0 < row.shape[1] <= 86400 for row in records[0]),
           "Malformed MAT time series")
    return [binary(row) for row in records[0]]


def align(csvs, mat):
    """Both formats were available. Require equality under a single observer order across all records."""
    ensure(len(csvs) == 3 and len(mat) == 79 and all(x.shape == csvs[0].shape and x.ndim == 2
           and x.shape[0] == 79 and x.dtype == np.int8 for x in csvs), "Inconsistent annotation formats")
    possible = set(permutations(range(3)))
    series = []
    padding = 0
    for i, record in enumerate(mat):
        size = record.shape[1]
        ensure(record.shape == (3, size) and 0 < size <= csvs[0].shape[1], "Invalid duration")
        ensure(all((x[i, size:] == -1).all() for x in csvs), "Data outside recording duration")
        track = np.stack([x[i, :size] for x in csvs])
        possible = {order for order in possible if np.array_equal(record[list(order)], track)}
        ensure(possible, "CSV and MAT observers or timestamps differ")
        padding += 3 * (csvs[0].shape[1] - size)
        series.append(track)
    ensure(len(possible) == 1, "Ambiguous observer alignment")
    return series, padding


def read(root):
    plan = Path(__file__).resolve().parents[1] / "docs/NEONATAL-AGREEMENT-PLAN.md"
    ensure(sha256(plan.read_bytes()).hexdigest() == PLAN_SHA, "Study plan changed")
    root = private(root)
    csvs = [csv_columns(source.read(root, name)) for name in source.CSV]
    return align(csvs, mat_columns(source.read(root, source.MAT)))


def nearby(marks, at, radii):
    """Nearest positive within a contiguous, fully observed block. Never join adjacent blocks."""
    result = np.zeros(len(radii), dtype=np.int64)
    if not len(at):
        return result
    positive = np.flatnonzero(marks)
    if len(positive):
        index = np.searchsorted(positive, at)
        before = positive[np.maximum(index - 1, 0)]
        after = positive[np.minimum(index, len(positive) - 1)]
        distance = np.minimum(abs(at - before), abs(at - after))
        result[:] = [(distance <= r).sum() for r in radii]
    # Independent sliding-window counts, clipped at both ends of the original block.
    for j, r in enumerate(radii):
        direct = [bool(marks[max(0, i-r):i+r+1].any()) for i in at.tolist()]
        ensure(result[j] == sum(direct), "Nearest mark and direct window disagree")
    return result


def validate(votes, rows):
    ensure(votes.shape == (4,) and rows.shape == (3, 10) and votes.dtype == rows.dtype == np.int64 and
           (votes >= 0).all() and (rows >= 0).all(), "Invalid aggregate counts")
    complete = votes.sum()
    ensure(complete > 0 and (rows[:, :4].sum(axis=1) == complete).all(), "Missing common support")
    counts = rows.sum(axis=0)
    ensure(counts[0] == 3*votes[0] + votes[1] and counts[3] == 3*votes[3] + votes[2]
           and counts[1] + counts[2] == 2*(votes[1] + votes[2]), "Vote identity failed")
    # The marginal number of positive seconds for a given observer is invariant to its partner.
    ab, ac, bc = rows
    ensure(ab[2] + ab[3] == ac[2] + ac[3] and ab[1] + ab[3] == bc[2] + bc[3] and
           ac[1] + ac[3] == bc[1] + bc[3], "Observer margins disagree")
    for row in rows:
        d = row[1] + row[2]
        ensure(row[4] <= row[5] <= row[6] <= d and max(row[8], row[9]) <= row[7] <= d and
               0 <= row[5] - row[8] <= d - row[7], "Invalid proximity counts")


def vote_proximity(block):
    """Independent convolution check. Each zero contributes once per simultaneous positive."""
    weight = block.sum(axis=0)
    result = np.zeros(6, dtype=np.int64)
    for observer in block:
        discordant = weight * (observer == 0)
        for j, radius in enumerate(RADII):
            reach = np.convolve(np.pad(observer, radius), np.ones(2*radius + 1), mode="valid") > 0
            result[j] += discordant[reach].sum()
        if len(observer) >= 22:
            half = len(observer) // 2
            shifted = np.r_[observer[-half:], observer[:-half]]
            reach = np.convolve(shifted, np.ones(11), mode="same") > 0
            result[3] += discordant.sum()
            result[5] += discordant[reach].sum()
    result[4] = result[1] if block.shape[1] >= 22 else 0
    return result


def recording(track):
    """One record, with -1 reserved for missing labels within its known duration."""
    ensure(track.ndim == 2 and track.shape[0] == 3 and 0 < track.shape[1] <= 86400 and
           track.dtype.kind == "i" and np.isin(track, [-1, 0, 1]).all(), "Invalid ratings")
    complete = np.all(track >= 0, axis=0)
    ensure(complete.any(), "Recording has no common ratings")
    votes = np.bincount(track[:, complete].sum(axis=0), minlength=4)
    rows = np.zeros((3, 10), dtype=np.int64)
    boundaries = np.flatnonzero(np.diff(np.r_[False, complete, False])).reshape(-1, 2)
    independent = np.zeros(6, dtype=np.int64)
    for start, stop in boundaries:
        block = track[:, start:stop]
        length = stop - start
        independent += vote_proximity(block)
        for row, (a, b) in zip(rows, PAIRS):
            first, second = block[a], block[b]
            row[:4] += np.bincount(2*first + second, minlength=4)
            differing = first != second
            for zero in (first, second):
                at = np.flatnonzero(differing & (zero == 0))
                close = nearby(zero, at, RADII)
                row[4:7] += close
                if length >= 22:
                    shifted = np.roll(zero, length // 2)
                    row[7] += len(at)
                    row[8] += close[1]
                    row[9] += nearby(shifted, at, (5,))[0]
    validate(votes, rows)
    ensure(np.array_equal(rows[:, 4:].sum(axis=0), independent), "Independent vote convolution failed")
    return votes, rows


def rates(row):
    a, b, c, d, one, five, ten, eligible, observed, displaced = map(int, row)
    discordant = b + c
    fractions = ((a+d, a+b+c+d), (2*d, 2*d+discordant), (2*a, 2*a+discordant),
                 (one, discordant), (five, discordant), (ten, discordant),
                 (observed, eligible), (displaced, eligible), (observed-displaced, eligible))
    return {key: num/den if den else None for key, (num, den) in zip(METRICS, fractions)}


def summary(row):
    a, b, c, d, one, five, ten, eligible, observed, displaced = map(int, row)
    return dict(cells=[[a, b], [c, d]], pairSeconds=a+b+c+d, disagreements=b+c,
                close=dict(within1=one, within5=five, within10=ten, beyond10=b+c-ten),
                control=dict(eligible=eligible, excluded=b+c-eligible, observed=observed, displaced=displaced),
                pooled=rates(row))


def estimate(values):
    x = np.array([value for value in values if value is not None], dtype=float)
    n = len(x)
    ensure(np.isfinite(x).all() and (np.abs(x) <= 1).all(), "Invalid agreement rates")
    result = dict(defined=n, undefined=len(values)-n, value=float(x.mean()) if n else None, bootstrap95=None)
    if n >= 2:
        indices = np.random.default_rng(SEED).integers(0, n, size=(DRAWS, n))
        direct = x[indices].mean(axis=1)
        counts = np.zeros((DRAWS, n), dtype=np.int64)
        np.add.at(counts, (np.arange(DRAWS)[:, None], indices), 1)
        np.testing.assert_allclose(direct, counts @ x/n, atol=1e-14, rtol=0)
        result["bootstrap95"] = np.quantile(direct, [.025, .975]).tolist()
    return result


def summarize(series, padding):
    ensure(len(series) == 79 and type(padding) is int and padding >= 0 and padding % 3 == 0,
           "Expected all recordings")
    votes = np.zeros(4, dtype=np.int64)
    pairs = np.zeros((3, 10), dtype=np.int64)
    unavailable = np.zeros(3, dtype=np.int64)
    totals = []
    timeline = 0
    for track in series:
        record_votes, rows = recording(track)
        votes += record_votes
        pairs += rows
        unavailable += (track == -1).sum(axis=1)
        timeline += track.shape[1]
        totals.append(rates(rows.sum(axis=0)))
    validate(votes, pairs)
    means = {key: estimate([row[key] for row in totals]) for key in METRICS}
    coverage = dict(recordings=79, observers=3, seconds=timeline, complete=int(votes.sum()),
                    incomplete=timeline-int(votes.sum()), missingRatings=unavailable.tolist(),
                    ratings=timeline*3-int(unavailable.sum()), csvPaddingCells=padding,
                    csvDataCells=timeline*3+padding)
    return dict(coverage=coverage, votes=votes.tolist(), all=summary(pairs.sum(axis=0)),
                pairs={name: summary(row) for name, row in zip(GROUPS, pairs)}, means=means)


def run(root):
    series, padding = read(root)
    return dict(schema="cerebro-neonatal-agreement-v1", protocol=PLAN,
                doi="10.5281/zenodo.4940267", version="v4", license="CC BY 4.0",
                source="Nathan Stevenson, Karoliina Tapani, Leena Lauronen and Sampsa Vanhatalo. "
                       "A dataset of neonatal EEG recordings with seizures annotations. Zenodo.",
                descriptor="10.1038/sdata.2019.39", files=source.SHA256,
                method=dict(primarySeconds=5, minimumControlSeconds=22, resolutionHz=1,
                            shift="floor(length / 2) forward within complete blocks"),
                bootstrap=dict(unit="recording", draws=DRAWS, seed=SEED),
                limits="Derived retrospective annotation comparisons only. No reference truth. "
                       "Nearby marks need not correspond to the same event. No waveform or clinical inference.",
                **summarize(series, padding))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    try:
        print(json.dumps(run(parser.parse_args().directory), sort_keys=True, indent=2, allow_nan=False))
    except Exception:
        sys.exit("No report. Verify all four v4 digests, rating formats, observer alignment and denominators.")
