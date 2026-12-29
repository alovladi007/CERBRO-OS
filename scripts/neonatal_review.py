"""Offline, equal-recording audit of reader dissent at prespecified review budgets."""
from hashlib import sha256
import json
import os
from pathlib import Path
import resource
import sys

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
PLAN = "5198ddbd0d2469ec79be030ae4976eda95741f89"
PINS = {
    "docs/NEONATAL-REVIEW-PLAN.md": "fc1de326c6737c81c93b7bb3e6e648613fa3814e2bed084a0f3b967b8df6a355",
    "scripts/neonatal_intervals.py": "a3ee929c865ce7d60784031a611078bf9ee7938c3b9440f5d826c5f581a7c48b",
    "docs/NEONATAL-INTERVAL-PLAN.md": "097fe737b69bc6abc3774cbf52ad5d4161ce00ff77eac653768468e88b839b67",
    "docs/NEONATAL-INTERVAL-RESULTS.json": "24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7",
}
SEED, DRAWS, EPS = 2609, 10000, 1e-10
BUDGETS = (5, 10, 20)
POLICIES = ("proximity", "uniform", "matched", "reverse")
MEASURES = (*POLICIES, "gainOverMatched", "gainOverUniform", "gainOverReverse")
THREADS = ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "NUMEXPR_NUM_THREADS", "MKL_NUM_THREADS",
           "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")

if __name__ == "__main__":
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    cpu = min([180]+[n for n in resource.getrlimit(resource.RLIMIT_CPU) if n != resource.RLIM_INFINITY])
    resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu))
    for key in THREADS:
        os.environ[key] = "1"

import numpy as np
sys.path.insert(0, str(HERE.parent))
import neonatal_intervals as source


def check(condition):
    if not condition:
        raise ValueError("Review invariant failed")


def same(a, b):
    check(np.allclose(a, b, rtol=0, atol=EPS))


def digest(file):
    check(file.is_file() and not file.is_symlink() and file.stat().st_size < 200000)
    return sha256(file.read_bytes()).hexdigest()


def frozen(path, expected):
    check(sys.platform == "linux" and sys.flags.isolated and sys.dont_write_bytecode and
          len(os.sched_getaffinity(0)) == 1 and all(os.environ[k] == "1" for k in THREADS))
    check(Path(source.__file__) == HERE.with_name("neonatal_intervals.py"))
    check(digest(HERE) == expected and all(digest(ROOT/name) == value for name,value in PINS.items()))
    study = source.frozen()
    env = source.environment()
    check(env["python"] == "3.12.16")
    source.inputs(path)
    return study, env


def distances(first, second):
    """Order only from the designated pair. Equal distances are exchangeable."""
    n = len(first)
    split = first != second
    times = np.arange(n, dtype=np.int64)
    index = times[~split]
    gaps = times[split]
    if not len(gaps):
        return index, np.full(len(index), n+1, dtype=np.int64)
    left = np.maximum.accumulate(np.where(split, times, -n-1))
    right = np.minimum.accumulate(np.where(split, times, 2*n+1)[::-1])[::-1]
    dist = np.minimum(index-left[index], right[index]-index)
    pos = np.searchsorted(gaps, index)
    padded = np.concatenate(([-n-1], gaps, [2*n+1]))
    other = np.minimum(index-padded[pos], padded[pos+1]-index)
    check(np.array_equal(dist, other) and np.all((dist >= 1) & (dist < n)))
    return index, dist


def inclusion(dist, percent):
    """Allocate exact expected time, sharing the boundary budget among all ties."""
    check(percent in BUDGETS and dist.ndim == 1 and dist.dtype.kind in "iu")
    n = len(dist)
    if not n:
        return np.empty(0,dtype=float)
    check(np.all((dist > 0) & (dist <= 86401)))
    target = n*percent
    counts = np.bincount(dist)
    cumulative = counts.cumsum()
    boundary = int(np.searchsorted(cumulative*100,target))
    needed = target-100*int(cumulative[boundary-1])
    denominator = 100*int(counts[boundary])
    check(0 < needed <= denominator)
    weight = np.where(dist < boundary, 1.0, np.where(dist == boundary, needed/denominator, 0.0))
    # Independently derive the share of each tied group from its rank range.
    order = np.sort(dist)
    lo = np.searchsorted(order,dist,"left")
    hi = np.searchsorted(order,dist,"right")
    same(weight,np.clip((target-100*lo)/(100*(hi-lo)),0,1))
    same(weight.sum()/n,percent/100)
    return weight


