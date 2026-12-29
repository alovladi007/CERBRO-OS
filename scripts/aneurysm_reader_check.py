"""Offline streaming interoperability check with a separately reviewed method lock."""
import argparse
from contextlib import contextmanager
from dataclasses import dataclass
import gzip
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import resource
import signal
import stat
import struct
import subprocess
import sys
import time
import warnings

if __name__ == "__main__":
    for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[name] = "1"
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np

import aneurysm_extensions as reference
from aneurysm_extensions import initial, masks, source


ROOT = source.REPO
PLAN = "3ea4143f49b39854a60223f38077ad7066cba09f"
PLAN_SHA = "691ded0a71a98933846568dfb770238de0db9c25ed10b614a02adb1bf0ae197e"
FIRST = "00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172"
FOLLOWUP = "4a2ca35a7b68e1147aad6fbfe96fa340d0dd90d42ec033609e701367d6e62eed"
INPUTS = "45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15"
READER = "web/lib/extension-masks.mjs"
BRIDGE = "scripts/aneurysm_reader_check.mjs"
BROWSER = "tests/extension-masks-browser.py"
FILES = (READER, BRIDGE, "scripts/aneurysm_reader_check.py", BROWSER, "tests/extension-masks.test.mjs",
         "tests/test_aneurysm_reader.py", "tests/lesion-masks-fixture.mjs")
CHUNK = 8192
MASK_BYTES = 20_947_315
MAX_STORED = 32*1024**2
MAX_TOTAL = 60_000_000
MAX_RSS_KIB = 384*1024
SCHEMA = "cerebro-aneurysm-reader-v1"
VERSIONS = {"python":"3.12.16", "numpy":"2.2.6", "nibabel":"5.3.2", "node":"v24.24.0"}


class Blocked(ValueError):
    """Only fixed, aggregate failure categories may leave this process."""


def require(value, reason="comparison"):
    if not value:
        raise Blocked(reason)


def method_lock():
    hashes = {name: initial.digest(ROOT/name) for name in FILES}
    digest = hashlib.sha256(source.canonical(list(hashes.items()))).hexdigest()
    return digest, hashes


def browser_check(path, hashes):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 2048, "browser")
        payload = stream.read(2049)
        require(len(payload) == info.st_size, "browser")
    receipt = json.loads(payload)
    require(isinstance(receipt, dict) and type(receipt.get("version")) is str and
            re.fullmatch(r"[0-9]{1,5}(?:[.][0-9]{1,8}){1,3}", receipt["version"]), "browser")
    require(receipt == {"schema":"cerebro-mask-worker-controls-v1", "engine":"Chromium",
                        "version":receipt["version"], "status":"passed", "readerSha256":hashes[READER],
                        "fixtureSha256":hashes[BROWSER], "legacySha256":masks.MASK_SHA}, "browser")
    return receipt["version"]


def provenance():
    require(initial.digest(ROOT/"docs/ANEURYSM-READER-PLAN.md") == PLAN_SHA, "plan")
    first = ROOT/"docs/ANEURYSM-INDEX-RESULTS.json"
    followup = ROOT/"docs/ANEURYSM-EXTENSIONS-RESULTS.json"
    require(initial.digest(first) == FIRST and initial.digest(followup) == FOLLOWUP, "priorReports")
    original, second = json.loads(first.read_bytes()), json.loads(followup.read_bytes())
    prior = initial.provenance()
    require(prior["planSha256"] == original["planSha256"] and
            initial.digest(ROOT/"docs/ANEURYSM-EXTENSIONS-PLAN.md") == second["planSha256"] and
            original["manifestSha256"] == source.PINS and original["revision"] == source.RELEASE and
            prior["codeSha256"] == original["codeSha256"] and
            second["codeSha256"] == {**prior["codeSha256"],
                "aneurysm_extensions.py":initial.digest(Path(reference.__file__))} and
            original["inputsSha256"] == second["inputsSha256"] == INPUTS and
            second["originalReportSha256"] == FIRST, "priorMethods")
    require(platform.python_implementation() == "CPython" and
            prior["versions"] == original["versions"] == second["versions"] == VERSIONS, "runtime")


