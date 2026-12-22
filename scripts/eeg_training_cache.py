"""Stage or verify the fixed imagery training split independently of the PyTorch runtime."""
import argparse
from collections import Counter
from hashlib import sha256
import os
from pathlib import Path
import tempfile
from struct import unpack
from zipfile import ZIP_STORED, ZipFile

import numpy as np

import physionet_fetch as source
from physionet_fetch import ensure, private
from packed_imagery import recording

# Aggregate commitment to the ordered arrays, independent of the NPZ wrapper.
PIN = "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf"
SHAPES = {"pre": ((2692, 1, 10, 320), "<f4"), "post": ((2692, 1, 10, 320), "<f4"),
          "y": ((2692,), "<f4"), "ids": ((2692,), "<i8")}


def digest(arrays):
    ensure(set(arrays) == set(SHAPES), "Unexpected training fields")
    h = sha256()
    for key, (shape, dtype) in SHAPES.items():
        a = arrays[key]
        ensure(a.dtype.str == dtype and a.shape == shape and a.flags.c_contiguous, "Invalid training array")
        h.update(f"{key}|{a.shape}|{a.dtype.str}|".encode())
        h.update(memoryview(a).cast("B"))
    return h.hexdigest()


def mapped_arrays(stream, archive):
    """Map np.savez members privately. The operating system may reclaim clean pages."""
    arrays = {}
    for key, (shape, dtype) in SHAPES.items():
        member = archive.getinfo(key+".npy")
        ensure(member.compress_type == ZIP_STORED, "Expected uncompressed training cache")
        # ZIP local header lengths can differ from the central directory (e.g. ZIP64).
        stream.seek(member.header_offset)
        signature, name_size, extra_size = unpack("<4s22xHH", stream.read(30))
        ensure(signature == b"PK\x03\x04", "Invalid ZIP header")
        start = stream.tell() + name_size + extra_size
        with archive.open(member) as array:
            ensure(np.lib.format.read_magic(array) == (1, 0), "Expected NumPy v1 header")
            dims, fortran, kind = np.lib.format.read_array_header_1_0(array)
            header_size = array.tell()
        ensure(dims == shape and not fortran and kind == np.dtype(dtype) and
               member.file_size == header_size + int(np.prod(shape))*kind.itemsize,
               "Unexpected training member")
        arrays[key] = np.memmap(stream, mode="c", dtype=kind, shape=dims, offset=start+header_size)
    return arrays


def load(path, *, mapped=False):
    private(path.parent)
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 70000000,
           "Invalid training cache")
    with path.open("rb") as f:
        with ZipFile(f) as z:
            members = z.infolist()
            ensure(sorted(i.filename for i in members) == sorted(k+".npy" for k in SHAPES)
                   and sum(i.file_size for i in members) < 70000000, "Invalid cache members")
            if mapped:
                arrays = mapped_arrays(f, z)
        if not mapped:
            f.seek(0)
            with np.load(f, allow_pickle=False) as z:
                arrays = dict(z)
    ensure(digest(arrays) == PIN, "Training tensors changed")
    return arrays


def normalize(window):
    """Independent 160 Hz source implementation. No resampling is needed here."""
    ensure(window.shape == (10, 320) and np.isfinite(window).all(), "Invalid source window")
    x = window.astype(np.float64)
    x -= x.mean(axis=0)
    x -= x.mean(axis=1, keepdims=True)
    rms = np.sqrt(np.mean(x*x))
    ensure(np.isfinite(rms) and rms > 1e-10, "Invalid source amplitude")
    return np.clip(x/rms, -8, 8).astype("<f4")


def training_groups(root):
    import eeg_transfer as transfer
    from eeg_transfer import baseline, mi

    root = private(root)
    checks = source.inventory(source.verified(root/source.INDEX, source.PIN), imagery=True)
    for subject in sorted(baseline.TRAIN, key=baseline.rank):
        rows = []
        for run in mi.RUNS:
            name = f"{subject}R{run:02}.edf"
            raw = recording(root/name, checks[name])
            parsed = mi.read(raw)
            if parsed is None:
                continue
            signals, events = parsed
            x = transfer.electrodes(raw)
            ensure(np.array_equal(transfer.local(x), signals), "Montage mismatch")
            triggers = [at for at, _, code in events if code != "T0"]
            for row in mi.trials(signals, events, run, Counter()):
                at = triggers[row["sequence"][1]-1]
                rows.append(dict(run=run, label=row["label"], pre=normalize(x[:, at-360:at-40]),
                                 post=normalize(x[:, at+120:at+440])))
        if mi.eligible(rows):
            yield rows


def assemble(groups):
    arrays = {k: np.empty(shape, dtype) for k, (shape, dtype) in SHAPES.items()}
    n = people = 0
    for group in groups:
        for row in group:
            ensure(n < len(arrays["y"]), "Unexpected additional trials")
            for key in ("pre", "post"):
                arrays[key][n, 0] = row[key]
            arrays["ids"][n] = people
            arrays["y"][n] = row["label"] == 1
            n += 1
        people += 1
    ensure((people, n) == (60, 2692) and digest(arrays) == PIN, "Source training split changed")
    return arrays


def stage(root, path):
    private(path.parent)
    ensure(not path.exists() and not path.is_symlink(), "Choose a new training cache")
    arrays = assemble(training_groups(root))
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        name = Path(tmp.name)
        try:
            np.savez(tmp, **arrays)
            tmp.flush()
            os.link(name, path)
        finally:
            name.unlink(missing_ok=True)


def train(path, output, *, mapped=False):
    import eeg_encoder as encoder
    from eeg_encoder_resume import train as resume

    output.mkdir(mode=0o700, exist_ok=True)
    private(output)
    encoder.setup()
    arrays = load(path, mapped=mapped)
    tensor = encoder.torch.from_numpy
    resume({k:tensor(arrays[k]) for k in encoder.WINDOWS}, tensor(arrays["y"]), tensor(arrays["ids"]), output)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    build = commands.add_parser("stage")
    build.add_argument("source", type=Path)
    build.add_argument("cache", type=Path)
    commands.add_parser("verify").add_argument("cache", type=Path)
    fit = commands.add_parser("train")
    fit.add_argument("cache", type=Path)
    fit.add_argument("output", type=Path)
    fit.add_argument("--mapped", action="store_true", help="Use private memory maps of a staged NPZ")
    args = parser.parse_args()
    if args.action == "stage":
        stage(args.source, args.cache)
    elif args.action == "train":
        train(args.cache, args.output, mapped=args.mapped)
    else:
        load(args.cache)
        print("Verified 2,692 training trials from 60 people, both windows")
