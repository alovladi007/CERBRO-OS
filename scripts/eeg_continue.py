"""Bound a resumable CPU training block to a number of new epochs, with one cooperating writer."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

import eeg_fit_audit as fits
import eeg_fold_audit as folds
import eeg_recovery as recovery
import eeg_training_cache as cache
from physionet_fetch import ensure, private


@contextmanager
def lease(root):
    """Nonblocking local POSIX lock on the directory inode. No persistent lock file."""
    import fcntl
    descriptor = os.open(private(root), os.O_RDONLY | os.O_DIRECTORY)
    try:
        try:
            fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise RuntimeError("Another training block holds the directory") from exc
        yield
    finally:
        os.close(descriptor)


def fold_order(priority):
    ensure(all(type(i) is int and 1 <= i <= 5 for i in priority)
           and len(set(priority)) == len(priority), "Use distinct folds 1 through 5")
    return [*priority, *(i for i in range(1, 6) if i not in priority)]


def pending(root, arrays, audit, priority=()):
    tags = recovery.tags(arrays)
    tasks = []
    for seed in range(6100, 6150):
        names = {window: root / f"{window}-{seed}.npz" for window in fits.WINDOWS}
        absent = [k for k, p in names.items() if not p.exists()]
        for window in absent:
            partial = names[window].with_suffix(".epoch.npz")
            saved = 0
            tag = dict(tags[window], seed=seed)
            if partial.exists() or partial.is_symlink():
                saved, _ = recovery.partial(recovery.read(partial), tag)
            # Complete interrupted work first. Next, complete pairs before opening new pairs.
            tasks.append((-saved, len(absent), seed, window, partial, tag))
    ensure(len(tasks) == 100-sum(audit["verified"].values()), "Inventory changed during planning")
    order = fold_order(priority)
    return sorted(tasks, key=lambda t: (*t[:2], order.index(1+(t[2]-6100)//10),
                                        t[2], fits.WINDOWS.index(t[3])))


class PauseAfterEpoch(Exception):
    pass


def train_block(root, arrays, tasks, budget, encoder, resume, replay, deadline=None):
    """Retain the original 40-epoch target, including on a short block."""
    ensure(type(budget) is int and 1 <= budget <= 4000, "Invalid epoch budget")
    ensure(encoder.identity() == fits.identity(), "CPU training configuration changed")
    tensor = encoder.torch.from_numpy
    x = {key: tensor(arrays[key]) for key in fits.WINDOWS}
    y, ids = tensor(arrays["y"]), tensor(arrays["ids"])
    spent = 0

    def exhausted():
        return spent == budget or (deadline is not None and monotonic() >= deadline)

    for negative, _, seed, window, partial, tag in tasks:
        if exhausted():
            break
        complete = encoder.checkpoint(root, window, seed)
        ensure(not complete.exists() and not complete.is_symlink(), "A competing fit appeared")
        last = -negative
        if last:
            ensure(recovery.partial(recovery.read(partial), tag)[0] == last, "Epoch changed")
        else:
            ensure(not partial.exists() and not partial.is_symlink(), "A competing epoch appeared")

        def checkpoint(path, identity, epoch, *state):
            nonlocal spent, last
            ensure(path == partial and epoch == last+1 and epoch <= 40, "Out-of-order epoch")
            ensure(json.loads(identity) == tag, "Training snapshot identity changed")
            resume.save(path, identity, epoch, *state)
            last = epoch
            spent += 1
            if exhausted() and epoch < 40:
                raise PauseAfterEpoch()

        try:
            state, chosen, loss = resume.fit(x[window], y, ids, seed, window, partial, writer=checkpoint)
        except PauseAfterEpoch:
            ensure(recovery.partial(recovery.read(partial), tag)[0] == last, "Interrupted epoch mismatch")
            break
        ensure(last == 40 and recovery.partial(recovery.read(partial), tag)[0] == 40,
               "Cannot finalize a short run")
        meta = dict(seed=seed, window=window, identity=encoder.identity(), epoch=chosen,
                    validation=loss, digest=encoder.digest_state(state))
        # Check the selected state in memory before creating a final checkpoint.
        model = encoder.network()
        model.load_state_dict({k:tensor(v) for k, v in state.items()}, strict=True)
        replay.replay_one(model, meta, arrays)
        # An interrupted replay must never leave an unverified final file in the inventory.
        with TemporaryDirectory(dir=root) as stage:
            path = Path(stage)/complete.name
            encoder.write(path, state, meta)
            fits.check(path, window, seed, fits.identity())
            restored, metadata = encoder.restore(path)
            replay.replay_one(restored, metadata, arrays)
            os.link(path, complete)
        partial.unlink()
    return spent


def execute(training, output, epochs=0, *, priority=(), seconds=None):
    ensure(type(epochs) is int and 0 <= epochs <= 4000, "Use 0 to 4000 epochs")
    ensure(seconds is None or (type(seconds) is int and seconds > 0), "Use positive seconds")
    order = fold_order(priority)
    deadline = None if seconds is None else monotonic()+seconds
    root = private(output)
    with lease(root):
        # Verify fold counters and both class distributions before calculating work.
        folds.audit(training, root)
        before = recovery.collect([root], training)
        if not epochs or before["completed"]["complete"]:
            return before
        arrays = cache.load(training, mapped=True)
        tasks = pending(root, arrays, before["completed"], order)
        import eeg_encoder as encoder
        import eeg_encoder_resume as resume
        import eeg_validation_replay as replay
        encoder.setup()
        spent = train_block(root, arrays, tasks, epochs, encoder, resume, replay, deadline)
        after = recovery.collect([root], training)
        ensure(before["remainingEpochs"] - after["remainingEpochs"] == spent,
               "Epoch inventory changed during training")
        return after


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training", type=Path, help="Pinned numeric training cache")
    parser.add_argument("output", type=Path, help="Existing private local directory")
    parser.add_argument("--epochs", type=int, default=0, help="New epochs to run. Zero checks only.")
    parser.add_argument("--first-fold", action="append", type=int, default=[],
                        help="Prioritize a fold (1 to 5) for untouched fits. Repeat in order.")
    parser.add_argument("--seconds", type=int, help="Also stop at the first epoch boundary after this time.")
    args = parser.parse_args()
    report = execute(args.training, args.output, args.epochs, priority=args.first_fold, seconds=args.seconds)
    print(json.dumps(report, allow_nan=False, sort_keys=True, indent=2))
    raise SystemExit(0 if report["completed"]["complete"] else 1)
