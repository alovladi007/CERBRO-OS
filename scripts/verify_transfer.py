"""Independent numerical checks on verified local inputs. No saved fits."""
import argparse
from pathlib import Path

import numpy as np
from scipy.signal import periodogram
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler

import eeg_transfer as eeg
from physionet_fetch import private, ensure
import connectome_study as fc


def independent_features(samples):
    n = samples.shape[1]
    frequencies, power = periodogram(eeg.local(samples), fs=n/2, window="hann")
    signal = samples - samples.mean(axis=0, keepdims=True)
    phase = np.exp((-2j * np.pi / n) * np.outer(np.arange(n), np.arange(60)))
    coefficients = ((signal - signal.mean(axis=1, keepdims=True))*np.hanning(n+1)[:-1]) @ phase
    contrasts, covs = [], []
    for low, high in eeg.mi.BANDS:
        bins = (frequencies >= low) & (frequencies < high)
        log = np.log10(np.maximum(power[:, bins].sum(axis=1)/2, 1e-12))
        contrasts.append(log[0]-log[1])
        z = coefficients[:, 2*low:2*high]
        matrix = z.real @ z.real.T + z.imag @ z.imag.T
        covs.append(matrix / np.trace(matrix))
    return np.array(contrasts), np.array(covs)


def independent_decode(x, y, held):
    if x.ndim == 4:
        features = []
        for band in range(3):
            a, b = [.9*x[y == k, band].mean(axis=0) + .01*np.eye(10) for k in (-1, 1)]
            # Whiten the sum, then solve an ordinary symmetric problem.
            w = np.linalg.inv(np.linalg.cholesky(a+b))
            eig, vectors = np.linalg.eigh(w @ a @ w.T)
            basis = (w.T @ vectors)[:, [0, 1, 8, 9]]
            covs = np.concatenate((x[:, band], held[:, band]))
            var = np.einsum("ik,nij,jk->nk", basis, covs, basis)
            features.append(np.log10(np.maximum(var, 1e-12)))
        z = np.column_stack(features)
        x, held = z[:len(x)], z[len(x):]
    scale = StandardScaler().fit(x)
    model = Ridge(alpha=10., solver="svd").fit(scale.transform(x), y)
    return np.where(model.predict(scale.transform(held)) >= 0, 1, -1)


def check_decisions(train, held, keys):
    y = eeg.column(train, "label")
    count = 0
    for k in keys:
        x, t = eeg.column(train, k), eeg.column(held, k)
        a, b = independent_decode(x, y, t), eeg.decode(x, y, t)
        ensure(np.array_equal(a, b), "Disagreement in independent classifier")
        count += len(a)
    return count


def check_pairing(root):
    groups, data, y, _ = fc.cohort(private(root), "desikan", "full")
    x = data["cohi"].reshape(len(y), -1)
    parts = fc.folds(groups, x, y)
    for a, b, w, scores in parts:
        z = StandardScaler().fit(x[a])
        model = Ridge(alpha=float(x.shape[1]), solver="cholesky").fit(z.transform(x[a]), y[a])
        prediction = model.predict(z.transform(x[b]))
        np.testing.assert_allclose(prediction, w @ y[a], atol=1e-10, rtol=0)
        wrong = np.array([np.mean((y[j]-np.delete(prediction, i, axis=0))**2) for i, j in enumerate(b)])
        np.testing.assert_allclose(wrong, scores[:, 2], atol=1e-10, rtol=0)
    rng = np.random.default_rng(155)
    orders = np.tile(np.arange(len(y)), (8, 1))
    for _, b, _, _ in parts:
        orders[:, b] = rng.permuted(orders[:, b], axis=1)
    fast = fc.permuted_losses(parts, y, orders)
    slow = [fc.describe(fc.folds(groups, x, y[idx]))["overall"]["mse"] for idx in orders]
    np.testing.assert_allclose(fast, slow, rtol=0, atol=1e-12)


def check(root, target, connect):
    train, held = eeg.physionet(private(root))
    days, _ = eeg.graz(private(target))
    checks = check_decisions(train, held + days["T"] + days["E"], eeg.FEATURES)
    for a, b in zip(days["T"], days["E"]):
        checks += check_decisions([a], [b], (*eeg.FEATURES, "eye"))
    print(checks, "ridge decisions matched independent SVD and Cholesky checks")
    check_pairing(connect)
    print("Four centers and eight explicit permutation refits matched")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for k in ("source", "graz", "connect"):
        parser.add_argument(k, type=Path)
    args = parser.parse_args()
    check(args.source, args.graz, args.connect)
