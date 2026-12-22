"""Resume Sleep Cassette fits in a private directory on memory-limited hosts.

Run sleep_study.py --resume on the same directory for independent validation
of the input fingerprint, all complete caches and the final group metrics.
"""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import sys
import tempfile

import numpy as np
import sklearn

import sleep_study as study
from sleep_study import cassette, ensure, private

BATCH = 5
TREES = 150


def files_and_lengths(root):
    index = root/"index"
    ensure(index.is_file() and not index.is_symlink() and index.stat().st_size < 100000, "Invalid index")
    pairs = cassette.inventory(index.read_bytes())
    ids = study.partition(pairs)
    h = sha256()
    files = []
    for key, spec in pairs.items():
        path = cassette.cache_path(root, spec)
        ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 2000000, "Unsafe cache")
        with np.load(path, allow_pickle=False) as row:
            for field in ("x", "y", "progress", "window", "audit"):
                a = np.ascontiguousarray(row[field])
                h.update(f"{field}|{a.shape}|{a.dtype.str}|".encode())
                h.update(a.tobytes())
            files.append((path, ids[key] % 5, len(row["y"])))
    ensure(h.hexdigest() == study.LOCK.read_text().strip(), "Feature cache drift")
    return files


def design(files, fold, method):
    """Read only the current model's design. Retain the reference row order."""
    n = sum(m for _, f, m in files if f == fold)
    features = {"eeg": 24, "eog": 12, "combined": 36, "progress": 1}[method]
    nx = sum(m for _, _, m in files)-n
    train = np.empty((nx, features), np.float32)
    y = np.empty(nx, np.int8)
    test = np.empty((n, features), np.float32)
    i = j = 0
    for path, f, m in files:
        with np.load(path, allow_pickle=False) as row:
            a = study.columns(row["x"], row["progress"])[method]
            if f == fold:
                test[j:j+m] = a
                j += m
            else:
                train[i:i+m] = a
                y[i:i+m] = row["y"]
                i += m
    ensure(i == nx and j == n and set(y) == set(range(5)), "Training design mismatch")
    return train, y, test


def digest(key, part, total):
    return sha256(f"{key}|{part}|".encode()+total.tobytes()).hexdigest()


def write_state(file, key, part, total):
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False) as tmp:
        np.savez(tmp, key=key, part=part, total=total, checksum=digest(key, part, total))
    try:
        os.replace(tmp.name, file)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def forest(train, labels, test, file, key, save=write_state, *, tree_workers=1):
    ensure(type(tree_workers) is int and 1 <= tree_workers <= BATCH, "Invalid parallelism")
    rng = np.random.RandomState(817)
    total = np.zeros((len(test), 5))
    part = 0
    if file.exists():
        ensure(file.is_file() and not file.is_symlink() and file.stat().st_size < total.nbytes+65536,
               "Invalid accumulator")
        with np.load(file, allow_pickle=False) as state:
            part = int(state["part"])
            ensure(str(state["key"]) == key and 0 < part <= TREES and part % BATCH == 0,
                   "Accumulator metadata changed")
            total = state["total"]
            ensure(total.shape == (len(test), 5) and total.dtype == np.float64 and
                   str(state["checksum"]) == digest(key, part, total), "Accumulator drift")
            ensure(np.isfinite(total).all() and (total >= 0).all(), "Invalid class sums")
            np.testing.assert_allclose(total.sum(axis=1), part, rtol=1e-12)
        # Each estimator consumes one signed 32-bit seed in scikit-learn 1.8.
        rng.randint(np.iinfo(np.int32).max, size=part)
    for start in range(part, TREES, BATCH):
        # Only fitting is parallel. Seeds and probability accumulation stay in tree order.
        model = study.classifier(BATCH, rng).set_params(n_jobs=tree_workers).fit(train, labels)
        np.testing.assert_array_equal(model.classes_, np.arange(5))
        for tree in model.estimators_:
            total += tree.predict_proba(test)
        del model
        save(file, key, start+BATCH, total)
    return total/TREES


def version():
    return sha256(Path(study.__file__).read_bytes()+Path(cassette.__file__).read_bytes()+
                  study.LOCK.read_bytes()+sklearn.__version__.encode()+np.__version__.encode()).hexdigest()


def run(root):
    root = private(root)
    ensure(sklearn.__version__ == "1.8.0", "Use the pinned scikit-learn release")
    files = files_and_lengths(root)
    prefix = version()
    for fold in range(5):
        for method in study.METHODS:
            path = root/f"{prefix}-{fold}-{method}.pred"
            partial = path.with_suffix(".partial.npz")
            if path.exists():
                n = sum(m for _, f, m in files if f == fold)
                study.predict(None, None, range(n), path)
                partial.unlink(missing_ok=True)
                continue
            print(f"Fitting fold {fold+1} {method}", file=sys.stderr, flush=True)
            post = forest(*design(files, fold, method), partial, path.name)
            data = np.argmax(post, axis=1).astype(np.int8).tobytes()
            with tempfile.NamedTemporaryFile(dir=root, delete=False) as tmp:
                tmp.write(sha256(data).digest()+data)
            try:
                os.link(tmp.name, path)
            finally:
                os.unlink(tmp.name)
            partial.unlink(missing_ok=True)
    print("All 20 fits ready for sleep_study.py --resume", file=sys.stderr)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    run(parser.parse_args().root)
