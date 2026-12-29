"""Paired contrasts in the frozen cross-center study. All matrices stay in memory."""
from itertools import combinations

import numpy as np

from connectome_study import weights
from physionet_fetch import ensure

BOOTSTRAP = 10_000
PERMUTATIONS = 19_999
BOOTSTRAP_SEED = 3905113
PERMUTATION_SEED = 3905114
TIE = 1e-12


def project(scans, n):
    """Each observation has [alpha EEG, fMRI] along its second axis."""
    ensure(isinstance(n, int) and 6 <= n <= 256 and n % 2 == 0 and
           scans.ndim == 3 and len(scans) > 0 and scans.shape[1:] == (2, n*(n-1)//2)
           and np.isfinite(scans).all(), "Invalid maps for projection")
    i, j = np.triu_indices(n, 1)
    kind = np.select([j < n//2, i >= n//2, j-i == n//2], [0, 1, 2], default=3)
    design = np.column_stack((np.eye(4)[kind], np.eye(n)[i]+np.eye(n)[j]))
    observations = scans.reshape(-1, scans.shape[-1]).T
    fit, _, rank, _ = np.linalg.lstsq(design, observations, rcond=1e-12)
    residual = observations - design @ fit
    ensure(rank == n+2 and np.max(abs(design.T @ residual)) < 2e-9,
           "Incorrect or nonorthogonal projection")
    return residual.T.reshape(scans.shape)


def pair_terms(people):
    """Rows are unordered pairs. Columns are mean EEG², fMRI² and EEG × fMRI differences."""
    ensure(people.ndim == 3 and len(people) >= 2 and people.shape[1] == 2
           and people.shape[2] > 0 and np.isfinite(people).all(), "Invalid paired observations")
    terms = []
    for i, j in combinations(range(len(people)), 2):
        x, y = people[i]-people[j]
        terms.append((x @ x, y @ y, x @ y))
    return np.asarray(terms, dtype=float)/people.shape[-1]


def slopes(moments):
    """Direct exclusion prevents even round-off dependence on the held sample."""
    ensure(moments.ndim >= 2 and moments.shape[-1] == 3 and moments.shape[-2] >= 2
           and np.isfinite(moments).all() and np.all(moments[..., :2] > 0),
           "Degenerate fold moments")
    result = []
    for held in range(moments.shape[-2]):
        train = np.delete(moments, held, axis=-2).sum(axis=-2)
        result.append(train[..., 2]/train[..., 0])
    return np.stack(result, axis=-1)


def losses(moments, beta, swap=False):
    """Return [matched MSE, zero MSE, disjoint-person or swapped-session MSE]."""
    a, b, c = np.moveaxis(moments, -1, 0)
    noise = b + beta**2*a
    signal = 2*beta*c
    values = np.stack((noise-signal, b, noise+signal if swap else noise), axis=-1)
    ensure(np.isfinite(values).all() and np.all(values >= -1e-12*b[..., None]),
           "Invalid contrast errors")
    return np.maximum(values, 0.0)


def gains(values):
    ensure(values.shape[-1] == 3 and np.all(np.isfinite(values)) and np.all(values >= 0)
           and np.all(values[..., 1:] > 0), "Undefined relative gain")
    return 1-values[..., :1]/values[..., 1:]


def check_close(a, b):
    ensure(np.allclose(a, b, rtol=2e-11, atol=1e-13), "Contrast cross-check failed")


def direct_mse(people, beta):
    """Direct scoring, independent of A, B and C or their quadratic expansion."""
    errors = []
    for i, j in combinations(range(len(people)), 2):
        x, y = people[i]-people[j]
        errors.append([np.mean((y-beta*x)**2), np.mean(y**2), np.mean((y+beta*x)**2)])
    return np.mean(errors, axis=0)


def kernel_mse(groups, held):
    """Original alpha-only linear kernel with exactly this study's adjusted maps."""
    train = np.concatenate([group for k, group in enumerate(groups) if k != held])
    test = groups[held]
    predicted = weights(train[:, 0], test[:, 0]) @ train[:, 1]
    errors = predicted-test[:, 1]
    return float(np.mean([np.mean((errors[i]-errors[j])**2)
                          for i, j in combinations(range(len(test)), 2)]))


def summary(values, *, swap=False, kernel=None):
    relative = gains(values)
    other = "Swap" if swap else "Mismatch"
    row = {"mse": float(values[0]), "zeroMse": float(values[1]),
           other.lower()+"Mse": float(values[2]), "gain": float(relative[0]),
           "gainVs"+other: float(relative[1])}
    if kernel is not None:
        row.update(kernelMse=float(kernel), kernelGain=float(1-kernel/values[1]))
    return row


def between(groups, names, *, kernel=False):
    names = tuple(names)
    ensure(len(names) == len(groups) == len(set(names)) and len(groups) >= 2
           and all(len(g) >= 4 for g in groups), "Disjoint comparison needs four distinct people")
    terms = [pair_terms(group) for group in groups]
    point = np.stack([t.mean(axis=0) for t in terms])
    beta = slopes(point)
    scored = losses(point, beta)
    comparisons = [kernel_mse(groups, i) for i in range(len(groups))] if kernel else None
    rows = {}
    for i, group in enumerate(groups):
        direct = direct_mse(group, beta[i])
        # Averaging both orientations cancels the signal term, giving the disjoint mean.
        check_close(scored[i], [direct[0], direct[1], (direct[0]+direct[2])/2])
        rows[names[i]] = dict(slope=float(beta[i]), **summary(
            scored[i], kernel=comparisons[i] if kernel else None))
    pooled = summary(scored.mean(axis=0), kernel=np.mean(comparisons) if kernel else None)
    return dict(centers=rows, pooled=pooled), terms


def multiplicities(sizes, draws=BOOTSTRAP):
    """Site-major, independent participant bootstrap. Keep the same blocks across atlases."""
    ensure(draws > 0 and len(sizes) >= 2 and all(n >= 4 for n in sizes),
           "Invalid resampling design")
    rng = np.random.Generator(np.random.PCG64(BOOTSTRAP_SEED))
    counts = []
    for n in sizes:
        picks = rng.integers(n, size=(draws, n))
        invalid = np.all(picks == picks[:, :1], axis=1)
        while np.any(invalid):
            picks[invalid] = rng.integers(n, size=(int(invalid.sum()), n))
            invalid = np.all(picks == picks[:, :1], axis=1)
        block = np.zeros((draws, n), dtype=np.int64)
        np.add.at(block, (np.arange(draws)[:, None], picks), 1)
        counts.append(block)
    return counts


def weighted_terms(terms, counts):
    """Product weights omit every self-pair, including duplicate copies of one person."""
    ensure(counts.ndim == 2 and counts.dtype.kind in "iu" and np.all(counts >= 0)
           and len(counts) > 0 and np.all(counts.sum(axis=1) == counts.shape[1]),
           "Invalid bootstrap multiplicities")
    i, j = np.triu_indices(counts.shape[1], 1)
    ensure(terms.shape == (len(i), 3), "Incompatible pair moments")
    out = np.empty((len(counts), 3))
    for start in range(0, len(counts), 512):
        batch = counts[start:start+512]
        w = batch[:, i]*batch[:, j]
        total = w.sum(axis=1, keepdims=True)
        ensure(np.all(total > 0), "No distinct participants")
        out[start:start+len(batch)] = (w @ terms)/total
    return out


def centered_terms(people, counts):
    """Independent weighted covariance identity for checking participant resampling."""
    w = counts.astype(float)/counts.sum()
    centered = people - np.einsum("i,ijk->jk", w, people)
    covariance = np.einsum("i,ijk,ilk->jl", w, centered, centered)/people.shape[-1]
    return 2*np.array([covariance[0, 0], covariance[1, 1], covariance[0, 1]])/(1-w @ w)


def interval(values):
    ensure(len(values) > 0 and np.isfinite(values).all(), "Invalid reference distribution")
    return np.quantile(values, [0.025, 0.975], method="linear").tolist()


def bootstrap(groups, terms, within_terms, counts, repeat):
    all_sites = []
    for group, block, visits in zip(groups, terms, counts, strict=True):
        sampled = weighted_terms(block, visits)
        for k in range(min(5, len(visits))):
            check_close(sampled[k], centered_terms(group, visits[k]))
        all_sites.append(sampled)
    moments = np.stack(all_sites, axis=1)
    beta = slopes(moments)
    overall = gains(losses(moments, beta).mean(axis=1))
    repeated = counts[repeat] @ within_terms / len(within_terms)
    within = gains(losses(repeated, beta[:, repeat], swap=True))
    return (dict(gain95=interval(overall[:, 0]), gainVsMismatch95=interval(overall[:, 1])),
            dict(gain95=interval(within[:, 0]), gainVsSwap95=interval(within[:, 1])))


def assignments(rng, sessions, draws):
    """Rows hold source indices at each target position within release strata."""
    sessions = np.asarray(sessions)
    ensure(sessions.ndim == 1 and sessions.dtype.kind in "iu" and np.all(sessions > 0)
           and len(sessions) >= 4 and draws > 0, "Invalid permutation strata")
    order = np.tile(np.arange(len(sessions)), (draws, 1))
    for size in np.unique(sessions):
        ids = np.flatnonzero(sessions == size)
        order[:, ids] = rng.permuted(order[:, ids], axis=1)
    return order


def permutation_moments(group, order):
    n = len(group)
    x, y = (group-group.mean(axis=0)).transpose(1, 0, 2)
    gram = x @ y.T/group.shape[-1]
    observed = centered_terms(group, np.ones(n))
    moments = np.tile(observed, (len(order), 1))
    moments[:, 2] = gram[order, np.arange(n)].sum(axis=1)*2/(n-1)
    for k in range(min(3, len(order))):
        permuted = group.copy()
        permuted[:, 0] = group[order[k], 0]
        check_close(moments[k], pair_terms(permuted).mean(axis=0))
    return moments


def identity_check(groups, sizes, observed, draws=PERMUTATIONS):
    rng = np.random.Generator(np.random.PCG64(PERMUTATION_SEED))
    moments = []
    for group, sessions in zip(groups, sizes, strict=True):
        ensure(len(sessions) == len(group), "Missing session strata")
        order = assignments(rng, sessions, draws)
        moments.append(permutation_moments(group, order))
    values = np.stack(moments, axis=1)
    null = gains(losses(values, slopes(values)).mean(axis=1))[:, 0]
    extreme = int(np.count_nonzero(null >= observed-TIE))
    return dict(seed=PERMUTATION_SEED, draws=draws, extreme=extreme,
                tieTolerance=TIE, tail=(extreme+1)/(draws+1), gain95=interval(null))


def analyze(scans, n, sizes, repeat_site, counts, *, primary, permutations=PERMUTATIONS):
    """Release order within site, participant and session. Only aggregates are returned."""
    names = list(sizes)
    ensure(repeat_site in names and len(names) == len(counts)
           and all(len(sizes[name]) == draws.shape[1] for name, draws in zip(names, counts))
           and all((k >= 2 if name == repeat_site else k == 1)
                   for name in names for k in sizes[name])
           and sum(map(sum, sizes.values())) == len(scans), "Invalid session structure")
    repeat = names.index(repeat_site)
    adjusted = project(scans, n)
    raw, groups, first, repeated = [], [], [], []
    offset = 0
    for name, sessions in sizes.items():
        people, unadjusted, initial = [], [], []
        for k in sessions:
            block = adjusted[offset:offset+k]
            if name == repeat_site:
                repeated.append(block)
            people.append(block.mean(axis=0))
            initial.append(block[0])
            unadjusted.append(scans[offset:offset+k].mean(axis=0))
            offset += k
        groups.append(np.stack(people))
        raw.append(np.stack(unadjusted))
        first.append(np.stack(initial))

    main, terms = between(groups, names, kernel=True)
    beta = main["centers"][repeat_site]["slope"]
    within_terms = np.stack([pair_terms(g).mean(axis=0) for g in repeated])
    within = losses(within_terms, beta, swap=True)
    check_close(within, np.stack([direct_mse(g, beta) for g in repeated]))
    change = summary(within.mean(axis=0), swap=True)
    pooled_ci, within_ci = bootstrap(groups, terms, within_terms, counts, repeat)
    main["pooled"].update(pooled_ci)
    change.update(within_ci)
    if primary:
        main["identityCheck"] = identity_check(groups, sizes.values(), main["pooled"]["gain"],
                                               draws=permutations)
    return dict(regions=n, edges=n*(n-1)//2, adjusted=main, withinPerson=change,
                raw=between(raw, names)[0], firstSession=between(first, names)[0])
