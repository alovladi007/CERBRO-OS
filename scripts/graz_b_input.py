"""Private, restartable BNCI 004-2014 acquisition and EEG feature extraction."""
import argparse
import fcntl
from hashlib import file_digest, sha256
import json
from pathlib import Path
import os
import sys
from tempfile import TemporaryDirectory
from urllib.request import build_opener, HTTPRedirectHandler

from physionet_fetch import ensure, private

BASE = "https://lampx.tugraz.at/~bci/database/004-2014/"
LOCK = Path(__file__).with_name("graz-2b.lock.json")
BANDS = ((8, 12), (12, 18), (18, 30))
LIMIT = 44_000_000


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def manifest():
    index = json.loads(LOCK.read_bytes())
    ensure(set(index) == {f"B0{i}{part}.mat" for i in range(1, 10) for part in "TE"}
           and len(set(index.values())) == 18, "Unexpected Graz 2b release")
    return index


def verify(path, digest):
    ensure(not path.is_symlink() and path.is_file() and path.stat().st_size <= LIMIT, "Unsafe MAT file")
    with path.open("rb") as stream:
        ensure(file_digest(stream, "sha256").hexdigest() == digest, "MAT digest mismatch")


def acquire(root, name, digest):
    ensure(manifest().get(name) == digest, "Unknown recording")
    with TemporaryDirectory(dir=root) as temp:
        target = Path(temp)/name
        with build_opener(NoRedirect()).open(BASE+name, timeout=120) as response, target.open("xb") as out:
            while data := response.read(262144):
                ensure(out.tell()+len(data) <= LIMIT, "Download too large")
                out.write(data)
        verify(target, digest)
        os.link(target, root/name)


def power(x):
    import numpy as np
    ensure(x.shape == (500, 3) and np.isfinite(x).all(), "Bad EEG window")
    w = np.hanning(501)[:-1]
    spec = np.fft.rfft((x-x.mean(axis=0))*w[:, None], axis=0)
    psd = 2*abs(spec)**2/(500*(w@w))
    return np.log10(np.maximum(1e-12, [psd[2*a:2*b].sum(axis=0) for a, b in BANDS])).tolist()


def extract(block, session):
    import numpy as np
    x = block["X"]
    starts, labels, flags = (np.asarray(block[k]) for k in ("trial", "y", "artifacts"))
    ensure(block["fs"] == 250 and list(block["classes"]) == ["left hand", "right hand"]
           and x.ndim == 2 and x.shape[1] == 6 and starts.ndim == 1
           and starts.shape == labels.shape == flags.shape and starts.dtype.kind in "iu"
           and np.all(starts > 0) and np.all(np.diff(starts.astype(int)) >= 1500)
           and np.isin(labels, [1, 2]).all() and np.isin(flags, [0, 1]).all(), "Invalid session")
    rows = []
    incomplete = nonfinite = 0
    for at, label, flag in zip(starts, labels, flags):
        if flag:
            continue
        start = int(at)-1
        if start+1500 > len(x):
            incomplete += 1
            continue
        pre, post = (x[start+i:start+i+500, :3] for i in (0, 1000))
        if not (np.isfinite(pre).all() and np.isfinite(post).all()):
            nonfinite += 1
            continue
        rows.append([int(label)*2-3, power(pre), power(post)])
    ensure({r[0] for r in rows} == {-1, 1}, "Both classes required in every session")
    audit = dict(session=session, samples=len(x)*3, trials=len(labels), flagged=int(flags.sum()),
                 incomplete=incomplete, nonfinite=nonfinite, retained=len(rows))
    ensure(sum(audit[k] for k in ("flagged","incomplete","nonfinite","retained")) == len(labels),
           "Screening mismatch")
    return dict(audit=audit, rows=rows)


def reduce_file(path):
    from scipy.io import loadmat
    blocks = loadmat(path, simplify_cells=True)["data"]
    training = path.name.endswith("T.mat")
    ensure(len(blocks) == (3 if training else 2), "Wrong number of sessions")
    return [extract(b, i) for i, b in enumerate(blocks, 1 if training else 4)]


def checkpoint(root, name, digest, source):
    version = sha256(Path(__file__).read_bytes()).hexdigest()
    target = root/(name+".features")
    if not target.exists() and not target.is_symlink():
        ensure(source, "Missing source")
        body = json.dumps(dict(method=version, digest=digest, size=source.stat().st_size,
                               sessions=reduce_file(source)), allow_nan=False).encode()
        with TemporaryDirectory(dir=root) as temp:
            staged = Path(temp)/"features"
            staged.write_bytes(sha256(body).digest()+body)
            os.link(staged, target)
    ensure(not target.is_symlink() and target.is_file() and target.stat().st_size <= 1_000_000,
           "Unsafe checkpoint")
    data = target.read_bytes()
    ensure(sha256(data[32:]).digest() == data[:32], "Corrupt checkpoint")
    entry = json.loads(data[32:])
    ensure(entry["method"] == version and entry["digest"] == digest, "Stale checkpoint")
    return entry


def stage(root, fetch=False, limit=18, status=False):
    ensure(1 <= limit <= 18, "Batch must have 1 to 18 files")
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    done = created = 0
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for name, digest in manifest().items():
            path = root/name
            saved = root/(name+".features")
            if saved.exists() or saved.is_symlink():
                checkpoint(root, name, digest, None)
            elif status or created >= limit:
                continue
            else:
                if fetch and not path.exists() and not path.is_symlink():
                    acquire(root, name, digest)
                verify(path, digest)
                checkpoint(root, name, digest, path)
                created += 1
                print(f"Saved checkpoint {created} in this batch", file=sys.stderr, flush=True)
            done += 1
        return dict(verified=done, remaining=18-done, created=created, complete=done == 18)
    finally:
        os.close(fd)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--fetch", action="store_true", help="Fetch absent original files")
    parser.add_argument("--limit", type=int, default=18)
    parser.add_argument("--status", action="store_true", help="Verify existing checkpoints only")
    a = parser.parse_args()
    print(json.dumps(stage(a.root, a.fetch, a.limit, a.status)))
