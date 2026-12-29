"""Run or verify the frozen, offline CHB-MIT signal benchmark. POSIX only."""
import argparse
from contextlib import contextmanager
import fcntl
from hashlib import sha256
from io import BytesIO
import json
import math
import os
from pathlib import Path
import platform
import shutil
from statistics import median
import subprocess
from tempfile import TemporaryFile, NamedTemporaryFile

# Apply before NumPy initializes its native libraries.
for name in ['OMP_NUM_THREADS','MKL_NUM_THREADS','NUMEXPR_NUM_THREADS','OPENBLAS_NUM_THREADS']:
    os.environ[name] = "1"

import numpy as np

from chb_signal_detector import signal, percentile, alarms, pair_events
from chb_signal_source import PROTOCOL, PLAN_SHA, source, selection, require, annotation_discrepancies
from chb_signal_fetch import download, MAX_EDF


def canonical(obj):
    return json.dumps(obj, allow_nan=False, sort_keys=True, separators=(',',':')).encode("ascii")


def fingerprint(obj):
    return sha256(canonical(obj)).hexdigest()


def identity():
    paths = ('scripts/chb_annotations.py', 'scripts/chb_signal.py', 'scripts/chb_signal_source.py',
             'scripts/chb_signal_detector.py', 'scripts/chb_signal_check.mjs', 'web/lib/event-review.mjs')
    digests = {p:sha256((source.ROOT/p).read_bytes()).hexdigest() for p in paths}
    software = dict(python=platform.python_version(), numpy=np.__version__,
                    node=subprocess.check_output(["node","--version"], text=True, timeout=60).strip())
    return dict(manifestSha256=source.MANIFEST, protocolCommit=PROTOCOL, protocolSha256=PLAN_SHA,
                methodSha256=fingerprint(digests), software=software)