@dataclass(frozen=True)
class Object:
    size: int
    sha256: str
    identity: tuple


def identity(info):
    require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1 and
            info.st_mode & 0o077 == 0, "permissions")
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


class Input:
    """Sequential compressed input with a streaming commitment and no rewind."""
    def __init__(self, handle, size, old_hash):
        self.file = handle
        self.size = size
        self.remaining = size
        self.digest = hashlib.sha256()
        self.legacy = old_hash

    def read(self, amount):
        require(0 <= amount, "readSize")
        amount = min(amount, CHUNK, self.remaining)
        if not amount:
            return b""
        raw = self.file.read(amount)
        require(len(raw) == amount, "shortRead")
        self.remaining -= amount
        self.digest.update(raw)
        if self.legacy is not None:
            self.legacy.update(raw)
        return raw

    def drain(self):
        while self.remaining:
            self.read(CHUNK)


@contextmanager
def verified_stream(root, key, size, *, previous=None, legacy=None):
    path = source.private_path(root, key)
    require(0 < size <= MAX_STORED, "size")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb", buffering=0) as handle:
        before = identity(os.fstat(handle.fileno()))
        require(before[2] == size and (previous is None or
                (size == previous.size and previous.identity == before)), "sourceChanged")
        stream = Input(handle, size, legacy)
        yield stream, before
        # A header-only pass leaves compressed bytes unread. Verify those bytes
        # without asking the decoder to interpret the excluded payload.
        stream.drain()
        require(not handle.read(1) and before == identity(os.fstat(handle.fileno())) ==
                identity(path.lstat()), "sourceChanged")
        if previous is not None:
            require(stream.digest.hexdigest() == previous.sha256, "sourceChanged")


def verify_inputs(root):
    source.release_info(root)
    spec, visits, _, _ = source.inventory(root)
    names = [*source.INFO, *source.GROUPS, *spec]
    images = [key for group in visits.values() for key in group]
    require(len(names) == len(set(names)) == 242 and len(images) == len(set(images)) == 198 and
            sum(spec[key][0] for key in images) == MASK_BYTES, "coverage")
    listings = ["metadata/"+k for k in source.PINS]
    expected = {source.private_path(root,name).name for name in names+listings}
    require(set(os.listdir(root)) == expected, "contents")
    usage = sum(identity(path.lstat())[2] for path in root.iterdir())
    require(usage < MAX_TOTAL, "storage")
    verified = {}
    for key in names:
        size, checksum = source.INFO.get(key) or source.GROUPS.get(key) or spec[key]
        if key in source.INFO:
            legacy = hashlib.sha256()
        elif key in source.GROUPS:
            legacy = hashlib.sha1(b"blob "+str(size).encode()+b"\0", usedforsecurity=False)
        else:
            legacy = hashlib.md5(usedforsecurity=False)
        with verified_stream(root, key, size, legacy=legacy) as (stream, info):
            stream.drain()
            require(legacy.hexdigest() == checksum, "sourceHash")
            verified[key] = Object(size, stream.digest.hexdigest(), info)
    records = [[k,v.sha256] for k,v in verified.items()]
    require(hashlib.sha256(source.canonical(records)).hexdigest() == INPUTS, "sourceInventory")
    return visits, verified


class FixedHeader:
    """Remember only the fixed prefix consumed by the pinned Python decoder."""
    def __init__(self, stream):
        self.stream = stream
        self.prefix = None

    def read(self, n):
        require(0 <= n <= 65536, "headerSize")
        data = self.stream.read(n)
        if self.prefix is None:
            require(n == len(data) == 352, "headerSize")
            self.prefix = data
        return data

    def tell(self):
        return self.stream.tell()