def binary(row):
    check(isinstance(row,np.ndarray) and row.dtype == np.int8 and row.ndim == 1 and
          1 <= len(row) <= 86400 and np.all((row == 0) | (row == 1)))


def pair(first, second, third):
    for row in (first,second,third):
        binary(row)
    check(first.shape == second.shape == third.shape)
    idx, dist = distances(first,second)
    label = first[idx]
    n = len(idx)
    plans = {p:inclusion(dist,p) for p in BUDGETS}
    # No held-out rating contributes to distances, ties or the review quota.
    discord = (third[idx] != label).astype(float)
    out = {}
    previous = np.zeros(n)
    for p, w in plans.items():
        check(np.all(previous <= w) and np.all((w >= 0) & (w <= 1)))
        previous = w
        by_label = []
        for value in (0,1):
            z = label == value
            allocation = w[z]
            outcomes = discord[z]
            size, positives = len(outcomes), int(outcomes.sum())
            mass = float(allocation.sum())
            same(mass/max(size,1), float(allocation[::-1].sum())/max(size,1))
            by_label.append(dict(eligible=size,dissent=positives,reviewed=mass,
                proximity=float(allocation@outcomes),uniform=positives*p/100,
                matched=positives*mass/size if size else 0.,reverse=float(allocation[::-1]@outcomes)))
        row = {key:sum(r[key] for r in by_label) for key in by_label[0]}
        row.update(labels=by_label,noSplit=int(n==len(first)),empty=int(n==0),
                   fractional=int(np.any((w>0)&(w<1))))
        check(row["eligible"]==n and row["dissent"]==int(discord.sum()))
        same(row["reviewed"]/max(n,1),p/100 if n else 0)
        same(row["proximity"]/max(n,1),float(w@discord)/max(n,1))
        for key in POLICIES:
            check(-EPS <= row[key] <= min(row["reviewed"],row["dissent"])+EPS)
        out[p] = row
    return out


def pool(rows):
    keys = ("eligible","dissent","reviewed",*POLICIES)
    return {k:sum(r[k] for r in rows) for k in keys}


def recording(track):
    check(isinstance(track,np.ndarray) and track.ndim == 2 and track.shape[0] == 3)
    groups = [pair(track[(i+1)%3],track[(i+2)%3],track[i]) for i in range(3)]
    votes = np.bincount(track.sum(axis=0),minlength=4)
    summaries = {}
    for p in BUDGETS:
        rows = [r[p] for r in groups]
        s = pool(rows)
        labels = [pool([r["labels"][j] for r in rows]) for j in range(2)]
        check(s["eligible"] == 3*(votes[0]+votes[3])+votes[1]+votes[2] and s["eligible"]>0 and
              labels[0]["eligible"]==3*votes[0]+votes[1] and labels[0]["dissent"]==votes[1] and
              labels[1]["eligible"]==3*votes[3]+votes[2] and labels[1]["dissent"]==votes[2])
        check(s["reviewed"]>0)
        s["labels"] = labels
        for k in ("noSplit","empty","fractional"):
            s[k] = sum(r[k] for r in rows)
        summaries[p] = s
    return summaries


def estimate(rows):
    v = np.array([[r[k]/r["reviewed"] for k in POLICIES] for r in rows],dtype=float)
    check(np.all(np.isfinite(v)) and np.all((v >= -EPS)&(v <= 1+EPS)))
    a,b,c,d = v.T
    return np.column_stack((v,a-c,a-b,a-d))


