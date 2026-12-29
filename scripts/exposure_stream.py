"""Screen encoded, sorted research inventories against frozen checkpoint and protocol bytes."""
from contextlib import contextmanager, closing
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import resource
import shutil
import sqlite3
import stat
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import check_exposure as small

PARENT = "714e716430da8b7b1df3553f082c7920aa49d62dd50d39c6579e9c5f94d61662"
ROLES = ("training", "evaluation", "pretraining")
TOKEN = re.compile(rb"[0-9a-f]{64}")
MAX_ROWS = 100_000_000
WIDTH = 130
RESERVE = 64*1024**2
CHUNK = 1024**2


def require(ok):
    if not ok:
        raise ValueError("Source, approval record or operating limits differ")


def token(value):
    return isinstance(value, str) and small.TOKEN.fullmatch(value) is not None and len(set(value)) > 1


def stamp(st):
    return st.st_dev, st.st_ino, st.st_size, st.st_ctime_ns, st.st_mtime_ns


def location(path, directory=False):
    st = path.lstat()
    require(path.is_absolute() and path.resolve(strict=True) == path and st.st_uid == os.getuid()
            and st.st_mode & 0o077 == 0)
    if directory:
        require(stat.S_ISDIR(st.st_mode) and not any(os.path.lexists(a/".git") for a in (path, *path.parents)))
    else:
        require(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and st.st_size > 0)
    return stamp(st)


@contextmanager
def reader(path, maximum):
    observed = location(path)
    require(observed[2] <= maximum)
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as fp:
        require(stamp(os.fstat(fp.fileno())) == observed)
        yield fp
        require(fp.tell() == observed[2] and stamp(os.fstat(fp.fileno())) == observed == location(path))


def review(path, expected):
    require(token(expected))
    with reader(path, 8192) as stream:
        raw = stream.read()
    require(sha256(raw).hexdigest() == expected)
    doc = json.loads(raw.decode("utf-8"), object_pairs_hook=small.unique)
    require(type(doc) is dict and set(doc) == {"schema", "checkpointSha256", "protocolSha256", *ROLES} and
            doc["schema"] == "cerebro-exposure-bundle-v1" and token(doc["checkpointSha256"])
            and token(doc["protocolSha256"]) and doc["checkpointSha256"] != doc["protocolSha256"])
    for role in ROLES:
        item = doc[role]
        if item is None and role == "pretraining":
            continue
        require(type(item) is dict and set(item) == {"role", "namespace", "coverage", "records", "sha256"} and
                item["role"] == role and token(item["namespace"]) and token(item["sha256"]) and
                type(item["records"]) is int and 1 <= item["records"] <= MAX_ROWS and
                (item["coverage"] == "complete" or role == "pretraining" and item["coverage"] == "partial"))
    return doc


def fingerprint(path, limit, expected):
    h = sha256()
    with reader(path, limit) as stream:
        while block := stream.read(CHUNK):
            h.update(block)
    require(h.hexdigest() == expected)


def rows(path, item):
    # Sorted by original recording digest. A person may occur on many rows.
    prev, h = b"", sha256()
    size = item["records"]*WIDTH
    require(location(path)[2] == size)
    with reader(path, size) as stream:
        for _ in range(item["records"]):
            row = stream.read(WIDTH)
            h.update(row)
            recording, person = row[:64], row[65:129]
            require(len(row) == WIDTH and row[64] == 9 and row[-1] == 10 and TOKEN.fullmatch(recording) and
                    TOKEN.fullmatch(person) and recording > prev and person != recording and
                    len(set(recording)) > 1 and len(set(person)) > 1)
            prev = recording
            yield bytes.fromhex(recording.decode("ascii")), bytes.fromhex(person.decode("ascii"))
        require(not stream.read(1) and h.hexdigest() == item["sha256"])


