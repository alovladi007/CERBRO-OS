"""EMN-2, protocol 1. Paired leave-one-person-out analysis of derived features."""
import csv
import hashlib
import io
import json
from pathlib import Path
import sys

import numpy as np
from scipy import stats

SOURCE = "10.5683/SP3/EM7LQJ"
DIGEST = "64c3e5f5307db70e164d80b455ddedfc8fbe8db03ddf33c8baa150328b09c629"
PROTOCOL = "14530d7f2f36c98460fa1a954bb2c58a27cf0e6e"
FEATURES = ("theta", "lowAlpha", "highAlpha", "beta", "lowGamma")
TIMES = ("Pre", "Post")
ARMS = ("Real", "Sham")


def require(valid):
    if not valid:
        raise ValueError("Study integrity, eligibility or numerical check failed")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def table(blob):
    require(digest(blob) == DIGEST)
    people = {}
    for row in csv.DictReader(io.StringIO(blob.decode("utf-8-sig"))):
        key, arm, issue = int(row["id"]), row["Group"], row["Issues"]
        slot = row["Time"], row["channel"]
        require(arm in ARMS and issue in ("n", "y") and slot[0] in TIMES)
        group, flag, cells = people.setdefault(key, (arm, issue, {}))
        require((arm, issue) == (group, flag) and slot not in cells)
        cells[slot] = row
    require(len(people) == 40)
    return people


def ridge_map(train, test):
    """Multiply by a vector of within-pair orientations for exact ridge refits."""
    flat = train.reshape(-1, train.shape[-1])
    mean, sd = flat.mean(0), flat.std(0)
    require(np.isfinite(sd).all())
    sd = np.where(sd > 1e-12, sd, 1.)
    z = (flat - mean) / sd
    # The training labels for participant i are (-s_i, s_i).
    # Hence X.T @ y = (X_post - X_pre).T @ s. No intercept is needed.
    coef = np.linalg.solve(z.T @ z + np.eye(z.shape[1]), (z[1::2] - z[::2]).T)
    return ((test - mean) / sd) @ coef


def summarize(pred):
    scores = (pred == [False, True]).mean(axis=1)
    boot = np.random.default_rng(701).choice(scores, (10000, len(scores))).mean(1)
    return dict(participants=len(scores), balancedAccuracy=float(scores.mean()),
                confusion=[[int((pred[:, i] == j).sum()) for j in range(2)] for i in range(2)],
                bootstrap95=np.quantile(boot, [.025, .975]).tolist(), constantPreAccuracy=.5)


def evaluate(x):
    x = np.asarray(x, float)
    n = len(x)
    require(3 <= n <= 100 and x.ndim == 3 and x.shape[1] == 2
            and 1 <= x.shape[2] <= 100 and np.isfinite(x).all())
    mapping = np.zeros((n, 2, n))
    for i in range(n):
        keep = np.arange(n) != i
        mapping[i][:, keep] = ridge_map(x[keep], x[i])
    pred = mapping.sum(axis=2) > 0
    swaps = np.random.default_rng(702).choice([-1, 1], size=(9999, n))
    scores = swaps @ mapping.reshape(2*n, n).T
    truth = (swaps[:, :, None] * np.array([-1, 1]) > 0).reshape(len(swaps), -1)
    correct = ((scores > 0) == truth).sum(axis=1)
    observed = int((pred == [False, True]).sum())
    return dict(**summarize(pred), swapP=float((1 + (correct >= observed).sum()) / (1 + len(swaps))))


def holm(rows, key):
    adjusted = 0.
    for i, row in enumerate(sorted(rows, key=lambda r: r[key])):
        adjusted = max(adjusted, (len(rows)-i)*row[key])
        row["holmP"] = min(1., adjusted)
    return rows


def interaction(a, b):
    """Two groups and two time points. Compare change scores at participant level."""
    pooled = stats.ttest_ind(a, b)
    welch = stats.ttest_ind(a, b, equal_var=False)
    require(np.isfinite([pooled.statistic, welch.pvalue]).all())
    return dict(realChange=float(a.mean()), shamChange=float(b.mean()),
                difference=float(a.mean()-b.mean()), f=float(pooled.statistic**2),
                df=len(a)+len(b)-2, p=float(pooled.pvalue), welchP=float(welch.pvalue),
                welch95=list(map(float, welch.confidence_interval())))


def summary_pairs(people):
    return {k: [[float(cells[t, "PZ"][col]) for col in FEATURES] for t in TIMES]
            for k, (_, flag, cells) in people.items()
            if flag == "n" and all((t, "PZ") in cells for t in TIMES)}


def report(people):
    good = [(group, cells) for group, flag, cells in people.values() if flag == "n"]
    pairs = [(g, [cells[t, "PZ"] for t in TIMES]) for g, cells in good
             if all((t, "PZ") in cells for t in TIMES)]
    arms = np.array([g for g, _ in pairs])
    require([(arms == g).sum() for g in ARMS] == [23, 12])
    def values(fields):
        return np.array([[[float(r[k]) for k in fields] for r in rows] for _, rows in pairs])

    x = np.array(list(summary_pairs(people).values()))
    checks = {}
    for group in ARMS:
        delta = np.diff(x[arms == group, :, 1], axis=1)
        checks[group] = dict(increased=int((delta > 0).sum()), ties=int((delta == 0).sum()), total=len(delta))
    effects = []
    for band in ("theta", "alpha", "lowAlpha", "highAlpha", "beta", "lowGamma"):
        delta = np.diff(values([band])[:, :, 0], axis=1).ravel()
        effects.append(dict(band=band, **interaction(*(delta[arms == g] for g in ARMS))))
    return dict(source=SOURCE, version="2.0", fileId=1173509, license="CC0-1.0", sha256=DIGEST,
                protocolCommit=PROTOCOL, method="leave-one-person-out ridge", penalty=1,
                labels=TIMES, features=FEATURES, channel="PZ", externalReplication="pending",
                bootstrapDraws=10000, bootstrapSeed=701, swapDraws=9999, swapSeed=702,
                flow=dict(screened=len(people), flagged=len(people)-len(good),
                          incomplete=len(good)-len(pairs), included=len(pairs)),
                lowAlpha=checks, primary=evaluate(x), interactions=holm(effects, "p"))


if __name__ == "__main__":
    print(json.dumps(report(table(Path(sys.argv[1]).read_bytes())), allow_nan=False, indent=2))
