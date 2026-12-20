"""Cross-check the secondary dataset and paired controls without exporting rows."""
import argparse
from collections import Counter
from pathlib import Path

import numpy as np

import cho_study as cho
from verify_transfer import independent_features, check_decisions
from physionet_fetch import ensure, private


def verify(source, root):
    train, _ = cho.eeg.physionet(private(source))
    people, audit = cho.cohort(private(root))
    checked = check_decisions(train, people, cho.KEYS)
    for i, person in enumerate(people):
        checked += check_decisions(people[:i]+people[i+1:], [person], ("muscle", "musclePre"))
    count = 0
    for name, meta in cho.cho_fetch.manifest().items():
        data = cho.cho_fetch.read_cache(root, name, meta)
        rows = cho.trials(data, Counter())
        for side, y in (("left", -1), ("right", 1)):
            by_side = [row for row in rows if row["label"] == y]
            signal = data[side][:10].astype(float).reshape(10, -1, 3584) / 32.
            initial = signal[:, :, :1024]
            response = signal[:, :, 1408:2432]
            accepted = np.ones(signal.shape[1], dtype=bool)
            for key in ("voltage", "mi"):
                accepted[data[side+"_"+key]] = False
            for window in (initial, response):
                edges = window.reshape(2, 5, -1, 1024)
                span = np.ptp(edges[:, 0] - edges[:, 1:].mean(axis=1), axis=2)
                accepted &= ((span >= 1-1e-9) & (span <= 300+1e-9)).all(axis=0)
            ensure(accepted.sum() == len(by_side), "Epoch screen mismatch")
            if by_side:
                first = np.flatnonzero(accepted)[0]
                for field, cov, window in (("pre", "earlySpatial", initial), ("post", "spatial", response)):
                    expected, matrix = independent_features(window[:, first])
                    np.testing.assert_allclose(by_side[0][field], expected, atol=1e-10)
                    np.testing.assert_allclose(by_side[0][cov], matrix, atol=1e-10)
                    count += 1
    print(checked, "model decisions and", count, "window transforms verified")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phys", type=Path)
    parser.add_argument("cho", type=Path)
    args = parser.parse_args()
    verify(args.phys, args.cho)
