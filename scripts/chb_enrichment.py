"""Audit file selection in the frozen CHB-MIT benchmark using verified text only."""
import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
from fractions import Fraction
from hashlib import sha256
from itertools import combinations, product
import json
from math import prod
import os
from pathlib import Path
import platform
import re

for name in ("OMP_NUM_THREADS","MKL_NUM_THREADS","NUMEXPR_NUM_THREADS","OPENBLAS_NUM_THREADS"):
    os.environ[name] = "1"

import numpy as np
import chb_annotations as source
import chb_signal_source as original


PUBLISHED = "b4c009b8e5c451621aead2382d841c55178245c7"
PLAN = "d47654f4cd6912ef23602dfd2710c177952f15e1913672357d21fc23c67206c4"
MANIFEST = "f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b"
SELECTOR = "c0d4c8ed6119a02c291f2eb9041114d564283f7f07dce03b9830179c0535eb53"
AGGREGATE = "f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976"
NAMES = ("eligible","uniformPairs","balancedPairs","observed")
CONTRASTS = ("fileAllocation","eventPairing","firstInList","netDifference","rateRatio")
SEED, DRAWS = 358917, 10000


def check(ok,message):
    if not ok:
        raise ValueError(message)


@dataclass(frozen=True,repr=False)
class File:
    digest: str
    seconds: int
    events: int
    after_start: int


def checked(path,digest):
    data = path.read_bytes()
    check(sha256(data).hexdigest()==digest,"Frozen dependency changed")
    return data


def inventory(root):
    """Rebuild all eligible groups. Cross-check each selected first pair and the original split."""
    root = Path(root).resolve()
    check(not root.is_relative_to(source.ROOT) and root.is_dir() and root.stat().st_mode&0o077==0,
          "Use a private directory outside the checkout")
    checked(Path(original.__file__),SELECTOR)
    check(source.MANIFEST==MANIFEST,"Unexpected release")
    chosen = original.selection(root)
    manifest = source.checked(root,"SHA256SUMS.txt",MANIFEST,False)
    hashes = {name:digest for digest,name in (r.split() for r in manifest.decode("ascii").splitlines() if r)}

    def text(name):
        return source.checked(root,name,hashes[name],False)

    tagged = source.file_list(text("RECORDS-WITH-SEIZURES"))
    eligible = {}
    for item in source.FILES[2:]:
        case = item.split("/")[0]
        for label,seconds,events,flag in source.rows(text(item)):
            path = case+"/"+label
            if seconds is None or not 600<=seconds<=14400 or flag or bool(events)!=(path in tagged):
                continue
            check(bool(events)==(path+".seizures" in hashes),"Annotation inventory disagrees")
            eligible[path] = File(hashes[path],seconds,len(events),sum(b>63 for a,b in events))
    grouped = defaultdict(list)
    for path in text("RECORDS").decode("ascii").splitlines():
        if path in eligible:
            person=path.split("/")[0]
            grouped["chb01" if person=="chb21" else person].append(eligible[path])
    check(len(grouped)==22 and sum(map(len,grouped.values()))==len(eligible)==647,
          "Eligibility or repeat-person handling changed")
    check(len({f.digest for f in eligible.values()})==len(eligible),"Duplicate eligible file")
    order = sorted(grouped,key=lambda case:sha256(("cerbro-chb-signal-v1|"+case).encode("ascii")).digest())
    people = []
    for i,case in enumerate(order):
        files = tuple(grouped[case])
        first = first_pair(files)
        selected = [r for r in chosen if r.person==i]
        check(len(selected)==2 and all(r.development==(i<7) for r in selected)
              and all((r.digest,r.seconds,len(r.events))==(f.digest,f.seconds,f.events)
                      for r,f in zip(selected,first)), "Split or recording list order changed")
        if i>=7:
            people.append(files)
    check(len(people)==15,"Evaluation population drift")
    return people


def first_pair(files):
    negatives = [f for f in files if not f.events]
    positives = [f for f in files if f.events]
    check(negatives and positives,"Incomplete positive/negative pair")
    return negatives[0],positives[0]


def counts(files):
    return (len(files),sum(bool(f.events) for f in files),sum(f.seconds for f in files),sum(f.events for f in files))


def add(rows):
    return tuple(map(sum,zip(*rows)))


