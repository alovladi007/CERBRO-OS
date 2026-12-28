"""External Sleep Telemetry replay. Never write recordings, scores or individual rows to stdout."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys

import numpy as np

from physionet_fetch import ensure, private
import sleep_cassette as source
import sleep_linear as linear
from sleep_linear import paired, cross
from eeg_continue import lease

PLAN = "bf91c130c4e16f5bf11f0f6bcbd38e94789e7b6c"


def inventory(index):
    cassette = source.inventory(index)
    seen = {digest for pair in cassette.values() for _, digest in pair.values()}
    nights = {}
    for line in index.decode("ascii").splitlines():
        digest, path = line.split(maxsplit=1)
        if not path.startswith("sleep-telemetry/"):
            continue
        match = re.fullmatch(r"sleep-telemetry/(ST7[0-9]{2}[12]J)[0-9A-Z]-(PSG|Hypnogram)\.edf", path)
        ensure(match and digest not in seen and re.fullmatch("[a-f0-9]{64}", digest), "Unexpected target")
        key, kind = match.groups()
        pair = nights.setdefault(key, {})
        ensure(kind not in pair, "Duplicate night")
        pair[kind] = (path, digest)
        seen.add(digest)
    ensure(len(nights) == 44 and len({k[:5] for k in nights}) == 22 and
           all(set(v) == {"PSG","Hypnogram"} for v in nights.values()), "Incomplete cohort")
    return nights


def acquire(root, pairs, limit):
    def one(spec):
        for path, digest in spec.values():
            target = root/digest
            if target.exists() or target.is_symlink():
                read(root, digest)
                continue
            raw = source.fetch(path, digest)
            with target.open("xb") as f:
                f.write(raw)
    with lease(root), ThreadPoolExecutor(max_workers=2) as pool:
        missing = [s for s in pairs.values() if any(not (root/d).exists() for _, d in s.values())]
        list(pool.map(one, missing[:limit]))
    return sum(all((root/d).is_file() for _, d in s.values()) for s in pairs.values())


def read(root, digest):
    path = root/digest
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size <= 60000000, "Invalid file")
    data = path.read_bytes()
    ensure(sha256(data).hexdigest() == digest, "Target drift")
    return data


def reblock(raw):
    """Group three 10-second records per epoch, preserving channel-major EDF order."""
    n, start, count = (int(raw[a:b]) for a,b in [(252,256),(184,192),(236,244)])
    ensure(3 <= n <= 16 and start == 256*(n+1) and 3 <= count <= 8640 and
           float(raw[244:252]) == 10, "Unexpected target records")
    offset = 256+216*n
    sizes = [int(raw[offset+8*i:offset+8*i+8]) for i in range(n)]
    ensure(sizes[:3] == [1000]*3 and min(sizes)>0 and len(raw)==start+2*sum(sizes)*count,
           "Invalid record width")
    epochs, extra = divmod(count, 3)
    samples = np.frombuffer(raw, dtype="<i2", offset=start).reshape(count,-1)[:3*epochs]
    header = bytearray(raw[:start])
    header[236:252] = f"{epochs:<8}{30:<8}".encode()
    for i, size in enumerate(sizes):
        header[offset+8*i:offset+8*i+8] = f"{3*size:<8}".encode()
    channels = np.split(samples, np.cumsum(sizes)[:-1], axis=1)
    payload = np.concatenate([v.reshape(epochs,-1) for v in channels],axis=1)
    return bytes(header)+payload.tobytes(), 10*extra


def rows(root, pairs):
    people = sorted({k[:5] for k in pairs})
    for key, spec in sorted(pairs.items()):
        grouped, extra = reblock(read(root,spec["PSG"][1]))
        row = source.extract(grouped,read(root,spec["Hypnogram"][1]))
        x = np.column_stack([row["x"].reshape(len(row["y"]),36),row["progress"]])
        yield people.index(key[:5]),x,row["y"],row["window"],row["audit"],extra


def report(matrices, joint):
    n = len(matrices["eeg"])
    ensure(n==22 and all(m.shape==(n,5,5) for m in matrices.values()), "Invalid cohort")
    hits = joint[:,:,0]+joint[:,:,2]
    reference = joint.sum(axis=2)
    ensure(np.all(reference.sum(axis=1)>0) and
           all(np.array_equal(m.sum(axis=2),reference) for m in matrices.values()) and
           np.array_equal(hits,np.diagonal(matrices["eeg"],axis1=1,axis2=2)) and
           np.array_equal(joint[:,:,0]+joint[:,:,1],np.diagonal(matrices["combined"],axis1=1,axis2=2)),
           "Inconsistent pairing")
    summary = paired.estimate(joint)
    cross.check(summary,cross.direct_rates(joint))
    models = {}
    for k,m in matrices.items():
        total = m.sum(axis=0)
        recall = total.diagonal()/total.sum(axis=1)
        models[k] = dict(confusion=total.tolist(), recall=recall.tolist(), **linear.scores(total))
    return dict(models=models, paired=summary)


def study(training, root, pairs):
    ref = paired.published()
    gram, triangular = linear.train_statistics(linear.nights(training,ref))
    # All five development folds contribute. No target rows enter either solver.
    ensure(int(gram[:,:,-1,-1].sum())==408916, "Incomplete source")
    models = {k:linear.fit(gram,triangular,-1,c) for k,c in linear.GROUPS.items()}
    matrices = {s:{k:np.zeros((22,5,5),dtype=np.int64) for k in models}
                for s in ("full","sleepContext")}
    joint = {s:np.zeros((22,5,4),dtype=np.int64) for s in matrices}
    audit = np.zeros(4,dtype=np.int64)
    trailing = 0
    nights = np.zeros(22,dtype=int)
    for person,x,y,context,counts,extra in rows(root,pairs):
        nights[person] += 1
        audit += counts
        trailing += extra
        preds = {k:linear.predict(x[:,c],models[k]) for k,c in linear.GROUPS.items()}
        direct = cross.independent_counts(y,preds,np.full(len(y),person),context)
        for s,take in (("full",slice(None)),("sleepContext",context)):
            for k,pred in preds.items():
                np.add.at(matrices[s][k][person],(y[take],pred[take]),1)
            joint[s][person] += direct[s]["combined-eeg"][person]
    ensure(np.all(nights==2) and int(audit[0]-audit[1:].sum())==int(joint["full"].sum()),
           "Epoch accounting mismatch")
    return dict(schema="cerbro-telemetry-v1",plan=PLAN,sourceFeatures=ref["featuresSha256"],
                index=source.INDEX,people=22,nights=44,stages=ref["stages"],
                attribution=ref["attribution"],doi=ref["doi"],license=ref["license"],
                trailingSeconds=trailing,audit=dict(zip(("epochs","unknown","movement","amplitude"),audit.tolist())),
                bootstrap=dict(unit="participant",draws=10000,seed=818),
                scopes={s:report(matrices[s],joint[s]) for s in matrices})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training",type=Path)
    parser.add_argument("target",type=Path)
    parser.add_argument("--fetch",type=int,default=0,choices=range(45),metavar="NIGHTS")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        training, root = private(args.training), private(args.target)
        index = training/"index"
        ensure(training!=root and not index.is_symlink() and index.stat().st_size<100000, "Invalid source")
        pairs = inventory(index.read_bytes())
        if args.fetch:
            result = dict(cachedNights=acquire(root,pairs,args.fetch))
        else:
            result = study(training,root,pairs)
        print(json.dumps(result,sort_keys=True,indent=2,allow_nan=False))
    except Exception:
        sys.exit("No result. Verify the private source and target inventories, formats and numerical checks.")
