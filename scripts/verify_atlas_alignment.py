"""Independent least-squares and paired-permutation check of the group maps."""
import argparse
from pathlib import Path
import json

import numpy as np

LIB = Path(__file__).resolve().parents[1] / "web" / "lib"


def read(name):
    source = (LIB / name).read_text(encoding="utf-8")
    return json.loads(source.split("export const evidence = ", 1)[1].strip().removesuffix(";"))


def fit(alpha, fmri):
    """Solve the redundant OLS design directly with SVD."""
    n = alpha.shape[0]
    i, j = np.triu_indices(n, 1)
    m = n // 2
    classes = np.select([j < m, i >= m, j-i == m], [0, 1, 2], default=3)
    design = np.column_stack([np.eye(4)[classes], np.eye(n)[i] + np.eye(n)[j]])
    y = np.column_stack([alpha[i, j], fmri[i, j]])
    beta, _, rank, _ = np.linalg.lstsq(design, y, rcond=1e-12)
    if rank != n+2:
        raise ValueError("Unexpected nuisance rank")
    residual = y - design @ beta
    np.testing.assert_allclose(design.T @ residual, 0, atol=2e-10, rtol=0)
    centered = np.column_stack([y - y.mean(axis=0), residual])
    return centered / np.linalg.norm(centered, axis=0)


def matrix(n, values):
    a = np.zeros((n, n), dtype=np.float64)
    a[np.triu_indices(n, 1)] = values
    return a + a.T


def scores(x):
    return (x[:, ::2] * x[:, 1::2]).sum(axis=0)


def permutations(m, seed, reps):
    # Independent arbitrary precision implementation of the pinned generator.
    mask = (1 << 32) - 1
    state = seed
    for _ in range(reps):
        p = list(range(m))
        for end in range(m, 1, -1):
            while True:
                state = (state ^ (state << 13)) & mask
                state ^= state >> 17
                state = (state ^ (state << 5)) & mask
                if state-1 < mask-mask % end:
                    break
            k = (state-1) % end
            p[k], p[end-1] = p[end-1], p[k]
        yield p + [x+m for x in p]


def replay(x, m, seed, reps):
    i, j = np.triu_indices(2*m, 1)
    order = permutations(m, seed, reps)
    alpha = np.stack([matrix(2*m, x[:, k]) for k in (0, 2)], axis=-1)
    out = np.empty((reps, 2))
    for start in range(0, reps, 64):
        end = min(reps, start+64)
        p = np.array([next(order) for _ in range(end-start)])
        a = alpha[p[:, i], p[:, j]]
        out[start:end] = np.einsum("ijk,jk->ik", a, x[:, 1::2])
    return out


def check(data, report, seed, full):
    n = len(data["labels"])
    m = n//2
    a, b = (matrix(n, data[key]) for key in ("alpha", "fmri"))
    x = fit(a, b)
    observed = scores(x)
    for k, value in zip(("raw", "adjusted"), observed, strict=True):
        np.testing.assert_allclose(report["observed"][k], value, rtol=0, atol=1e-12)
    if len(report["omissions"]) != m or report["seed"] != seed:
        raise ValueError("Wrong omission count or seed")
    for index, saved in enumerate(report["omissions"]):
        if saved["pair"] != index or [saved["left"], saved["right"]] != [data["labels"][j] for j in (index, index+m)]:
            raise ValueError("Misaligned node pair")
        take = np.arange(n) % m != index
        subset = np.ix_(take, take)
        reduced = scores(fit(a[subset], b[subset]))
        np.testing.assert_allclose([saved["raw"], saved["adjusted"]], reduced, rtol=0, atol=1e-12)
    draws = replay(x, m, seed, 999999 if full else 9999)
    for field, length in (("prefix", 9999), ("full", 999999)):
        if length > len(draws):
            continue
        for column, key in enumerate(("raw", "adjusted")):
            values = draws[:length, column]
            summary = report[field][key]
            tail = np.count_nonzero(np.abs(values)+1e-12 >= abs(observed[column]))
            if summary["draws"] != length or summary["tail"] != tail or summary["fraction"] != (tail+1)/(length+1):
                raise ValueError("Tail count mismatch")
            np.testing.assert_allclose([summary["mean"], summary["sd"], *summary["range95"]],
                                       [values.mean(), values.std(), *np.quantile(values, [.025, .975])],
                                       rtol=0, atol=1e-12)
    return m, len(draws)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true", help="Replay all draws in both parcellations")
    args = parser.parse_args()
    maps = read("connectome-evidence.mjs")["studies"]
    results = read("atlas-alignment-evidence.mjs")["studies"]
    for name, seed in (("desikan", 42317), ("destrieux", 42319)):
        omissions, repeats = check(maps[name+"-full"]["atlas"], results[name], seed, args.full)
        print(name, omissions, "omissions and", repeats, "draws verified", flush=True)