def bootstrap(values):
    """Bound memory by generating one block of whole-recording draws at a time."""
    n, columns = values.shape
    check(n>0 and columns == len(MEASURES)*len(BUDGETS) and np.isfinite(values).all())
    rng = np.random.Generator(np.random.PCG64(SEED))
    draws = np.empty((DRAWS,columns))
    for start in range(0,DRAWS,128):
        stop = min(start+128,DRAWS)
        idx = rng.integers(0,n,size=(stop-start,n),dtype=np.int64)
        block = values[idx].mean(axis=1)
        weights = np.array([np.bincount(r,minlength=n) for r in idx])
        same(block,(weights@values)/n)
        draws[start:stop] = block
    limits = np.quantile(draws,[.025,.975],axis=0,method="linear")
    ranked = np.sort(draws,axis=0)
    for i,num in enumerate((25,975)):
        k, r = divmod(num*(DRAWS-1),1000)
        same((ranked[k]*(1000-r)+ranked[k+1]*r)/1000,limits[i])
    return values.mean(axis=0), limits


def summarize(data):
    batches = [[record[p] for record in data] for p in BUDGETS]
    means, limits = bootstrap(np.hstack([estimate(rows) for rows in batches]))
    result = []
    for i,(p,rows) in enumerate(zip(BUDGETS,batches,strict=True)):
        total = pool(rows)
        labels = [pool([r["labels"][j] for r in rows]) for j in range(2)]
        same(total["reviewed"]/total["eligible"],p/100)
        for key in POLICIES:
            same(total[key]/total["reviewed"],sum(r[key] for r in labels)/total["reviewed"])
        estimates = {}
        for j,key in enumerate(MEASURES):
            col = i*len(MEASURES)+j
            estimates[key] = dict(mean=float(means[col]),interval=limits[:,col].tolist())
        result.append(dict(percent=p,primary=p==10,recording=estimates,totals=total,
            byAgreedLabel=labels,noSplitPairs=sum(r["noSplit"] for r in rows),
            emptyPairs=sum(r["empty"] for r in rows),fractionalPairs=sum(r["fractional"] for r in rows),
            pooledYield={k:total[k]/total["reviewed"] for k in POLICIES},
            pooledCoverage={k:total[k]/total["dissent"] if total["dissent"] else None for k in POLICIES}))
    return result


def evaluate(cache, expected):
    study, env = frozen(cache,expected)
    series, padding = source.prior.read(cache)
    source.reconcile(series,padding,study)
    results = summarize([recording(track) for track in series])
    for row in results:
        check(row["totals"]["eligible"]==1139309 and row["totals"]["dissent"]==34583 and
              [x["dissent"] for x in row["byAgreedLabel"]]==[23230,11353])
    check((study,env)==frozen(cache,expected))
    primary = results[1]["recording"]["gainOverMatched"]
    return dict(schema="cerebro-neonatal-review-v1",protocol=PLAN,versions=env,operatorSha256=expected,
        dependencies=PINS,sourceSha256=study["files"],doi=study["doi"],license=study["license"],
        attribution="Stevenson, Tapani, Lauronen and Vanhatalo. Zenodo v4. Aggregated three-reader annotations.",
        coverage=study["coverage"],votes=study["votes"],pairRotations=len(series)*3,
        bootstrap=dict(unit="recording",draws=DRAWS,seed=SEED,percentiles=[.025,.975],tolerance=EPS),
        policies=list(POLICIES),budgets=results,primaryPositiveLowerBound=primary["interval"][0]>0,
        limits="Retrospective disagreement review only. No ground truth, new reviewers or measured reading time.")


def main():
    check(len(sys.argv)==4 and sys.argv[2]=="--code-sha256")
    blocked = []
    def offline(event, _args):
        if event in {"socket.connect","socket.sendto","socket.bind","socket.getaddrinfo",
                     "os.system","os.exec","os.fork","os.posix_spawn","subprocess.Popen"}:
            blocked.append(True)
            raise PermissionError("Local only")
    sys.addaudithook(offline)
    report = evaluate(Path(sys.argv[1]),sys.argv[3])
    output = (json.dumps(report,indent=2,sort_keys=True,allow_nan=False)+"\n").encode()
    r = resource.getrusage(resource.RUSAGE_SELF)
    check(not blocked and len(output)<32768 and r.ru_maxrss<180*1024 and r.ru_utime+r.ru_stime<=180)
    sys.stdout.buffer.write(output)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("No release. Check the frozen environment, source verification, controls and resource limits.")