def scale(row,n):
    return tuple(n*x for x in row)


def exact_enumeration(pairs,expected):
    accumulator = (0,0,0,0)
    frequencies = Counter()
    for pair in pairs:
        values = counts(pair)
        accumulator = add((accumulator,values))
        frequencies[values[-1]]+=1
    total = sum(frequencies.values())
    check(total and scale(accumulator,Fraction(1,total))==expected,"Pair expectation disagrees with enumeration")
    return frequencies


def designs(files):
    active = [f for f in files if f.events]
    background = [f for f in files if not f.events]
    observed = counts(first_pair(files))
    eligible = counts(files)
    uniform = scale(eligible,Fraction(2,len(files)))
    balanced = add(scale(counts(items),Fraction(1,len(items))) for items in (active,background))
    distribution = (
        exact_enumeration(combinations(files,2),uniform),
        exact_enumeration(product(active,background),balanced),
    )
    return (eligible,uniform,balanced,observed),distribution


def event_distribution(histograms,expected,observed):
    """Combine integer multiplicities. Normalize only after the final convolution."""
    ways = Counter({0:1})
    for group in histograms:
        combined = Counter()
        for value,n in ways.items():
            for amount,k in group.items():
                combined[value+amount]+=n*k
        ways=combined
    denominator = prod(sum(h.values()) for h in histograms)
    check(denominator and sum(ways.values())==denominator and
          Fraction(sum(v*k for v,k in ways.items()),denominator)==expected,
          "Convolution lost counts or changed the expectation")

    def quantile(p):
        cumulative = 0
        for amount in sorted(ways):
            cumulative+=ways[amount]
            if cumulative>=p*denominator:
                return amount
        raise ValueError("Unreachable quantile")

    tail = sum(n for x,n in ways.items() if x>=observed)
    return dict(minimum=min(ways),maximum=max(ways),distinctTotals=len(ways),
                median=quantile(Fraction(1,2)),interval95=[quantile(Fraction(1,40)),quantile(Fraction(39,40))],
                probabilityAtLeastObserved=tail/denominator)


def contrasts(rates):
    a,b,c,d=rates
    return b-a,c-b,d-c,d-a,d/a


def participant_mix(rows):
    """Use the same person draws for each sampling design, retaining within-person expectations."""
    data = np.array([[[float(t),float(n)] for _,_,t,n in row] for row in rows],dtype=np.float64)
    check(data.shape==(15,4,2) and np.all(data>0),"Missing population values")
    rng = np.random.Generator(np.random.PCG64(SEED))
    indices = rng.integers(0,15,size=(DRAWS,15))
    direct = data[indices].sum(axis=1)
    weights = np.zeros((DRAWS,15),dtype=np.int32)
    np.add.at(weights,(np.arange(DRAWS)[:,None],indices),1)
    weighted = (weights @ data.reshape(15,8)).reshape(DRAWS,4,2)
    check(np.allclose(direct,weighted,rtol=1e-12,atol=1e-12),"Participant resampling disagrees")
    rates = (3600*direct[:,:,1]/direct[:,:,0]).T
    effects = contrasts(rates)
    check(np.allclose(sum(effects[:3]),effects[3],rtol=0,atol=1e-12),"Bootstrap decomposition mismatch")
    return {name:np.quantile(x,[.025,.975],method="linear").tolist()
            for name,x in zip(NAMES+CONTRASTS,(*rates,*effects))}


