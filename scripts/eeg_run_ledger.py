"""Create an operator-only, reproducible inventory of the 100 frozen encoder slots."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

import eeg_continue as runner
from physionet_fetch import ensure, private

fits = runner.fits


def inventory(root, training):
    folds = runner.folds.audit(training, root)
    before = runner.recovery.collect([root], training)
    pending = runner.pending(root, runner.cache.load(training, mapped=True), before["completed"])
    left = {(seed, window): -saved for saved, _, seed, window, _, _ in pending}
    slots = []
    for seed in range(6100, 6150):
        for window in fits.WINDOWS:
            epoch = left.get((seed, window))
            complete = epoch is None
            suffix = ".npz" if complete else ".epoch.npz"
            path = root/f"{window}-{seed}{suffix}"
            state = "complete" if complete else "partial" if epoch else "missing"
            digest = sha256(runner.recovery.read(path)).hexdigest() if complete or epoch else None
            slots.append(dict(seed=seed, window=window, fold=1+(seed-6100)//10,
                              status=state, epochs=40 if complete else epoch, fileSha256=digest))
    ensure(sum(40-s["epochs"] for s in slots) == before["remainingEpochs"], "Accounting mismatch")
    ensure(before == runner.recovery.collect([root], training), "Changed inventory")
    return dict(schema="cerbro-private-encoder-ledger-v1", trainingSha256=runner.cache.PIN,
                identity=fits.identity(), slots=slots, folds=folds["rows"], recovery=before)


def publish(root, name, data):
    # Never replace a prior inventory, including a dangling link.
    with NamedTemporaryFile(dir=root, delete=False) as stream:
        temp = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
            os.link(temp, root/name)
        finally:
            temp.unlink(missing_ok=True)


def snapshot(root, training):
    root = private(root)
    with runner.lease(root):
        result = inventory(root, training)
        ensure(result == inventory(root, training), "Snapshots disagree")
        data = json.dumps(result, allow_nan=False, sort_keys=True, separators=(",", ":")).encode()
        digest = sha256(data).hexdigest()
        name = "inventory-"+digest+".json"
        path = root/name
        if not path.exists() and not path.is_symlink():
            publish(root, name, data)
        ensure(runner.recovery.read(path) == data, "Stored ledger is inconsistent")
        report = result["recovery"]
        return dict(schema="cerbro-run-status-v1", ledgerSha256=digest,
                    completeFits=sum(report["completed"]["verified"].values()),
                    completePairs=sum(report["completed"]["pairedByFold"]),
                    partialFits=report["partialFits"], missingFits=report["absentFits"],
                    remainingEpochs=report["remainingEpochs"])


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training", type=Path)
    parser.add_argument("checkpoints", type=Path)
    args = parser.parse_args()
    try:
        report = snapshot(args.checkpoints, args.training)
    except Exception:
        sys.exit("Ledger unavailable. Check the verified training cache, snapshot integrity and writer lock.")
    print(json.dumps(report, sort_keys=True))
    sys.exit(0 if report["completePairs"] == 50 else 2)
