"""Compute only the complete, receipt-verified CHB-MIT aggregate. No network calls."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
from statistics import median

from chb_signal import fingerprint, study, workspace, require, np

DRAWS = 10_000
SEED = 189256


def coverage(rows):
    summaries = [row["summary"] for row in rows]
    shifts = [s["clockShiftSeconds"] for s in summaries]
    result = {k:sum(s[k] for s in summaries) for k in (
        "bytes","samples","seconds","summarySeconds","qualitySeconds","readySeconds",
        "warmupSeconds","unreadyAfterWarmup","checkedChannelSeconds")}
    result.update(files=len(rows),clockDiscrepancies=sum(x!=0 for x in shifts),
                  maximumClockShiftSeconds=max(map(abs,shifts)),
                  markerDifferences=sum(row["timing"]["markerDifferences"] for row in rows),
                  maximumMarkerShiftSamples=max(row["timing"]["maximumMarkerShiftSamples"] for row in rows),
                  minimumChannels=min(s["channels"] for s in summaries),
                  maximumChannels=max(s["channels"] for s in summaries),
                  qualityFraction=result["qualitySeconds"]/result["seconds"],
                  readyFraction=result["readySeconds"]/result["seconds"])
    return result


def uncertainty(counts):
    """One row per person. Columns hold matches, events, false alarms, recorded seconds."""
    totals = np.asarray(counts,dtype=np.int64)
    require(totals.shape==(15,4) and np.all(totals>=0) and np.all(totals[:,1]>0)
            and np.all(totals[:,0]<=totals[:,1]) and np.all(totals[:,3]>0),"Incomplete paired counts")
    rng = np.random.Generator(np.random.PCG64(SEED))
    draws = rng.integers(0,len(totals),size=(DRAWS,len(totals)))
    sampled = totals[draws]
    matched,events,false_alarms,seconds = sampled.sum(axis=1).T

    def interval(values):
        return np.quantile(values,[.025,.975],method="linear").tolist()

    return dict(seed=SEED,draws=DRAWS,unit="participant",method="PCG64 percentile 95% linear",
                sensitivity=interval(matched/events),
                meanParticipantSensitivity=interval((sampled[:,:,0]/sampled[:,:,1]).mean(axis=1)),
                falseAlarmsPerHour=interval(false_alarms*3600/seconds))


def paired_evaluation(rows):
    """Preserve the frozen SHA-256 person order, pairing both files before resampling."""
    require(len(rows)==30,"Missing evaluation file")
    groups = defaultdict(list)
    for rec,row in rows:
        require(not rec.development and row["metrics"]["events"]==len(rec.events),"Evaluation leakage")
        groups[rec.person].append((rec,row))
    require(sorted(groups)==list(range(7,22)) and all(len(pair)==2 and {bool(r.events) for r,_ in pair}=={True,False}
            for pair in groups.values()), "Incomplete evaluation pairs")
    counts = []
    for person in sorted(groups):
        pair = [row for rec,row in groups[person]]
        counts.append([sum(row["metrics"][key] for row in pair) for key in ("matched","events","falseAlarms")]
                      +[sum(row["summary"]["seconds"] for row in pair)])
    total = [row for _,row in rows]
    negatives = [row for rec,row in rows if not rec.events]
    background = dict(files=len(negatives),seconds=sum(row["summary"]["seconds"] for row in negatives),
                      falseAlarms=sum(row["metrics"]["falseAlarms"] for row in negatives))
    background["falseAlarmsPerHour"] = background["falseAlarms"]*3600/background["seconds"]
    result = event_summary(total)
    result.update(people=len(counts),exposure=coverage(total),background=background,
                  meanParticipantSensitivity=sum(m/e for m,e,_,_ in counts)/len(counts),
                  uncertainty=uncertainty(counts))
    return result


def event_summary(rows):
    totals = {k:sum(row["metrics"][k] for row in rows)
              for k in ("events","alarms","matched","missed","falseAlarms")}
    latency = [t for row in rows for t in row["metrics"]["latencies"]]
    require(len(latency)==totals["matched"]==totals["events"]-totals["missed"]==
            totals["alarms"]-totals["falseAlarms"],"Inconsistent event counts")
    observed = sum(row["summary"]["seconds"] for row in rows)
    totals.update(latencySeconds=dict(median=median(latency) if latency else None,min=min(latency,default=None),
                                      max=max(latency,default=None),early=sum(t<0 for t in latency)),
                  precision=totals["matched"]/totals["alarms"] if totals["alarms"] else None,
                  sensitivity=totals["matched"]/totals["events"] if totals["events"] else None,
                  falseAlarmsPerHour=totals["falseAlarms"]*3600/observed)
    return totals


def report(records,rows,lock):
    require(len(records)==len(rows)==44 and lock["calibrationSha256"]==fingerprint(rows[:7]),
            "Incomplete sample or changed threshold lock")
    pairs = list(zip(records,rows))
    check = [(r,row) for r,row in pairs if r.development]
    evaluation = [(r,row) for r,row in pairs if not r.development]
    require(len(check)==14 and len({r.digest for r in records})==44 and
            {r.person for r,_ in check}==set(range(7)) and
            all(bool(r.events)==(i>=7) for i,(r,_) in enumerate(check)) and
            all({bool(r.events) for r,_ in check if r.person==person}=={True,False} for person in range(7)),
            "Invalid development sample")
    require(all(row["key"]["edf"]==r.digest and row["key"]["annotation"]==r.annotation
                and row["key"]["method"]==lock["method"] and
                row["key"]["lock"]==(None if i<7 else fingerprint(lock))
                for i,(r,row) in enumerate(pairs)), "Receipt ordering or identity mismatch")
    checks = dict(verifiedRecordings=len(rows),verifiedBinaryAnnotations=sum(bool(r.annotation) for r in records),
                  verifiedEventBoundaries=2*sum(len(r.events) for r in records),
                  independentEventChecks=sum(row["metrics"] is not None for row in rows),
                  evaluationChecks=len(evaluation))
    script_digest = sha256(Path(__file__).read_bytes()).hexdigest()
    return dict(schema="cerbro-chb-signal-v1",release="chbmit/1.0.0",doi="10.13026/C2K01R",
                attribution="Guttag J (2010). CHB-MIT Scalp EEG Database v1.0.0. PhysioNet.",
                license="Open Data Commons Attribution License 1.0",
                scope="Retrospective enriched research sample. No clinical use, forecasting or prospective inference.",
                **lock["method"],threshold=lock["threshold"],receiptSetSha256=fingerprint(rows),
                reportSha256=script_digest,checks=checks,
                coverage=coverage(rows),development=dict(people=7,exposure=coverage(rows[:14]),
                calibrationFiles=7,positiveOnly=event_summary(rows[7:14])),
                evaluation=paired_evaluation(evaluation))


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("metadata",type=Path)
    parser.add_argument("root",type=Path)
    args = parser.parse_args()
    with workspace(args.root) as folder:
        output = report(*study(args.metadata,folder))
    print(json.dumps(output,allow_nan=False,sort_keys=True,indent=2))