def python_mask(root, key, item, *, decode):
    with verified_stream(root,key,item.size,previous=item) as (compressed,_):
        with gzip.GzipFile(fileobj=compressed) as stream:
            header = FixedHeader(stream)
            meta = reference.header(header)
            labels = None
            if decode:
                require(meta is not None, "eligibility")
                mask, reason = reference.payload(stream,meta)
                require(reason is None and mask is not None, "eligibility")
                labels = mask.foreground
            return header.prefix, meta, labels


def expectation(prefix, meta, labels):
    little = prefix[:4] == struct.pack("<i",348)
    dtype, bits = struct.unpack_from(("<" if little else ">")+"hh",prefix,70)
    count = 0 if labels is None else len(labels)
    grid = meta.grid
    require(0 <= count <= masks.MAX_POSITIVE and (labels is None or count > 0), "count")
    return struct.pack("<10I13d", little,dtype,bits,*grid.shape,grid.code,meta.offset,meta.blocks,count,
                       *grid.affine[:3,:].flat,grid.voxel_ml*1000)


def child_environment():
    return {"PATH":os.environ["PATH"], "LC_ALL":"C", "UV_THREADPOOL_SIZE":"1", "MALLOC_ARENA_MAX":"2"}


class Bridge:
    """One local child, one outstanding frame, fixed status bytes only."""
    def __enter__(self):
        self.node = subprocess.Popen(["node","--v8-pool-size=1","--max-old-space-size=96",str(ROOT/BRIDGE)],
            cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            env=child_environment(), close_fds=True, bufsize=CHUNK)
        return self

    def send(self, data):
        require(0 < len(data) <= CHUNK, "pipeSize")
        self.node.stdin.write(data)

    def expect(self, code):
        self.node.stdin.flush()
        require(self.node.stdout.read(1) == code, "comparison")

    def __exit__(self, kind, value, trace):
        try:
            if kind is None:
                self.send(struct.pack("<cI",b"D",0))
                self.expect(b"D")
                require(self.node.wait(timeout=20) == 0 and not self.node.stdout.read(1), "child")
        finally:
            if self.node.poll() is None:
                self.node.kill()
                self.node.wait(timeout=20)
            try:
                self.node.stdin.close()
            except BrokenPipeError:
                pass
            self.node.stdout.close()

    def excluded(self, prefix):
        require(len(prefix)==352, "headerSize")
        self.send(struct.pack("<cI",b"U",352))
        self.send(prefix)
        self.expect(b"U")

    def compare(self, mode, root, key, item, prefix, meta, labels=None):
        require(mode in (b"H", b"V", b"P") and (mode==b"P")==(labels is not None), "phase")
        self.send(struct.pack("<cI",mode,item.size))
        with verified_stream(root,key,item.size,previous=item) as (raw,_):
            while raw.remaining:
                self.send(raw.read(CHUNK))
        self.expect(b"R")
        self.send(expectation(prefix,meta,labels))
        if labels is not None:
            for i in range(0,len(labels),CHUNK//4):
                part = labels[i:i+CHUNK//4]
                require(np.all((part>=0) & (part<2**32)), "index")
                self.send(np.asarray(part,dtype="<u4").tobytes())
        self.expect(b"C")


def check_headers(root, visits, inputs, bridge):
    eligible = []
    excluded = blocks = 0
    for names in visits.values():
        grids = []
        for key in names:
            item = inputs[key]
            prefix, meta, _ = python_mask(root,key,item,decode=False)
            if meta is None:
                bridge.excluded(prefix)
                excluded += 1
                continue
            require(all(masks.same_grid(other,meta.grid) for other in grids), "visitGrid")
            bridge.compare(b"V" if grids else b"H",root,key,item,prefix,meta)
            grids.append(meta.grid)
            blocks += meta.blocks
            eligible.append(key)
    require(len(eligible)==len(set(eligible))==151 and blocks==151 and excluded==47, "coverage")
    return eligible, {"checkedHeaders":len(eligible)+excluded,"excludedNoUnits":excluded,
                      "eligible":len(eligible),"framedBlocks":blocks}


def compare_one(root,key,item,bridge):
    prefix, meta, labels = python_mask(root,key,item,decode=True)
    bridge.compare(b"P",root,key,item,prefix,meta,labels)


def comparison(root,visits,inputs):
    with Bridge() as bridge:
        eligible, counts = check_headers(root,visits,inputs,bridge)
        compared = 0
        for key in eligible:
            compare_one(root,key,inputs[key],bridge)
            compared += 1
        require(compared==151, "coverage")
    return {**counts,"matchingFullGrids":compared,"matchingOrderedForegrounds":compared}


def run(directory, browser_receipt, approved):
    lock, hashes = method_lock()
    require(lock==approved, "codeLock")
    version = browser_check(browser_receipt, hashes)
    provenance()
    root = source.storage(directory)
    visits, inputs = verify_inputs(root)
    checks = comparison(root,visits,inputs)
    # Reconcile the closed input set again before releasing even aggregate counts.
    require((visits,inputs)==verify_inputs(root), "sourceChanged")
    require(method_lock()==(lock,hashes), "codeLock")
    provenance()
    return {"schema":SCHEMA, "status":"passed", "dataset":"ds003949", "release":"1.0.1",
            "credit":"Di Noto et al., Lausanne University Hospital, 10.1007/s12021-022-09597-0",
            "license":"CC0", "scope":"reader-interoperability", "plan":PLAN, "planSha256":PLAN_SHA,
            "originalReportSha256":FIRST, "followupReportSha256":FOLLOWUP,
            "inputsSha256":INPUTS, "verifiedInputs":len(inputs), "codeLock":lock, "codeSha256":hashes,
            "versions":{**VERSIONS,"chromiumGeneratedOnly":version}, "checks":checks}


def resource_report(start):
    # Linux getrusage reports KiB. CHILDREN is the maximum across the single
    # bridge child and the short version probes. These processes are serial.
    require(sys.platform.startswith("linux"), "resourcePlatform")
    parent = int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    child = int(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss)
    return {"elapsedSeconds":round(time.monotonic()-start,3), "parentPeakKiB":parent, "childPeakKiB":child,
            "sumPeaksKiB":parent+child, "limitKiB":MAX_RSS_KIB}


def timeout(*_):
    raise Blocked("timeout")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action",required=True)
    actions.add_parser("lock",help="Record the method SHA-256 before use. No study input is opened.")
    verify = actions.add_parser("verify",help="Only after the generated Node, Python and Chromium checks pass.")
    verify.add_argument("directory",type=Path)
    verify.add_argument("--browser-receipt",type=Path,required=True)
    verify.add_argument("--code-sha256",required=True)
    args = parser.parse_args()
    if args.action == "lock":
        print(method_lock()[0])
        return 0
    start = time.monotonic()
    signal.signal(signal.SIGALRM,timeout)
    signal.alarm(1800)
    result = {"schema":SCHEMA, "status":"blocked"}
    try:
        require(sys.platform.startswith("linux") and len(os.sched_getaffinity(0))==1, "singleCPU")
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            report = run(args.directory,args.browser_receipt,args.code_sha256)
        peaks = resource_report(start)
        require(0 < peaks["childPeakKiB"] and peaks["sumPeaksKiB"] < MAX_RSS_KIB, "resourceLimit")
        result = report
    except Blocked as exc:
        result["reason"] = str(exc)
    except (KeyboardInterrupt,subprocess.TimeoutExpired):
        result["reason"] = "interrupted"
    except (reference.Blocked,masks.Ineligible):
        result["reason"] = "pythonReference"
    except Exception:
        result["reason"] = "inputOrRuntime"
    finally:
        signal.alarm(0)
    if sys.platform.startswith("linux"):
        print(json.dumps(resource_report(start),sort_keys=True),file=sys.stderr)
    print(json.dumps(result,indent=2,sort_keys=True,allow_nan=False))
    return 0 if result["status"]=="passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