def fill(store, path, spec, folder):
    # Bound scratch size even if the estimate is optimistic. The database is temporary,
    # contains no raw records and is never returned to the caller.
    ceiling = 8*1024**2 + 192*spec["records"]
    require(shutil.disk_usage(folder).free >= ceiling+RESERVE)
    store.execute("PRAGMA page_size=4096")
    store.execute("PRAGMA mmap_size=0")
    store.execute("PRAGMA cache_size=-4096")
    store.execute("PRAGMA journal_mode=MEMORY")
    store.execute("PRAGMA temp_store=MEMORY")
    store.execute("PRAGMA max_page_count="+str(ceiling//4096))
    for name in ("recording", "person"):
        store.execute("CREATE TABLE "+name+"(token BLOB PRIMARY KEY) WITHOUT ROWID")
    # Commit bounded batches so the transient journal cannot grow with the corpus.
    for count, (rec, person) in enumerate(rows(path, spec), 1):
        store.execute("INSERT INTO recording VALUES(?)", (rec,))
        store.execute("INSERT OR IGNORE INTO person VALUES(?)", (person,))
        if not count % 4096:
            store.commit()
            require(shutil.disk_usage(folder).free >= RESERVE+4*1024**2)
    store.commit()
    require(store.execute("SELECT count(*) FROM recording").fetchone() == (spec["records"],))


def compare(store, base, other, path):
    linked = base["namespace"] == other["namespace"]
    people = "noneListed" if linked else "unknown"
    recordings = "noneListed"
    for rec, person in rows(path, other):
        if people == "noneListed" and store.execute("SELECT 1 FROM person WHERE token=?", (person,)).fetchone():
            people = "present"
        if recordings == "noneListed" and store.execute("SELECT 1 FROM recording WHERE token=?", (rec,)).fetchone():
            recordings = "present"
        # Even after detecting overlap, exhaust the stream to check its order, length and pin.
    if "present" in (people, recordings):
        status = "overlap"
    elif not linked or other["coverage"] != "complete":
        status = "unresolved"
    else:
        status = "noListedOverlap"
    return dict(status=status, people=people, recordings=recordings)


def run(base, scratch, expected):
    require(sha256((HERE/"check_exposure.py").read_bytes()).hexdigest() == PARENT)
    location(scratch, True)
    source = location(base, True)
    require(not base.is_relative_to(scratch) and not scratch.is_relative_to(base))
    doc = review(base/"review.json", expected)
    roles = [role for role in ROLES if doc[role] is not None]
    names = {"review.json", "checkpoint.bin", "protocol", *(k+".tsv" for k in roles)}
    require(set(p.name for p in base.iterdir()) == names)
    originals = {k: location(base/k) for k in names}
    require(originals["review.json"][2] <= 8192)
    fingerprint(base/"checkpoint.bin", 128*1024**3, doc["checkpointSha256"])
    fingerprint(base/"protocol", 16*1024**2, doc["protocolSha256"])
    unknown = dict(status="unresolved", people="unknown", recordings="unknown")
    with TemporaryDirectory(dir=scratch, prefix="screen-") as folder:
        with closing(sqlite3.connect(str(Path(folder)/"tokens"), cached_statements=8)) as store:
            fill(store, base/"evaluation.tsv", doc["evaluation"], folder)
            store.execute("PRAGMA query_only=ON")
            probe = compare(store, doc["evaluation"], doc["training"], base/"training.tsv")
            upstream = (compare(store, doc["evaluation"], doc["pretraining"], base/"pretraining.tsv")
                        if doc["pretraining"] is not None else unknown)
    require(not Path(folder).exists() and location(base, True) == source and
            all(location(base/k) == originals[k] for k in names) and review(base/"review.json", expected) == doc)
    return dict(schema="cerebro-exposure-screen-v1", probe=probe, pretraining=upstream,
                checkpointMatched=True, protocolMatched=True, pretrainingCoverage=(
                    doc["pretraining"]["coverage"] if doc["pretraining"] is not None else "missing"),
                requiresReview=any(r["status"] != "noListedOverlap" for r in (probe, upstream)),
                identityVerified=False, authorized=False)


def offline(event, args):
    if event in {"socket.connect", "socket.bind", "socket.getaddrinfo", "socket.sendto",
                 "os.system", "os.exec", "os.fork", "subprocess.Popen", "os.posix_spawn"}:
        raise ValueError("Offline operation required")


def main():
    require(len(sys.argv) == 4 and sys.flags.isolated and sys.dont_write_bytecode)
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    sys.addaudithook(offline)
    result = run(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
    print(json.dumps(result, sort_keys=True, allow_nan=False))
    return 1 if result["requiresReview"] else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        sys.stderr.write("No report. Check reviewed files, ordering, privacy and scratch capacity.\n")
        sys.exit(2)
