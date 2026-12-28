"""Recheck calibrated target signals and annotations through a separate EDF parser."""
import argparse
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import mne
import numpy as np

from physionet_fetch import ensure, private
import sleep_telemetry as study


def verify(root, pair):
    psg = study.read(root,pair["PSG"][1])
    hyp = study.read(root,pair["Hypnogram"][1])
    ensure(psg[168:184] == hyp[168:184], "Clock mismatch")
    grouped, extra = study.reblock(psg)
    samples, scale, offset = study.source.header(grouped)
    n = len(samples)
    labels = study.source.annotation(hyp,n)
    with TemporaryDirectory(dir=root) as tmp:
        signal, events = Path(tmp)/"signal.edf", Path(tmp)/"events.edf"
        signal.write_bytes(psg)
        events.write_bytes(hyp)
        with mne.io.read_raw_edf(signal, include=list(study.source.CHANNELS), verbose="ERROR") as raw:
            ensure(raw.info["sfreq"] == 100 and raw.n_times == n*3000+extra*100, "Length drift")
            for i, channel in enumerate(study.source.CHANNELS):
                measured = raw.get_data(picks=[channel], units="uV", stop=n*3000).reshape(n,3000)
                predicted = samples[:,i*3000:(i+1)*3000]*scale[i]+offset[i]
                np.testing.assert_allclose(measured,predicted,rtol=0,atol=1e-9)
        ratings = np.full(n,-1)
        names = {"Sleep stage "+k:v for k,v in zip("W1234R?",[0,1,2,3,3,4,-1])}
        names["Movement time"] = -2
        for event in mne.read_annotations(events):
            first, length = event["onset"]/30, event["duration"]/30
            ensure(first==int(first) and length==int(length), "Off-grid event")
            ratings[int(first):int(first+length)] = names[event["description"]]
        np.testing.assert_array_equal(ratings,labels)
    return n, extra


def run(training, target):
    index = private(training)/"index"
    ensure(index.is_file() and not index.is_symlink() and index.stat().st_size<100000, "Missing index")
    pairs = study.inventory(index.read_bytes())
    totals = [verify(private(target),pair) for pair in pairs.values()]
    return dict(nights=len(totals), epochs=sum(n for n,_ in totals),
                trailingSeconds=sum(s for _,s in totals))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training",type=Path)
    parser.add_argument("target",type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.training,args.target)))
    except Exception:
        sys.exit("No verification. Check private target files, clocks and signal headers.")
