"""Offline signal-change benchmark. No online alerting or medical use."""
import math
from statistics import fmean
import struct

import numpy as np

from chb_signal_source import require

CHANNELS = ("F7-T7","T7-P7","P7-O1","F8-T8","F3-C3","C3-P3","F4-C4","C4-P4")


def parse_header(file, length):
    file.seek(0)
    head = file.read(256)
    require(len(head)==256 and head[:8].strip()==b"0" and not head[192:236].startswith(b"EDF+D"),
            "Continuous EDF required")
    size, seconds, channels = (int(head[start:end]) for start,end in ((184,192),(236,244),(252,256)))
    require(6<=channels<=64 and size==256*(channels+1) and 1<=seconds<=14460 and float(head[244:252])==1,
            "Unexpected EDF dimensions or record interval")
    part = file.read(size-256)
    require(len(part)==size-256, "Truncated header")
    def fields(col,width=8):
        return [part[k:k+width].strip() for k in range(channels*col,channels*(col+width),width)]
    labels = [s.decode("ascii").upper() for s in fields(0,16)]
    selected = [labels.index(name) for name in CHANNELS if labels.count(name)==1]
    require(len(selected)>=6,"Fewer than six distinct selected derivations")
    require(all(int(x)==256 for x in fields(216)), "Unexpected samples per second")
    require(len(part)+256+seconds*channels*512==length, "Unexpected EDF length")
    require(all(fields(96)[i] in (b"uV",b"\xb5V") for i in selected), "Unexpected EEG units")
    def numbers(col, kind):
        return np.array([kind(fields(col)[i]) for i in selected])
    low, high = numbers(120,int), numbers(128,int)
    pmin, pmax = numbers(104,float), numbers(112,float)
    require(np.all((-32768<=low)&(low<high)&(high<=32767)) and np.isfinite([pmin,pmax]).all()
            and np.all(pmin<pmax), "Invalid calibration")
    return seconds,channels,selected,low,high,(pmax-pmin)/(high-low)


def scores_from_statistics(stat, valid):
    """Prefix differences exclude the current and future samples."""
    n = len(stat)
    require(n>=60 and stat.shape==valid.shape and stat.shape[1]>=6,"Insufficient history")
    sums = np.pad(np.cumsum(np.where(valid,stat,0.),axis=0),((1,0),(0,0)))
    counts = np.pad(np.cumsum(valid,axis=0),((1,0),(0,0)))
    previous = sums[60:n]-sums[:n-60]
    support = counts[60:n]-counts[:n-60]
    ratios = np.divide(stat[60:]*support, previous, out=np.full_like(previous,-np.inf),
                       where=valid[60:] & (support>=30) & (previous>0))
    ready = (ratios>0).sum(axis=1)>=6
    result = np.full(n,np.nan)
    result[60:] = np.where(ready,np.sort(ratios,axis=1)[:,-3],np.nan)
    # Independent scalar history check including the first eligible and last windows.
    for t in sorted(set(range(60,n,257)) | ({n-1} if n>60 else set())):
        candidates=[]
        for k in range(stat.shape[1]):
            past = [stat[i,k] for i in range(t-60,t) if valid[i,k]]
            if valid[t,k] and len(past)>=30:
                candidates.append(stat[t,k] / fmean(past))
        require((len(candidates)<6 and np.isnan(result[t])) or
                (len(candidates)>=6 and math.isclose(result[t],sorted(candidates)[-3],rel_tol=1e-8)),
                "Independent causal score mismatch")
    return result


def signal(file,length,record):
    seconds,channels,indices,low,high,gain = parse_header(file,length)
    require(abs(seconds-record.seconds)<=60 and all(b<=seconds for a,b in record.events),
            "Unresolved file duration discrepancy")
    stat = np.empty((seconds,len(indices)),dtype=float)
    valid = np.empty_like(stat,dtype=bool)
    digest_checks = 0
    for start in range(0,seconds,64):
        n = min(64,seconds-start)
        payload = file.read(n*channels*512)
        require(len(payload)==n*channels*512,"Short signal block")
        digital = np.frombuffer(payload,dtype="<i2").reshape(n,channels,256)[:,indices,:].astype(np.int32)
        minimum, maximum = digital.min(axis=2),digital.max(axis=2)
        line = np.abs(np.diff(digital,axis=2)).sum(axis=2)
        values = line * gain / 255.
        good = (minimum>low)&(maximum<high)&(minimum<maximum)&np.isfinite(values)&(values>0)
        valid[start:start+n] = good
        stat[start:start+n] = values
        for k, source_index in enumerate(indices):
            raw = struct.unpack_from("<256h",payload,source_index*512)
            require(sum(abs(b-a) for a,b in zip(raw,raw[1:]))==line[0,k] and
                    bool(good[0,k]) == (low[k]<min(raw)<max(raw)<high[k]),
                    "Independent channel statistic mismatch")
            digest_checks += 1
    require(not file.read(1) and file.tell()==length,"Recording length mismatch")
    scores = scores_from_statistics(stat,valid)
    ready = int(np.isfinite(scores).sum())
    good = int((valid.sum(axis=1)>=6).sum())
    require(0<=ready<=good<=seconds and ready<=seconds-60, "Invalid coverage")
    return scores, dict(bytes=length,seconds=seconds,channels=len(indices),samples=seconds*len(indices)*256,
                        summarySeconds=record.seconds, clockShiftSeconds=seconds-record.seconds,
                        qualitySeconds=good,readySeconds=ready,warmupSeconds=60,unreadyAfterWarmup=seconds-60-ready,
                        checkedChannelSeconds=digest_checks)


def percentile(scores):
    ready = scores[np.isfinite(scores)]
    require(len(ready)>=300, "Insufficient development background")
    return float(np.sort(ready)[math.ceil(.995*len(ready))-1])


def alarms(scores,threshold):
    require(math.isfinite(threshold) and threshold>=1.5, "Invalid threshold")
    high = np.isfinite(scores) & (scores>=threshold)
    triggers = np.flatnonzero(high[:-2]&high[1:-1]&high[2:])+3
    spans=[]
    for t in map(int,triggers):
        if t==len(scores):
            continue
        stop = min(len(scores), t+5)
        if spans and t<=spans[-1][1]:
            spans[-1][1]=stop
        else:
            spans.append([t,stop])
    # Recompute the alarm occupancy with a separate scalar state machine.
    seen=np.zeros(len(scores),dtype=bool)
    for a,b in spans:
        seen[a:b]=True
    streak=until=0
    for t,score in enumerate(scores):
        require(bool(seen[t])==(t<until),"Alarm timing mismatch")
        streak=streak+1 if score>=threshold and math.isfinite(score) else 0
        if streak>=3:
            until=t+6
    return spans


def pair_events(events,alarms):
    # Both sequences are disjoint. A chronological sweep consumes each alarm at most once.
    i=0
    latencies=[]
    for a,b in events:
        while i<len(alarms) and alarms[i][1]<=a:
            i+=1
        if i<len(alarms) and alarms[i][0]<b:
            latencies.append(alarms[i][0]-a)
            i+=1
    return dict(events=len(events),alarms=len(alarms),matched=len(latencies),
                missed=len(events)-len(latencies),falseAlarms=len(alarms)-len(latencies),latencies=latencies)