@contextmanager
def workspace(root):
    require(not root.is_symlink(), "Do not use a symlink")
    root = root.resolve()
    require(not root.is_relative_to(source.ROOT) and root.is_dir() and root.stat().st_mode & 0o077==0
            and root.stat().st_uid==os.getuid(), "Use an owned private directory outside the source tree")
    lock = os.open(root, os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield root
    finally:
        os.close(lock)


def load(path):
    require(not path.is_symlink() and path.is_file() and path.stat().st_size<65536, "Unsafe receipt")
    raw = path.read_bytes()
    wrapper = json.loads(raw)
    payload = wrapper["value"]
    require(raw==canonical(dict(value=payload,sha256=fingerprint(payload))), "Receipt corruption")
    return payload


def save(path,payload):
    require(not path.is_symlink() and not path.exists(), "Refusing to replace a receipt")
    with NamedTemporaryFile(dir=path.parent) as temp:
        temp.write(canonical(dict(value=payload,sha256=fingerprint(payload))))
        temp.flush()
        os.fsync(temp.fileno())
        os.link(temp.name,path)
    require(load(path)==payload, "Receipt persistence failed")


def freeze(path,method,records,receipts,fetch):
    require(len(receipts)==7 and len({rec.person for rec in records[:7]})==7
            and all(rec.development and not rec.events for rec in records[:7]), "Invalid calibration cohort")
    values = [row["calibration"] for row in receipts]
    require(all(math.isfinite(x) and x>0 for x in values),"Invalid calibration values")
    lock = dict(method=method,calibrationSha256=fingerprint(receipts),threshold=max(1.5,median(values)))
    if not path.exists():
        require(fetch, "Missing threshold lock")
        save(path,lock)
    require(load(path)==lock,"Calibration lock conflict")
    return lock


def score(seconds,events,spans):
    result = pair_events(events,spans)
    # The anonymous file is always the sole target of this interval unit check.
    payload = dict(schema="cerbro-event-input-v1",sourceSha256=source.MANIFEST,protocolSha256=PLAN_SHA,
                   development=["unused"],heldOut=["target"],recordings=[dict(key="r",person="target",
                   seconds=seconds,coverage=[[0,seconds]],events=events,alarms=spans)])
    job = subprocess.run(["node",str(source.ROOT/"scripts/chb_signal_check.mjs")],input=canonical(payload)+b"\n",
                         capture_output=True,timeout=180,check=True)
    require(json.loads(job.stdout)==dict(result,monitoredSeconds=seconds),"Independent scorer mismatch")
    return result


def process(root,rec,threshold,progress):
    require(shutil.disk_usage(root).free>=MAX_EDF+(32<<20),"Insufficient temporary space")
    if rec.annotation:
        markers = BytesIO()
        download(rec.path+".seizures",rec.annotation,markers)
    with TemporaryFile(dir=root) as file:
        size = download(rec.path,rec.digest,file,progress=progress)
        scores,summary = signal(file,size,rec)
    timing = annotation_discrepancies(markers.getvalue(),rec.events,summary["seconds"]) if rec.annotation else \
             dict(markerDifferences=0,maximumMarkerShiftSamples=0)
    if threshold is None:
        require(rec.development and not rec.events, "Threshold unavailable")
        result = dict(calibration=percentile(scores),metrics=None)
    else:
        result = dict(calibration=None,metrics=score(summary["seconds"],rec.events,alarms(scores,threshold)))
    return dict(result,summary=summary,timing=timing)


def validate(row,key,rec):
    require(row["key"]==key,"Cached study, source or threshold mismatch")
    s = row["summary"]
    t = row["timing"]
    n = s["seconds"]
    require(all(type(v)==int for v in [*s.values(),*t.values()]) and 6<=s["channels"]<=8
            and 0<n<=14460 and 0<s["bytes"]<=MAX_EDF and s["samples"]==n*256*s["channels"]
            and s["summarySeconds"]==rec.seconds and abs(n-rec.seconds)<=60
            and s["clockShiftSeconds"]==n-rec.seconds and 0<=s["readySeconds"]<=s["qualitySeconds"]<=n
            and s["warmupSeconds"]==60 and s["unreadyAfterWarmup"]==n-60-s["readySeconds"]>=0
            and s["checkedChannelSeconds"]==math.ceil(n/64)*s["channels"]
            and all(b<=n for a,b in rec.events) and 0<=t["markerDifferences"]<=len(rec.events)*2
            and 0<=t["maximumMarkerShiftSamples"]<=256
            and bool(t["markerDifferences"])==bool(t["maximumMarkerShiftSamples"]), "Invalid coverage receipt")
    m = row["metrics"]
    if rec.development and not rec.events:
        require(m is None and math.isfinite(row["calibration"]) and row["calibration"]>0
                and s["readySeconds"]>=300 and key["lock"] is None, "Invalid calibration receipt")
    else:
        require(row["calibration"] is None and key["lock"] and m["events"]==len(rec.events)
                and all(type(m[k])==int and 0<=m[k]<=n for k in ["events","alarms","matched","missed","falseAlarms"])
                and m["events"]==m["matched"]+m["missed"] and m["alarms"]==m["matched"]+m["falseAlarms"]
                and m["matched"]==len(m["latencies"]) and all(type(x)==int and abs(x)<n for x in m["latencies"]),
                "Invalid event receipt")


def study(metadata,root,fetch=False,limit=None):
    records = selection(metadata)
    method = identity()
    lock = None
    rows = []
    added = 0
    for i,rec in enumerate(records):
        if i==7:
            lock = freeze(root/"threshold.json",method,records,rows,fetch)
        path = root/(rec.digest+".json")
        key = dict(method=method,edf=rec.digest,annotation=rec.annotation,lock=fingerprint(lock) if lock else None)
        if path.exists():
            row = load(path)
            validate(row,key,rec)
        else:
            require(fetch, "Incomplete verification. Enable --fetch to acquire outstanding records.")
            if limit is not None and added>=limit:
                return None
            print(f"Processing file {i+1} of {len(records)}",flush=True)
            def progress(offset,total):
                print(f"  {offset} / {total or 'unknown'} bytes",flush=True)
            require(identity()==method,"Study code or runtime changed during acquisition")
            result = process(root,rec,lock["threshold"] if lock else None,progress)
            require(identity()==method,"Study code or runtime changed during scoring")
            row = dict(result,key=key)
            validate(row,key,rec)
            save(path,row)
            added+=1
            print(f"Verified {i+1} of {len(records)}",flush=True)
        rows.append(row)
    require(identity()==method and selection(metadata)==records, "Source metadata or method drift")
    require(len(records)==len(rows)==44 and lock, "Incomplete paired sample")
    return records,rows,lock


if __name__=="__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("metadata",type=Path,help="Existing verified CHB-MIT text cache")
    parser.add_argument("root",type=Path,help="Existing private directory for receipts, outside Git")
    parser.add_argument("--fetch",action="store_true",help="Fetch missing files with SHA-256 verification")
    parser.add_argument("--limit",type=int,help="Pause after this many new receipts")
    opts = parser.parse_args()
    with workspace(opts.root) as directory:
        result = study(opts.metadata,directory,opts.fetch,opts.limit)
        if result:
            print("All 44 signal receipts and the calibration lock verified.")
        else:
            print("Paused at the requested acquisition limit.")
