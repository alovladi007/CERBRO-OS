"""Compare locally retained public EDF pairs with an independent MNE reader."""
import argparse
from hashlib import sha256
from pathlib import Path

import mne
import numpy as np

import sleep_cassette as sc
from physionet_fetch import ensure, private


def verify(root, spec):
    def read(kind):
        filename, digest = spec[kind]
        path = root/Path(filename).name
        ensure(path.is_file() and not path.is_symlink(), "Missing matched source")
        raw = path.read_bytes()
        ensure(sha256(raw).hexdigest() == digest, "Unexpected source bytes")
        return path, raw
    signal, psg = read("PSG")
    events, hyp = read("Hypnogram")
    blocks, scale, offset = sc.header(psg)
    expected = sc.annotation(hyp, len(blocks))
    with mne.io.read_raw_edf(signal, include=list(sc.CHANNELS), verbose="ERROR") as raw:
        ensure(raw.info["sfreq"] == 100 and raw.n_times == len(blocks)*3000, "Sample rate or length drift")
        for i, channel in enumerate(sc.CHANNELS):
            actual = raw.get_data(picks=[channel], units="uV").reshape(-1, 3000)
            np.testing.assert_allclose(actual, blocks[:, i*3000:(i+1)*3000]*scale[i]+offset[i], atol=1e-9)
    labels = np.full(len(blocks), -1)
    stages = {"Sleep stage "+k: v for k, v in zip("W1234R?", [0, 1, 2, 3, 3, 4, -1])}
    stages["Movement time"] = -2
    for item in mne.read_annotations(events):
        first = item["onset"]/30
        last = first+item["duration"]/30
        ensure(first == int(first) and last == int(last), "Unaligned event")
        labels[int(first):int(last)] = stages[item["description"]]
    np.testing.assert_array_equal(expected, labels)
    with np.load(sc.cache_path(root, spec), allow_pickle=False) as z:
        for key, value in sc.extract(psg, hyp).items():
            np.testing.assert_array_equal(z[key], value)
    return len(blocks), int(float(psg[244:252]))


def run(root):
    root = private(root)
    results = [verify(root, spec) for spec in sc.inventory((root/"index").read_bytes()).values()
               if (root/Path(spec["PSG"][0]).name).exists()]
    ensure(results, "Provide at least one original verified EDF pair")
    print(len(results), "pairs checked,", sum(n for n, _ in results), "epochs, record durations",
          sorted({d for _, d in results}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    run(parser.parse_args().root)
