"""Recover verified EEG reductions from trusted, private work directories without changing the sources."""
import argparse
from contextlib import ExitStack, contextmanager
import fcntl
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

import motor_release as mr
from physionet_fetch import INDEX, PIN, ensure, private, verified


@contextmanager
def locked(root, exclusive):
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(fd, (fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH) | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def present(path):
    return path.exists() or path.is_symlink()


def collect(destination, sources):
    ensure(sources, "Supply at least one checkpoint directory")
    sources = [private(root) for root in sources]
    destination.mkdir(mode=0o700, exist_ok=True)
    destination = private(destination)
    ensure(len(set([destination, *sources])) == len(sources)+1, "Use distinct folders")
    with ExitStack() as stack:
        for path in [destination, *sources]:
            stack.enter_context(locked(path, path == destination))
        checks = mr.release(sources[0])
        for root in sources[1:]:
            ensure(mr.release(root) == checks, "Different source inventory")
        with TemporaryDirectory(dir=destination) as tmp:
            stage = Path(tmp)
            if not present(destination/INDEX):
                (stage/INDEX).write_bytes(verified(sources[0]/INDEX, PIN))
                os.link(stage/INDEX, destination/INDEX)
            ensure(mr.release(destination) == checks, "Different destination inventory")
            total = added = overlap = 0
            for name, digest in checks.items():
                entry = name+".json.gz"
                locations = [p for p in [destination, *sources] if present(p/entry)]
                if not locations:
                    continue
                first = locations[0]
                item = mr.load(first, name, digest)
                for other in locations[1:]:
                    ensure(mr.load(other, name, digest) == item, "Conflicting reductions for "+name)
                    overlap += 1
                if first != destination:
                    # Copy rather than link to the source. Later edits cannot change the recovered file.
                    candidate = stage/entry
                    candidate.write_bytes((first/entry).read_bytes())
                    ensure(mr.load(stage, name, digest) == item, "Input changed during recovery")
                    os.link(candidate, destination/entry)
                    candidate.unlink()
                    added += 1
                total += 1
    return dict(verified=total, created=added, repeatedCopies=overlap,
                remaining=len(checks)-total, complete=total == len(checks))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("sources", type=Path, nargs="+")
    args = parser.parse_args()
    print(json.dumps(collect(args.destination, args.sources)))
