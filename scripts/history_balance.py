"""History-balanced EEGMMIDB fits. Offline input, aggregate output only."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
from scipy.linalg import eigh, lstsq

import cross_task as ct
from cross_task import eeg, ensure, private

PLAN = "abe88ea56f172e14a102382ac6f24f2422d5a658"
ARMS = (("unilateral", "imagery"), ("unilateral", "execution"),
        ("bilateral", "imagery"), ("bilateral", "execution"))


def strata(y, previous):
    ensure(y.ndim == 1 and y.shape == previous.shape and np.isin(y, (-1, 1)).all()
           and np.isin(previous, (-1, 0, 1)).all(), "Invalid instruction history")
    return {"first": previous == 0, "repeat": y == previous, "switch": y == -previous}


def balance(y, previous):
    weights = np.ones(len(y))
    total = np.count_nonzero(previous)
    counts = {}
    for key, mask in strata(y, previous).items():
        counts[key] = []
        for label in (-1, 1):
            cell = mask & (y == label)
            n = int(cell.sum())
            counts[key].append(n)
            if key != "first":
                ensure(n > 0, "Empty training transition")
                weights[cell] = total / (4*n)
    ensure(np.isclose(weights.sum(), len(y)), "Training mass changed")
    return weights, dict(counts=counts, effective=float(weights.sum()**2/(weights @ weights)))


def spatial(train, y, mass, test, independent=False):
    """Fit and project without accessing test labels or instructions."""
    ensure(train.shape == (len(y), 3, 10, 10) and y.shape == mass.shape and
           set(y) == {-1, 1} and np.all(mass > 0) and np.isfinite(mass).all(), "Bad inputs")
    if independent:
        # Recompute class sums, diagonalize via Cholesky, then solve an
        # augmented least squares problem with an explicit intercept.
        blocks = []
        for band in range(3):
            a, b = [.9*np.einsum("n,nij->ij", mass[y == c], train[y == c, band])
                    / mass[y == c].sum()+.01*np.eye(10) for c in (-1, 1)]
            w = np.linalg.inv(np.linalg.cholesky(a+b))
            basis = (w.T @ np.linalg.eigh(w @ a @ w.T)[1])[:, [0, 1, 8, 9]]
            v = np.einsum("ik,nij,jk->nk", basis, np.vstack((train[:, band], test[:, band])), basis)
            blocks.append(np.log10(np.maximum(v, 1e-12)))
        features = np.column_stack(blocks)
        x = features[:len(y)]
        center = (mass @ x)/mass.sum()
        scale = np.sqrt((mass @ ((x-center)**2))/mass.sum())
        scale[scale < 1e-10] = 1
        design = np.column_stack((np.ones(len(features)), (features-center)/scale))
        penalty = np.sqrt(10.)*np.eye(design.shape[1])[1:]
        coef = lstsq(np.vstack((np.sqrt(mass[:, None])*design[:len(y)], penalty)),
                     np.r_[np.sqrt(mass)*y, np.zeros(len(penalty))], lapack_driver="gelsd")[0]
        scores = design[len(y):] @ coef
    else:
        a, b = [.9*np.average(train[y == c], axis=0, weights=mass[y == c])+.01*np.eye(10)
                for c in (-1, 1)]
        basis = np.stack([eigh(l, l+r)[1][:, [0, 1, -2, -1]] for l, r in zip(a, b)])
        x = eeg.project(train, basis)
        center = np.average(x, axis=0, weights=mass)
        scale = np.sqrt(np.average((x-center)**2, axis=0, weights=mass))
        scale[scale < 1e-10] = 1
        z = (x-center)/scale
        intercept = np.average(y, weights=mass)
        coef = np.linalg.solve(z.T @ (z*mass[:, None])+10*np.eye(z.shape[1]),
                               z.T @ (mass*(y-intercept)))
        scores = (eeg.project(test, basis)-center) @ (coef/scale)+intercept
    ensure(np.isfinite(scores).all(), "Nonfinite scores")
    return np.where(scores >= 0, 1, -1)


def restrict(people, run, training):
    if run is None:
        return people
    return [[r for r in person if (r["run"] != run) == training] for person in people]


def evaluate(train, held, run, draws):
    train, held = restrict(train, run, True), restrict(held, run, False)
    y = eeg.column(train, "label")
    mass, info = balance(y, eeg.column(train, "sequence")[:, 0])
    x, test = (eeg.column(group, "spatial") for group in (train, held))
    ordinary = eeg.decode(x, y, test)
    fitted = spatial(x, y, mass, test)
    ensure(np.array_equal(ordinary, spatial(x, y, np.ones(len(y)), test)) and
           np.array_equal(fitted, spatial(x, y, mass, test, True)), "Numerical disagreement")
    truth = eeg.column(held, "label")
    cuts = np.cumsum(list(map(len, held)))[:-1]
    scores = []
    for pred in (ordinary, fitted):
        matrices = np.stack([eeg.mi.matrix(p, q) for p, q in zip(held, np.split(pred, cuts))])
        ensure((matrices.sum(axis=2) > 0).all(), "Missing test class")
        scores.append(eeg.accuracy(matrices))
    cells = {}
    for key, mask in strata(truth, eeg.column(held, "sequence")[:, 0]).items():
        cells[key] = ct.paired(truth[mask], ordinary[mask], fitted[mask])
    delta = scores[1]-scores[0]
    return dict(run=run, training=info, trials=len(truth), cells=cells,
                ordinary=float(scores[0].mean()), balanced=float(scores[1].mean()),
                interval=eeg.mi.interval(delta, draws), improved=int((delta > 1e-12).sum()),
                declined=int((delta < -1e-12).sum()))


def reference():
    path = Path(__file__).resolve().parents[1]/"web/lib/cross-task-evidence.mjs"
    return json.JSONDecoder().raw_decode(path.read_text().split("export const study = ")[1])[0]


def matches(a, b):
    if type(a) != type(b):
        return False
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(matches(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(matches(x, y) for x, y in zip(a, b))
    return abs(a-b) <= 1e-12 if isinstance(a, float) else a == b


def study(root, full=False):
    ref = reference()
    checks = ct.release(root)
    ensure(ct.version() == ref["reductionSha256"] and ct.source.PIN == ref["indexSha256"],
           "Unmatched reduction method or release")
    if full:
        ensure(matches(ct.study(root), ref), "Main study replay mismatch")
    results = {}
    for i, (task, mode) in enumerate(ARMS if full else ARMS[:1]):
        runs = ct.TASKS[task][mode]
        group, audit = ct.cohort(root, checks, runs)
        arm = ref["tasks"][task]
        ensure(all(arm["audits"][mode][k] == v for k, v in audit.items()), "Screening changed")
        keep = set(group)
        if i == 0:
            ct.original(group)
        else:
            other = "imagery" if mode == "execution" else "execution"
            keep &= set(ct.cohort(root, checks, ct.TASKS[task][other])[0])
        train, test = ct.split(group, keep)
        ensure((len(train), len(test)) == (arm["training"], arm["held"]), "Split changed")
        seed = 61220+i
        draws = np.random.default_rng(seed).integers(len(test), size=(ct.DRAWS, len(test)))
        rows = [evaluate(train, test, r, draws) for r in (None, *runs)]
        base = arm["targets"][mode]["routes"]["within"]["models"]["post"]
        total = np.sum(list(rows[0]["cells"].values()), axis=0)
        confusion = [[a+c, b+d] if j == 0 else [b+d, a+c] for j, (a,b,c,d) in enumerate(total)]
        ensure(np.array_equal(confusion, base["confusion"]) and
               abs(rows[0]["ordinary"]-base["mean"]) < 1e-12, "Ordinary fit changed")
        results.setdefault(task, {})[mode] = dict(seed=seed, training=len(train), held=len(test), rows=rows)
    return dict(schema="cerbro-history-balance-v1", protocol=PLAN, draws=ct.DRAWS,
                indexSha256=ct.source.PIN, reductionSha256=ct.version(), attribution=ref["attribution"],
                scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(), tasks=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--full", action="store_true", help="Require main replay and evaluate all four arms")
    args = parser.parse_args()
    print(json.dumps(study(private(args.cache), args.full), sort_keys=True, allow_nan=False))