def alarm_cap(seconds):
    check(type(seconds)==int and seconds>0,"Expected a recording duration in whole seconds")
    return max(0,1+(seconds-64)//6)


def unobserved_bounds(m,missing,all_seconds):
    check(m["matched"]+m["missed"]==m["events"] and m["matched"]+m["falseAlarms"]==m["alarms"]
          and m["exposure"]["seconds"]+counts(missing)[2]==all_seconds
          and all(0<=f.after_start<=f.events for f in missing),"Unknown-event frame inconsistent")
    caps = [alarm_cap(f.seconds) for f in missing]
    alarms = sum(caps)
    additional = sum(min(f.after_start,cap) for f,cap in zip(missing,caps))
    events = m["events"]+sum(f.events for f in missing)
    hits,issued,fp = m["matched"],m["alarms"],m["falseAlarms"]
    check(events>0 and issued>0 and all_seconds>0,"Undefined observed denominator")
    return dict(additionalAlarmCap=alarms,additionalMatchCap=additional,
                sensitivity=[hits/events,(hits+additional)/events],
                precision=[hits/(issued+alarms),(hits+additional)/(issued+additional)],
                falseAlarmsPerHour=[fp*3600/all_seconds,(fp+alarms)*3600/all_seconds])


def summarize(people,metrics):
    check(len(people)==15,"Expected the original held-out people")
    selections = [first_pair(files) for files in people]
    chosen = {f.digest for pair in selections for f in pair}
    eligible = [f for files in people for f in files]
    missing = [f for f in eligible if f.digest not in chosen]
    check(len(chosen)==30 and len({f.digest for f in eligible})==len(eligible),"Repeated recording")
    rows,histograms = zip(*(designs(files) for files in people))
    totals = [add(items) for items in zip(*rows)]
    check(totals[3]==(30,15,154675,17) and add((totals[3],counts(missing)))==totals[0],
          "Evaluation subset changed")
    check(metrics["people"]==15 and metrics["exposure"]["files"]==30 and metrics["background"]["files"]==15
          and metrics["background"]["seconds"]==sum(pair[0].seconds for pair in selections)
          and (metrics["events"],metrics["matched"],metrics["missed"],metrics["falseAlarms"],
               metrics["alarms"])==(17,4,13,29,33),"Signal benchmark disagreement")
    rates = [Fraction(3600)*n/t for _,_,t,n in totals]
    effects = contrasts(rates)
    check(sum(effects[:3])==effects[3],"Decomposition did not close")
    intervals = participant_mix(rows)
    def number(x):
        return int(x) if int(x)==x else float(x)
    summaries = {}
    for name,row,rate in zip(NAMES,totals,rates):
        files,positive,seconds,events = map(number,row)
        summaries[name] = dict(files=files,positiveFiles=positive,seconds=seconds,events=events,
                               eventsPerHour=float(rate),mixInterval95=intervals[name])
    for i,groups in enumerate(zip(*histograms),1):
        summaries[NAMES[i]]["eventCountDesign"] = event_distribution(groups,totals[i][-1],totals[3][-1])
    selected = {k:a/b for k,a,b in zip(("files","positiveFiles","seconds","events"),totals[3],totals[0])}
    changed = {k:dict(estimate=float(v),mixInterval95=intervals[k]) for k,v in zip(CONTRASTS,effects)}
    return dict(people=15,designs=summaries,contrast=changed,observedFractions=selected,
                missing=dict(zip(("files","positiveFiles","seconds","events"),counts(missing))),
                performanceOuterBounds=unobserved_bounds(metrics,missing,totals[0][2]),
                participantResampling=dict(draws=DRAWS,seed=SEED,generator="PCG64",quantiles="linear"))


def report(root):
    check(re.fullmatch("[0-9a-f]{40}",PUBLISHED),"Protocol not frozen")
    checked(source.ROOT/"docs/CHB-ENRICHMENT-PLAN.md",PLAN)
    published = json.loads(checked(source.ROOT/"docs/CHB-SIGNAL-RESULTS.json",AGGREGATE))
    check(published["manifestSha256"]==MANIFEST and published["protocolSha256"]==original.PLAN_SHA
          and published["protocolCommit"]==original.PROTOCOL,"Source or split mismatch")
    analysis = summarize(inventory(root),published["evaluation"])
    return dict(schema="cerbro-chb-enrichment-v1",protocolCommit=PUBLISHED,protocolSha256=PLAN,
                signalAggregateSha256=AGGREGATE,manifestSha256=MANIFEST,selectorSha256=SELECTOR,
                scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                source="Guttag J. CHB-MIT Scalp EEG Database 1.0.0. PhysioNet (2010). DOI 10.13026/C2K01R.",
                license="Open Data Commons Attribution License 1.0",
                software=dict(python=platform.python_version(),numpy=np.__version__),
                scope="Finite text-inventory comparison. Hypothetical durations outside the original signal evaluation. "
                      "Performance bounds are conditional extremes. No new waveform analysis or clinical inference.",
                **analysis)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("metadata",type=Path,help="Private verified CHB-MIT 1.0.0 summary cache")
    args=parser.parse_args()
    print(json.dumps(report(args.metadata),allow_nan=False,sort_keys=True,indent=2))
